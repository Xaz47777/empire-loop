// EMPIRE LOOP — client controller: boot, transport, rendering, input, combo playback.
import { LocalTransport } from './net/local.js';
import { SupabaseTransport } from './net/supabase.js';
import {
  normalizeCode, slotOf, legalMoves, listAbilities, previewBattleAction, attackInfo, upgradeOptions, canBuildAt,
  LAWS, RELIC_IDS, RELICS, NORMAL_LAW_IDS, FORBIDDEN_LAW_IDS, TERRAINS, hex as H, COUNTDOWN_MS, TURN_TIME_LIMIT_MS,
  isProtected, pressure, KINDS,
} from './engine/index.js';
import { renderBoard } from './ui/board.js';
import * as UI from './ui/screens.js';
import { sfx, toggleMute, isMuted } from './ui/audio.js';
import { $, esc, toast, banner, flash, shake, confetti, copy, store, sleep } from './ui/dom.js';
import { recordCombats, summary } from './ui/analytics.js';

const params = new URLSearchParams(location.search);
const app = {
  transport: null, playerId: null, hotseat: false, hotIds: null,
  room: null, slot: -1, online: new Set(), unsub: null, unpres: null,
  ui: {
    name: store.get('name', ''), prefillCode: '', targeting: null, hover: null, pending: false,
    showCoords: false, showNetwork: true, showJson: false, modal: null, lastFxSeq: 0, shownCells: null,
    animating: false, queue: [], abilities: [], legal: null, debug: params.has('debug'), popover: null, lastCount: null,
  },
};
window.__empire = app; // handy for debugging in the console

const serverNow = () => Date.now() + (app.transport ? app.transport.clockOffset : 0);
const S_ = () => app.room && app.room.state;
const hs = {
  get() { try { return JSON.parse(sessionStorage.getItem('empireloop.hotseat') || 'null'); } catch { return null; } },
  set(v) { try { sessionStorage.setItem('empireloop.hotseat', JSON.stringify(v)); } catch { /* ignore */ } },
  del() { try { sessionStorage.removeItem('empireloop.hotseat'); } catch { /* ignore */ } },
};
const actingId = () => (app.hotseat ? hotseatActor() : app.playerId);

function hotseatActor() {
  const S = S_();
  if (!S) return app.hotIds[0];
  const id = (p) => app.hotIds[p];
  const pd = S.run && S.run.pending;
  switch (S.phase) {
    case 'battle': return id(S.combat.active);
    case 'reward': if (!pd.relic) return id(pd.winner); if (!pd.boon) return id(pd.loser); return id(pd.votes[0] === null ? 0 : 1);
    case 'map': return id(pd.votes[0] === null ? 0 : 1);
    case 'node': { const a = pd.votes || pd.choices; return id(a[0] === null ? 0 : 1); }
    case 'final': return id(S.rematch[0] ? 1 : 0);
    default: return id(0);
  }
}

// ───────────────────────── boot ─────────────────────────
async function boot() {
  const env = window.EMPIRE_ENV || {};
  const wantOnline = !params.has('local') && env.SUPABASE_URL && env.SUPABASE_ANON_KEY;
  app.transport = wantOnline ? new SupabaseTransport({ url: env.SUPABASE_URL, anonKey: env.SUPABASE_ANON_KEY, profile: params.get('profile') || '' }) : new LocalTransport();
  try { app.playerId = await app.transport.init(); } catch (e) {
    console.error(e); toast(`Online unavailable: ${e.message} — switching to local mode`, 'err');
    app.transport = new LocalTransport(); app.playerId = await app.transport.init();
  }
  app.defaultTransport = app.transport;
  wire();
  setInterval(tick, 250);
  const code = normalizeCode(params.get('room'));
  const hsv = hs.get();
  if (hsv && (!code || code === hsv.code)) {
    const lt = app.transport.mode === 'local' ? app.transport : new LocalTransport();
    await lt.init();
    const r = await lt.resume(hsv.code, hsv.ids[0]);
    if (r) { app.transport = lt; app.hotseat = true; app.hotIds = hsv.ids; return enterRoom(r); }
    hs.del();
  }
  store.del('hotseat'); // legacy shared key
  if (code) {
    const r = await app.transport.resume(code);
    if (r) return enterRoom(r);
    app.ui.prefillCode = code;
    return render();
  }
  const last = store.get(`lastRoom.${app.transport.mode}`);
  if (last) { const r = await app.transport.resume(last); if (r && r.state.phase !== 'final') return enterRoom(r); }
  render();
}

function setUrl(code) {
  const p = new URLSearchParams(location.search);
  if (code) p.set('room', code); else p.delete('room');
  const q = p.toString();
  history.replaceState(null, '', `${location.pathname}${q ? `?${q}` : ''}`);
}

function enterRoom(room) {
  if (app.unsub) app.unsub();
  if (app.unpres) app.unpres();
  app.room = room;
  app.ui.queue = [];
  app.ui.lastFxSeq = room.state.fx ? room.state.fx.seq : 0;
  app.ui.shownCells = room.state.combat ? room.state.combat.cells : null;
  app.ui.prevActive = room.state.combat ? room.state.combat.active : null;
  app.ui.prevPhase = room.state.phase;
  computeSlot();
  if (app.hotseat) hs.set({ code: room.code, ids: app.hotIds });
  else store.set(`lastRoom.${app.transport.mode}`, room.code);
  setUrl(room.code);
  app.unsub = app.transport.subscribe(room, onRoom);
  app.unpres = app.transport.joinPresence(room, app.hotseat ? app.hotIds : [app.playerId], (set) => { app.online = set; refreshPresence(); });
  render();
}

function computeSlot() { app.slot = app.room ? slotOf(app.room.state, actingId()) : -1; }

function leave() {
  if (app.unsub) app.unsub();
  if (app.unpres) app.unpres();
  app.unsub = app.unpres = null;
  store.del(`lastRoom.${app.transport.mode}`);
  if (app.hotseat) hs.del();
  app.hotseat = false; app.hotIds = null;
  app.transport = app.defaultTransport;
  app.room = null; app.slot = -1;
  setUrl(null);
  render();
}

// ───────────────────────── state updates ─────────────────────────
function onRoom(room) {
  if (!app.room || room.code !== app.room.code) return;
  const lastQueued = app.ui.queue.length ? app.ui.queue[app.ui.queue.length - 1].version : app.room.version;
  if (room.version <= lastQueued) return;
  app.ui.queue.push(room);
  processQueue();
}

async function processQueue() {
  if (app.ui.animating) return;
  while (app.ui.queue.length) {
    const next = app.ui.queue.shift();
    const prev = app.room;
    app.room = next;
    computeSlot();
    const S = next.state;
    recordCombats(S);
    const fx = S.fx;
    const newFx = fx && fx.seq > app.ui.lastFxSeq;
    const backlog = app.ui.queue.length > 3;
    if (newFx) app.ui.lastFxSeq = fx.seq;
    if (newFx && fx.type === 'combatStart') { app.ui.shownCells = S.combat.cells; }
    else if (newFx && S.combat && prev.state.combat && fx.beats && fx.beats.length && !backlog) {
      await playFx(fx, app.ui.shownCells || prev.state.combat.cells);
    }
    app.ui.shownCells = S.combat ? S.combat.cells : null;
    await transitions(prev.state, S);
    app.ui.targeting = null;
    app.ui.hover = null; lastHoverKey = null; hideTip();
    closePopover();
    render();
  }
}

async function transitions(P, S) {
  if (P.phase === 'battle' && S.phase !== 'battle' && S.combat && S.combat.winner !== null) {
    const w = S.combat.winner;
    const mine = !app.hotseat && w === slotOf(S, app.playerId);
    const name = S.players[w].name;
    if (app.hotseat || mine) { sfx.win(); confetti(140); banner(app.hotseat ? `${name} WINS` : 'VICTORY', 'law', S.combat.endReason, 2200); }
    else { sfx.lose(); banner('DEFEAT', 'severed', S.combat.endReason, 2200); }
    app.ui.forceBattle = true; render(); app.ui.forceBattle = false;
    await sleep(2300);
  }
  if (S.phase === 'final' && P.phase !== 'final') { sfx.win(); confetti(220); }
  if (S.phase === 'battle' && P.phase !== 'battle') { app.ui.lastCount = null; }
  if (S.phase === 'battle' && S.combat && S.combat.winner === null) {
    const meNow = S.combat.active === app.slot;
    if (app.ui.prevActive !== S.combat.active && meNow && serverNow() >= S.combat.startsAt) { sfx.turn(); banner(app.hotseat ? `${S.players[app.slot].name.toUpperCase()}'S TURN` : 'YOUR TURN', 'law', '', 800); }
    app.ui.prevActive = S.combat.active;
  }
  if (S.run && P.run && S.run.corruption > P.run.corruption) { sfx.corrupt(); }
  if (['reward', 'node'].includes(S.phase) && P.phase !== S.phase) setTimeout(() => { sfx.card(); }, 100);
  app.ui.prevPhase = S.phase;
}

// ───────────────────────── combo playback ─────────────────────────
async function playFx(fx, startCells) {
  app.ui.animating = true;
  hideTip();
  const S = S_();
  app.ui.forceBattle = true;
  render(true);
  const cells = JSON.parse(JSON.stringify(startCells));
  const beats = fx.beats.slice(0, 40);
  const reactions = beats.filter((b) => !['action', 'turn', 'round'].includes(b.kind)).length;
  const dt = beats.length > 18 ? 150 : beats.length > 9 ? 230 : 330;
  let shown = 0;
  const chainEl = $('#chain');
  for (const b of beats) {
    Object.assign(cells, b.cells || {});
    const src = b.src || '';
    const isReaction = !['action', 'turn', 'round'].includes(b.kind);
    drawBoard({ cells, beat: { keys: b.keys, kind: beatClass(b), pops: b.pops } });
    playerPops(b.pops || []);
    if (b.kind === 'action') {
      ({ build: sfx.build, attack: sfx.capture, upgrade: sfx.upgrade, ability: sfx.relic, endTurn: () => {}, forceEndTurn: () => {} }[fx.type] || sfx.click)();
    } else if (b.kind === 'severed') {
      const who = S.players[b.owner] ? S.players[b.owner].name : '';
      banner('NETWORK SEVERED', 'severed', `${b.keys.length} ${who} structure${b.keys.length > 1 ? 's' : ''} isolated`, dt * 2.6);
      sfx.sever(); shake(true); flash('rgba(255,74,92,.35)');
    } else if (b.kind === 'restored') {
      banner('RECONNECTED', 'restored', '', dt * 2); sfx.restored();
    } else if (src.startsWith('law:')) {
      banner(b.label, 'law', 'LAW TRIGGERED', dt * 2.4); sfx.law(); fire(`#law-${src.slice(4)}`, 'fire');
    } else if (src.startsWith('relic:')) {
      banner(b.label, 'relic', `RELIC · ${S.players[b.owner] ? S.players[b.owner].name : ''}`, dt * 2.2); sfx.relic(); fire(`[data-relic="${src.slice(6)}"]`, 'fire');
    } else if (src.startsWith('doctrine:')) {
      banner(b.label, 'doctrine', 'DOCTRINE', dt * 2); sfx.power();
    } else if (src.startsWith('terrain:') || src.startsWith('corruption:')) {
      banner(b.label, 'terrain', '', dt * 2.4); sfx.destroy(); shake(true); flash('rgba(255,120,40,.35)');
    } else if (b.kind === 'reaction' && b.keys.length) { sfx.capture(); shake(false); }
    else if (b.kind === 'turn' && b.pops && b.pops.length) sfx.power();
    if (isReaction && fx.chain >= 2) {
      shown = Math.min(fx.chain, Math.max(shown + 1, Math.round((fx.chain * (beats.indexOf(b) + 1)) / beats.length)));
      showChain(shown);
      sfx.chain(shown);
    }
    await sleep(b.kind === 'turn' && !(b.keys.length || (b.pops && b.pops.length)) ? 0 : dt);
  }
  if (fx.chain >= 2) { showChain(fx.chain, true); if (fx.chain >= 5) { confetti(40); sfx.rare(); } }
  if (fx.aborted) toast('Chain halted by the anti-loop guard (depth 30) — see the chronicle', 'err');
  setTimeout(() => { chainEl.innerHTML = ''; chainEl.className = ''; }, fx.chain >= 2 ? 1600 : 0);
  app.ui.forceBattle = false;
  app.ui.animating = false;
  void reactions;
}
function beatClass(b) {
  if (b.kind === 'severed') return 'severed';
  if (b.kind === 'restored') return 'restored';
  const src = b.src || '';
  if (src.startsWith('law:')) return 'law';
  if (src.startsWith('relic:')) return 'relic';
  return '';
}
function showChain(n, final = false) {
  const el = $('#chain');
  el.className = n >= 8 ? 'inferno' : n >= 4 ? 'hot' : '';
  el.innerHTML = `<span class="n">x${n}</span><span class="l">${final ? (n >= 8 ? 'BROKEN!!' : n >= 5 ? 'INSANE' : 'CHAIN') : 'CHAIN'}</span>`;
}
function fire(sel, cls) {
  const el = document.querySelector(sel);
  if (!el) return;
  el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls);
}
function playerPops(pops) {
  for (const p of pops) {
    if (p.k) continue;
    const el = document.querySelector(`#pw${p.p}`);
    if (el) { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
  }
}

// ───────────────────────── rendering ─────────────────────────
function render(keepBattleLayout = false) {
  const root = $('#app');
  const S = S_();
  if (!S) {
    root.innerHTML = UI.homeHTML(app) + (app.ui.modal === 'rules' ? UI.rulesHTML() : '') + topRight();
    renderDebug();
    return;
  }
  let phase = S.phase;
  if (app.ui.forceBattle && S.combat) phase = 'battle';
  if (phase === 'battle') {
    const C = S.combat;
    const mine = C.active === app.slot && C.winner === null && !app.ui.animating;
    app.ui.legal = mine ? legalMoves(S, app.slot) : null;
    app.ui.abilities = mine ? listAbilities(S, app.slot) : [];
    if (!keepBattleLayout || !$('#board')) {
      const logEl = $('#loglist');
      const atBottom = !logEl || logEl.scrollTop + logEl.clientHeight >= logEl.scrollHeight - 30;
      root.innerHTML = UI.battleHTML(app) + topRight();
      const nl = $('#loglist'); if (nl && atBottom) nl.scrollTop = nl.scrollHeight;
    }
    drawBoard();
  } else {
    const html = { lobby: UI.lobbyHTML, reward: UI.rewardHTML, map: UI.mapHTML, node: UI.nodeHTML, final: UI.finalHTML }[phase];
    root.innerHTML = (html ? html(app) : '') + topRight();
  }
  if (app.ui.modal === 'rules') root.insertAdjacentHTML('beforeend', UI.rulesHTML());
  renderDebug();
  tick();
}

function drawBoard(extra = {}) {
  const el = $('#board');
  const S = S_();
  if (!el || !S || !S.combat) return;
  const C = S.combat;
  const t = TERRAINS[C.terrain];
  const ab = app.ui.targeting ? app.ui.abilities.find((a) => a.id === app.ui.targeting) : null;
  el.innerHTML = renderBoard({
    S, me: app.hotseat || app.slot < 0 ? 0 : app.slot,
    cells: extra.cells || null,
    legal: extra.cells || ab ? null : app.ui.legal,
    abilityTargets: ab && !extra.cells ? ab.targets : null,
    hover: extra.cells ? null : app.ui.hover,
    beat: extra.beat || null,
    showCoords: app.ui.showCoords,
    showNetwork: app.ui.showNetwork,
    warn: t.warn ? t.warn(C) : null,
  });
}

function refreshPresence() {
  const S = S_();
  if (!S) return;
  if (S.phase === 'lobby') render();
  else if (S.phase === 'battle' && !app.ui.animating) { const l = $('#left'); if (l) l.innerHTML = UI.playersHTML(app); }
}

const topRight = () => `<div class="topright">
  <button class="iconbtn" data-act="mute" title="Sound">${isMuted() ? '🔇' : '🔊'}</button>
  <button class="iconbtn" data-act="rules" title="How to play">?</button>
  ${app.room ? '<button class="iconbtn" data-act="toggleNet" title="Show/hide network lines">⌁</button><button class="iconbtn" data-act="home" title="Back to home (you can rejoin with the code)">⌂</button>' : ''}
  ${!app.ui.debug ? '<button class="iconbtn" data-act="debugOn" title="Debug panel">⚙</button>' : ''}
</div>`;

// ───────────────────────── timers / countdown ─────────────────────────
function tick() {
  const S = S_();
  const cd = $('#countdown');
  if (!S || S.phase !== 'battle' || !S.combat) { if (cd) cd.remove(); return; }
  const C = S.combat;
  const now = serverNow();
  const left = C.startsAt - now;
  if (left > 0 && C.winner === null) {
    const n = Math.ceil(left / 1000);
    if (!cd) document.body.insertAdjacentHTML('beforeend', '<div id="countdown"><div><div class="n"></div><div class="s"></div></div></div>');
    const box = $('#countdown');
    if (app.ui.lastCount !== n) {
      app.ui.lastCount = n;
      box.querySelector('.n').textContent = n > 3 ? 3 : n;
      box.querySelector('.n').style.animation = 'none'; void box.offsetWidth; box.querySelector('.n').style.animation = '';
      box.querySelector('.s').textContent = `COMBAT ${C.index + 1} · ${TERRAINS[C.terrain].name.toUpperCase()}`;
      sfx.count();
    }
  } else if (cd) {
    cd.remove(); sfx.go(); banner('FIGHT!', 'law', `${S.players[C.first].name} moves first`, 900);
    if (C.active === app.slot) setTimeout(() => sfx.turn(), 500);
  }
  const tEl = $('#timer');
  if (tEl && C.winner === null && left <= 0) {
    const { left: tl, text } = UI.timerText(C, now);
    tEl.textContent = text;
    tEl.className = `timer ${tl < 15000 ? 'low' : ''}`;
    const f = $('#force');
    if (f) {
      const can = tl <= 0 && C.active !== app.slot && !app.hotseat;
      const html = can ? '<button class="btn small danger" data-act="forceEnd">Force end turn</button>' : '';
      if (f.innerHTML !== html) f.innerHTML = html;
    }
  }
}

// ───────────────────────── sending ─────────────────────────
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`);

async function sendAction(type, payload = {}) {
  if (app.ui.pending || !app.room) return;
  app.ui.pending = true;
  document.body.style.cursor = 'progress';
  const action = { actionId: uid(), roomId: app.room.id, playerId: actingId(), stateVersion: app.room.version, type, payload, timestamp: Date.now() };
  let res;
  try { res = await app.transport.send(app.room, { type: 'action', action }, actingId()); } catch (e) { res = { ok: false, error: e.message }; }
  app.ui.pending = false;
  document.body.style.cursor = '';
  if (!res || !res.ok) {
    sfx.error();
    if (res && res.code === 'STALE_STATE') { toast('Board changed — resynced', ''); const r = await app.transport.fetch(app.room); if (r) onRoom(r); }
    else toast(res ? res.error : 'Network error', 'err');
    return;
  }
  if (res.room) onRoom(res.room);
}
async function sendCmd(cmd, asId = actingId()) {
  const res = await app.transport.send(app.room, cmd, asId);
  if (!res || !res.ok) { sfx.error(); toast(res ? res.error : 'Network error', 'err'); return res; }
  if (res.room) onRoom(res.room);
  return res;
}

// ───────────────────────── input ─────────────────────────
function wire() {
  document.addEventListener('pointerdown', () => sfx.unlock(), { once: true });
  const root = document.body;
  root.addEventListener('click', onClick);
  root.addEventListener('mousemove', onMove);
  root.addEventListener('mouseleave', hideTip);
  document.addEventListener('keydown', (e) => {
    if (e.target && e.target.tagName === 'INPUT') { if (e.key === 'Enter') { const a = e.target.id === 'code' ? 'join' : 'create'; doAct(a); } return; }
    if (e.key === 'Escape') { app.ui.targeting = null; app.ui.modal = null; closePopover(); render(); }
    if (e.key === 'Enter' && S_() && S_().phase === 'battle' && S_().combat.active === app.slot) sendAction('endTurn');
  });
}

async function onClick(e) {
  const hit = e.target.closest('[data-k]');
  if (hit && $('#board') && $('#board').contains(hit)) return onHex(hit.dataset.k, e);
  const el = e.target.closest('[data-act]');
  if (!el) { if (!e.target.closest('.popover')) closePopover(); return; }
  const stop = e.target.closest('[data-stop]');
  if (stop && el.contains(stop)) return; // click inside modal content, not on one of its buttons
  if (el.disabled) return;
  sfx.click();
  await doAct(el.dataset.act, el.dataset.v, el);
}

async function doAct(act, v, el) {
  const S = S_();
  switch (act) {
    case 'create': {
      const name = saveName();
      const res = await app.transport.createRoom({ name, options: { debug: app.ui.debug }, seed: params.get('seed') || undefined });
      if (!res.ok) return toast(res.error, 'err');
      return enterRoom(res.room);
    }
    case 'join': {
      const name = saveName();
      const code = normalizeCode(($('#code') || {}).value);
      if (code.length < 4) { sfx.error(); return toast('Enter the room code', 'err'); }
      const existing = await app.transport.resume(code);
      if (existing) return enterRoom(existing);
      const res = await app.transport.joinRoom({ code, name });
      if (!res.ok) { sfx.error(); return toast(res.error === 'ROOM FULL' ? 'ROOM FULL' : res.error, 'err'); }
      return enterRoom(res.room);
    }
    case 'hotseat': {
      const name = saveName();
      const lt = app.transport.mode === 'local' ? app.transport : new LocalTransport();
      const pid = await lt.init();
      const ids = [pid, `${pid}-p2`];
      const res = await lt.createRoom({ name: name || 'Azure', options: { debug: app.ui.debug }, seed: params.get('seed') || undefined, playerId: ids[0] });
      const j = await lt.joinRoom({ code: res.room.code, name: 'Ember', playerId: ids[1] });
      app.transport = lt; app.hotseat = true; app.hotIds = ids;
      return enterRoom(j.room);
    }
    case 'rules': app.ui.modal = 'rules'; return render();
    case 'closeModal': app.ui.modal = null; return render();
    case 'mute': toggleMute(); return render();
    case 'toggleNet': app.ui.showNetwork = !app.ui.showNetwork; return drawBoard();
    case 'copyCode': if (await copy(S.code)) toast(`Copied ${S.code}`, 'ok'); return;
    case 'copyLink': if (await copy(UI.inviteLink(S.code))) toast('Invite link copied', 'ok'); return;
    case 'leave': return leave();
    case 'home': if (S && S.phase !== 'lobby' && S.phase !== 'final' && !confirm('Leave this game? You can come back with the room code.')) return null; return leave();
    case 'debugOn': app.ui.debug = true; return render();
    case 'doctrine':
      if (app.hotseat) { await sendCmd({ type: 'lobby', op: 'doctrine', value: v }, app.hotIds[0]); return; }
      return sendCmd({ type: 'lobby', op: 'doctrine', value: v });
    case 'runLength': return sendCmd({ type: 'lobby', op: 'options', value: { runLength: v } });
    case 'ready': {
      if (app.hotseat) {
        await sendCmd({ type: 'lobby', op: 'ready', value: true }, app.hotIds[1]);
        return sendCmd({ type: 'lobby', op: 'ready', value: true }, app.hotIds[0]);
      }
      return sendCmd({ type: 'lobby', op: 'ready', value: !S.players[app.slot].ready });
    }
    case 'endTurn': return sendAction('endTurn');
    case 'forceEnd': return sendAction('forceEndTurn');
    case 'ability': {
      const ab = app.ui.abilities.find((a) => a.id === v);
      if (!ab || !ab.available) return;
      if (ab.target === 'none') return sendAction('ability', { id: v });
      app.ui.targeting = app.ui.targeting === v ? null : v;
      $('#actionbar').innerHTML = UI.actionbarHTML(app);
      return drawBoard();
    }
    case 'pickRelic': return sendAction('pickRelic', { id: v });
    case 'pickBoon': return sendAction('pickBoon', { id: v });
    case 'voteLaw': return sendAction('voteLaw', { id: v });
    case 'voteRoute': return sendAction('voteRoute', { index: Number(v) });
    case 'choose': return sendAction('choose', { value: v });
    case 'rematch': return sendAction('rematch');
    case 'upgrade': closePopover(); return sendAction('upgrade', { hex: el.dataset.k, to: v });
    case 'dbg': return debugCmd(v, el);
    default: return null;
  }
}

function saveName() {
  const n = (($('#name') || {}).value || '').trim().slice(0, 16);
  app.ui.name = n; store.set('name', n);
  return n;
}

function onHex(k, e) {
  const S = S_();
  if (!S || S.phase !== 'battle' || app.ui.animating) return;
  const C = S.combat;
  if (C.active !== app.slot || C.winner !== null) { sfx.error(); return toast(`It's ${S.players[C.active].name}'s turn`, ''); }
  if (serverNow() < C.startsAt) return;
  if (app.ui.targeting) {
    const ab = app.ui.abilities.find((a) => a.id === app.ui.targeting);
    if (ab && ab.targets.includes(k)) { app.ui.targeting = null; return sendAction('ability', { id: ab.id, hex: k }); }
    sfx.error(); return toast('Not a valid target for this ability', 'err');
  }
  const L = app.ui.legal;
  if (!L) return;
  if (L.build.some((b) => b.k === k)) return sendAction('build', { hex: k });
  if (L.attack.some((a) => a.k === k)) return sendAction('attack', { hex: k });
  const up = L.upgrade.find((u) => u.k === k);
  if (up) return openPopover(k, up.to, e);
  sfx.error();
  toast(whyNot(S, k), 'err');
}

function whyNot(S, k) {
  const C = S.combat; const p = app.slot;
  const c = C.cells[k];
  if (c.t === 'water' || c.t === 'lava' || c.t === 'void') return `${c.t[0].toUpperCase()}${c.t.slice(1)} — nothing can be built here`;
  if (!c.s) {
    if (c.scorch && c.scorch >= C.round) return 'Scorched earth — unbuildable until next round';
    if (!canBuildAt(S, C, p, k)) return 'Build next to your ACTIVE (connected) network';
    return 'No action left — end your turn';
  }
  if (c.s.o === p) {
    if (c.s.iso) return 'Isolated — reconnect it first';
    if (c.s.k === 'village') return 'No action left';
    return 'Nothing to do with this structure';
  }
  if (c.s.o === -1) return 'Neutral — build next to it to annex it';
  const info = attackInfo(S, C, p, k);
  if (info && !info.ok) return `Can't attack: ${info.reason}`;
  return C.actions < 1 ? 'No action left' : 'Not possible';
}

function openPopover(k, options, e) {
  closePopover();
  const names = { tower: '♜ Tower · protects neighbours', mine: '◆ Mine · +1⚡ per turn' };
  const div = document.createElement('div');
  div.className = 'popover';
  div.innerHTML = options.map((o) => `<button class="btn small ${o === 'tower' ? '' : 'gold'}" data-act="upgrade" data-v="${o}" data-k="${k}">${S_().combat.cells[k].s.k === 'mine' ? '⌂ Fortify (Tower + Mine)' : names[o]}</button>`).join('');
  div.style.left = `${Math.min(window.innerWidth - 330, e.clientX + 8)}px`;
  div.style.top = `${e.clientY + 8}px`;
  document.body.appendChild(div);
  app.ui.popover = div;
}
function closePopover() { if (app.ui.popover) { app.ui.popover.remove(); app.ui.popover = null; } }

// ── hover: board tooltip with deterministic preview of the chain reaction ──
let tipEl = null;
let lastHoverKey = null;
function onMove(e) {
  const tipT = e.target.closest('[data-tip]');
  if (tipT) return showTip(UI.tipFor(tipT.dataset.tip), e);
  const hit = e.target.closest('[data-k]');
  if (!hit || !$('#board') || !$('#board').contains(hit) || app.ui.animating) {
    if (app.ui.hover) { app.ui.hover = null; lastHoverKey = null; drawBoard(); }
    return hideTip();
  }
  const k = hit.dataset.k;
  if (k !== lastHoverKey) {
    lastHoverKey = k; app.ui.hover = k; drawBoard();
    app.ui.hoverTip = hexTip(k);
  }
  showTip(app.ui.hoverTip, e);
}
function hexTip(k) {
  const S = S_(); const C = S.combat; const p = app.slot;
  const c = C.cells[k];
  const terr = c.t === 'land' ? '' : ` · ${c.t}`;
  let html = `<b>${H.label(k)}</b>${terr}${c.site ? ` · ★ Site${c.star ? ' (×2)' : ''}` : ''}`;
  if (c.s) {
    const s = c.s;
    const who = s.o === -1 ? 'Neutral' : esc(S.players[s.o].name);
    const st = s.o === -1 ? 'annex by building next to it' : s.exp ? '<span style="color:var(--danger)">EXPOSED</span> — build next to it to annex' : s.iso ? '<span style="color:var(--danger)">ISOLATED</span>' : 'Active';
    html += `<br/>${who} ${s.k}${s.fort ? ' (fortified)' : ''}${s.ward ? ' (ward)' : ''}${s.duchy ? ' (duchy)' : ''} — ${st}`;
    if (s.o >= 0 && isProtected(S, C, k)) html += '<br/>🛡 Protected by a Tower';
    if (s.o >= 0 && s.o !== p && p >= 0) { const info = attackInfo(S, C, p, k); if (info && info.req) html += `<br/>Your pressure: <b>${info.pr}/${info.req}</b>`; }
  }
  if (c.rubble) html += '<br/>Rubble (Salvage: free build)';
  const L = app.ui.legal;
  let action = null;
  if (app.ui.targeting) {
    const ab = app.ui.abilities.find((a) => a.id === app.ui.targeting);
    if (ab && ab.targets.includes(k)) action = { type: 'ability', payload: { id: ab.id, hex: k }, label: ab.name };
  } else if (L) {
    const b = L.build.find((x) => x.k === k);
    if (b) action = { type: 'build', payload: { hex: k }, label: `Build Village${b.pay !== 'action' ? ` (${b.pay === 'free' ? 'FREE BUILD' : b.pay})` : ''}` };
    else if (L.attack.some((x) => x.k === k)) action = { type: 'attack', payload: { hex: k }, label: 'ATTACK — capture it' };
    else if (L.upgrade.some((x) => x.k === k)) html += '<br/><b>Click:</b> upgrade (Tower / Mine)';
  }
  if (action) {
    const pv = previewBattleAction(S, p, action);
    html += `<br/><b>Click:</b> ${esc(action.label)}`;
    if (pv.ok) {
      const bits = [];
      if (pv.gained) bits.push(`<span>+${pv.gained} taken</span>`);
      if (pv.isolatedEnemy) bits.push(`<span class="hot">✂ isolates ${pv.isolatedEnemy}</span>`);
      if (pv.neutral) bits.push(`<span class="hot">${pv.neutral} → neutral</span>`);
      if (pv.destroyed) bits.push(`<span class="hot">💥 ${pv.destroyed} destroyed</span>`);
      if (pv.power > 0) bits.push(`<span>+${pv.power}⚡</span>`);
      if (pv.lost) bits.push(`<span class="bad">you lose ${pv.lost}</span>`);
      if (pv.isolatedMine) bits.push(`<span class="bad">isolates ${pv.isolatedMine} of yours</span>`);
      if (pv.chain >= 2) bits.push(`<span class="hot">CHAIN x${pv.chain}</span>`);
      if (pv.winner !== null && pv.winner !== undefined) bits.push(`<span class="hot">${pv.winner === p ? '★ WINS THE COMBAT' : 'LOSES THE COMBAT'}</span>`);
      if (bits.length) html += `<div class="pv">${bits.join('')}</div>`;
    }
  }
  return html;
}
function showTip(html, e) {
  if (!html) return hideTip();
  if (!tipEl) { tipEl = document.createElement('div'); tipEl.className = 'tooltip'; document.body.appendChild(tipEl); }
  if (tipEl._h !== html) { tipEl.innerHTML = html; tipEl._h = html; }
  const x = Math.min(window.innerWidth - 300, e.clientX + 16);
  const y = Math.min(window.innerHeight - tipEl.offsetHeight - 10, e.clientY + 16);
  tipEl.style.left = `${x}px`; tipEl.style.top = `${y}px`;
  tipEl.style.display = 'block';
}
function hideTip() { if (tipEl) tipEl.style.display = 'none'; }

// ───────────────────────── DEBUG ─────────────────────────
function renderDebug() {
  let el = $('#debug');
  if (!app.ui.debug) { if (el) el.remove(); return; }
  const S = S_();
  const can = S && S.options.debug;
  const sum = summary();
  const html = `<div class="sect-title"><span>DEBUG</span><button class="btn small" data-act="dbg" data-v="close">×</button></div>
    <div class="row"><label><input type="checkbox" data-act="dbg" data-v="coords" ${app.ui.showCoords ? 'checked' : ''}/> coords</label>
    <label><input type="checkbox" data-act="dbg" data-v="net" ${app.ui.showNetwork ? 'checked' : ''}/> network</label>
    <label><input type="checkbox" data-act="dbg" data-v="json" ${app.ui.showJson ? 'checked' : ''}/> state JSON</label></div>
    ${S ? `<div class="muted">room ${esc(S.code)} · v${S.version} · seed ${esc(S.seed)} · you P${app.slot + 1} · ${app.transport.mode}${app.hotseat ? ' · hotseat' : ''}</div>` : '<div class="muted">Create a room with ?debug=1 to enable cheats. ?seed=xyz fixes the seed.</div>'}
    ${can && S.combat ? `
      <div class="row"><button class="btn small" data-act="dbg" data-v="power">+5⚡ me</button><button class="btn small" data-act="dbg" data-v="powerOther">+5⚡ rival</button><button class="btn small" data-act="dbg" data-v="actions">+1 action</button></div>
      <div class="row"><button class="btn small" data-act="dbg" data-v="switch">Switch active player</button><button class="btn small" data-act="dbg" data-v="skipCd">Skip countdown</button></div>
      <div class="row"><button class="btn small gold" data-act="dbg" data-v="win">Win now</button><button class="btn small" data-act="dbg" data-v="lose">Rival wins</button></div>
      <div class="row"><select id="dbgTerrain">${Object.keys(TERRAINS).map((t) => `<option>${t}</option>`).join('')}</select><button class="btn small" data-act="dbg" data-v="reset">Reset combat</button></div>` : ''}
    ${can && S.run ? `
      <div class="row"><select id="dbgLaw">${[...NORMAL_LAW_IDS, ...FORBIDDEN_LAW_IDS].map((l) => `<option value="${l}">${LAWS[l].name}</option>`).join('')}</select><button class="btn small" data-act="dbg" data-v="law">Add law</button></div>
      <div class="row"><select id="dbgRelic">${RELIC_IDS.map((r) => `<option value="${r}">${RELICS[r].name}</option>`).join('')}</select><button class="btn small" data-act="dbg" data-v="relic">Add relic</button></div>
      <div class="row"><button class="btn small" data-act="dbg" data-v="corr">Corruption +1</button><button class="btn small" data-act="dbg" data-v="corr3">+3</button></div>` : ''}
    <div class="muted" style="margin-top:6px">Analytics: ${sum.combats} combats${sum.combats ? ` · avg ${sum.avgDurationSec}s · P1 win ${Math.round(sum.p1WinRate * 100)}% · max chain ${sum.maxChain}` : ''}</div>
    ${app.ui.showJson && S ? `<pre>${esc(JSON.stringify(S, null, 1).slice(0, 60000))}</pre>` : ''}`;
  if (!el) { el = document.createElement('div'); el.id = 'debug'; el.className = 'panel'; document.body.appendChild(el); }
  el.innerHTML = html;
}

async function debugCmd(v) {
  const S = S_();
  const me = app.slot; const other = me === 0 ? 1 : 0;
  const d = (op, extra = {}) => sendCmd({ type: 'debug', op, ...extra });
  switch (v) {
    case 'close': app.ui.debug = false; return renderDebug();
    case 'coords': app.ui.showCoords = !app.ui.showCoords; drawBoard(); return renderDebug();
    case 'net': app.ui.showNetwork = !app.ui.showNetwork; drawBoard(); return renderDebug();
    case 'json': app.ui.showJson = !app.ui.showJson; return renderDebug();
    case 'power': return d('addPower', { n: 5, player: me });
    case 'powerOther': return d('addPower', { n: 5, player: other });
    case 'actions': return d('addActions', { n: 1 });
    case 'switch': return d('setActive', { player: S.combat.active === 0 ? 1 : 0 });
    case 'skipCd': return d('skipCountdown');
    case 'win': return d('winNow', { player: me });
    case 'lose': return d('winNow', { player: other });
    case 'reset': return d('resetCombat', { terrain: $('#dbgTerrain').value });
    case 'law': return d('addLaw', { id: $('#dbgLaw').value });
    case 'relic': return d('addRelic', { id: $('#dbgRelic').value, player: me });
    case 'corr': return d('corruption', { n: 1 });
    case 'corr3': return d('corruption', { n: 3 });
    default: return null;
  }
}

boot().catch((e) => { console.error(e); toast(`Boot failed: ${e.message}`, 'err'); });

// silence unused-import linters
void [COUNTDOWN_MS, TURN_TIME_LIMIT_MS, pressure, upgradeOptions, KINDS, flash];
