// Screen templates (HTML strings). Event wiring lives in main.js via data-act attributes.
import {
  LAWS, RELICS, DOCTRINES, DOCTRINE_IDS, BOONS, TERRAINS, OBJECTIVES, NODE_TYPES, EVENTS, CORRUPTION_TIERS,
  nodeOptions, captainOf, prestigeTarget, effectiveObjective, roundLimit, TURN_TIME_LIMIT_MS, structuresOf,
} from '../engine/index.js';
import { esc } from './dom.js';

const PN = (S, p) => esc(S.players[p] ? S.players[p].name : (p === 0 ? 'Azure' : 'Ember'));
const pcls = (p) => `p${p}-t`;

// ───────────────────────── HOME ─────────────────────────
export function homeHTML(app) {
  const code = app.ui.prefillCode || '';
  const online = app.transport.mode === 'online';
  return `
  <div class="home">
    <svg class="home-bg" viewBox="0 0 800 600" preserveAspectRatio="xMidYMid slice">${bgHexes()}</svg>
    <div class="home-card panel">
      <div class="logo">EMPIRE<br/>LOOP</div>
      <div class="logo-sub">rewrite the laws of the board</div>
      <input id="name" class="input" maxlength="16" placeholder="Your name" value="${esc(app.ui.name)}" autocomplete="nickname"/>
      <button class="btn gold big" data-act="create" style="width:100%;margin-top:12px">⚔ Create game</button>
      <div class="or">OR JOIN</div>
      <div class="row">
        <input id="code" class="input code" maxlength="6" placeholder="K7HF2" value="${esc(code)}" autocomplete="off" autocapitalize="characters"/>
        <button class="btn big ${code ? 'gold' : ''}" data-act="join" style="flex:0 0 auto">Join</button>
      </div>
      <div class="row" style="margin-top:16px">
        <button class="btn ghost small" data-act="hotseat">Hotseat · 1 screen</button>
        <button class="btn ghost small" data-act="rules">How to play · 90s</button>
      </div>
      <div class="mode-badge ${online ? '' : 'local'}">${online
        ? '<b>● ONLINE</b> — Supabase connected. Send the code to a friend anywhere.'
        : '<b>● LOCAL MODE</b> — no Supabase config: play in two tabs of this browser (or hotseat). See README to go online.'}</div>
    </div>
  </div>`;
}
function bgHexes() {
  let s = '';
  for (let i = 0; i < 70; i++) {
    const x = (i * 137) % 800; const y = (i * 241) % 600; const r = 12 + ((i * 7) % 30);
    const pts = [0, 1, 2, 3, 4, 5].map((j) => `${x + r * Math.cos(j * Math.PI / 3)},${y + r * Math.sin(j * Math.PI / 3)}`).join(' ');
    s += `<polygon points="${pts}" fill="none" stroke="${i % 3 === 0 ? '#e8c26a' : i % 3 === 1 ? '#3da5ff' : '#ff7b2e'}" stroke-opacity="${0.08 + (i % 5) * 0.03}" stroke-width="1.5"/>`;
  }
  return s;
}

export function rulesHTML() {
  return `<div class="modal-bg" data-act="closeModal"><div class="modal panel" data-stop="1">
    <h2>EMPIRE LOOP in 90 seconds</h2>
    <ol>
      <li><b>Your empire is a network.</b> Everything connected to your <b>Capital</b> is ACTIVE (bright lines). Cut off = ISOLATED (red ✕): it stops producing and protecting.</li>
      <li><b>1 action per turn:</b> build a <b>Village</b> next to your active network, or upgrade a Village into a <b>Tower</b> (protects adjacent hexes) or a <b>Mine</b> (+1 ⚡ Power per turn).</li>
      <li><b>Attack</b> an enemy structure touched by <b>2</b> of your active structures (3 for a Tower). It becomes yours. Towers shield their neighbours.</li>
      <li><b>Cut</b> the enemy network → their isolated sector becomes EXPOSED after their turn → build next to it to <b>annex</b> it for free.</li>
      <li><b>Win the combat</b> by the objective (Domination: hold the gold ★ Sites at round end). A Capital with no friendly neighbour at the end of its owner's turn falls.</li>
      <li>After each combat: the <b>winner</b> takes a Relic (cheats for you), the <b>loser</b> takes a Revenge Boon, and you <b>both vote a new LAW</b> that rewrites the world. On a split, the loser decides.</li>
      <li>Strong laws add <b>Corruption</b>: the world mutates (rivers, volcanoes, ruins, doom pulses). 5 combats. The last one is worth double.</li>
    </ol>
    <p class="muted">Nothing on the board is random. Every chain reaction is the logical result of the rules you chose. Break them better than your rival.</p>
    <div style="text-align:right"><button class="btn gold" data-act="closeModal">Got it</button></div>
  </div></div>`;
}

// ───────────────────────── LOBBY ─────────────────────────
export function lobbyHTML(app) {
  const S = app.room.state;
  const me = app.slot;
  const link = inviteLink(S.code);
  const slot = (p) => {
    const pl = S.players[p];
    const on = pl && app.online.has(pl.id);
    if (!pl) return `<div class="slot panel p${p}"><div class="who">PLAYER ${p + 1}</div><div class="name muted">Waiting…</div><div class="muted">Share the code or link</div></div>`;
    const d = DOCTRINES[pl.doctrine];
    return `<div class="slot panel p${p}">
      <div class="who">PLAYER ${p + 1}${p === me ? ' · YOU' : ''}</div>
      <div class="name">${esc(pl.name)}</div>
      <div class="status"><span class="tag"><span class="dot ${on ? 'on' : ''}"></span>${on ? 'Connected' : 'Offline'}</span>
        ${pl.ready ? '<span class="tag ready-badge">✔ READY</span>' : '<span class="tag muted">Not ready</span>'}
        <span class="tag">${d.icon} ${d.name}</span></div></div>`;
  };
  const myDoc = S.players[me] ? S.players[me].doctrine : null;
  const ready = S.players[me] && S.players[me].ready;
  const both = S.players[0] && S.players[1];
  return `<div class="lobby">
    <div class="room-code panel">
      <div class="lbl">ROOM CODE</div>
      <div class="code">${esc(S.code)}</div>
      <div class="btns"><button class="btn" data-act="copyCode">⧉ Copy code</button><button class="btn" data-act="copyLink">🔗 Copy invite link</button></div>
      ${app.transport.mode === 'local' ? '<div class="muted" style="margin-top:8px;font-size:12px">Local mode: open the link in another tab of this browser.</div>' : ''}
    </div>
    <div class="slots">${slot(0)}${slot(1)}</div>
    <div class="panel" style="padding:16px">
      <div class="sect-title"><span>Choose your doctrine — it shapes your build, never your whole strategy</span></div>
      <div class="doctrines">${DOCTRINE_IDS.map((id) => {
        const d = DOCTRINES[id];
        return `<button class="doc ${myDoc === id ? 'sel' : ''}" data-act="doctrine" data-v="${id}">
          <div class="ic">${d.icon}</div><div class="nm">${d.name}</div><div class="tl">${d.tagline}</div>
          <div class="ps">${esc(d.passive)}</div><div class="ab"><b>${d.ability.name}</b>${d.ability.cost ? ` (${d.ability.cost}⚡)` : ''}: ${esc(d.ability.desc)}</div></button>`;
      }).join('')}</div>
    </div>
    <div class="lobby-foot">
      <div class="seg">${['short', 'standard'].map((v) => `<button class="${S.options.runLength === v ? 'on' : ''}" data-act="runLength" data-v="${v}" ${me !== 0 ? 'disabled' : ''}>${v === 'short' ? 'Short run · 3 combats' : 'Standard run · 5 combats'}</button>`).join('')}</div>
      <button class="btn big ${ready ? '' : 'gold pulse'}" data-act="ready" ${both || app.hotseat ? '' : 'disabled'}>${ready ? 'Cancel ready' : (app.hotseat ? 'START (both ready)' : 'READY')}</button>
      <button class="btn ghost small" data-act="leave">Leave</button>
    </div>
    ${!both ? '<div class="waiting">Waiting for player 2…</div>' : ''}
  </div>`;
}
export const inviteLink = (code) => `${location.origin}${location.pathname}?room=${code}`;

// ───────────────────────── BATTLE ─────────────────────────
export function battleHTML(app) {
  return `<div class="battle">
    <div class="hud panel" id="hud">${hudHTML(app)}</div>
    <div class="side left" id="left">${playersHTML(app)}</div>
    <div class="board-wrap" id="boardwrap"><div id="board" style="width:100%;height:100%;display:flex;align-items:center;justify-content:center"></div>${terrainBadge(app)}</div>
    <div class="side right" id="right">${lawsHTML(app.room.state)}${logHTML(app.room.state)}</div>
    <div class="actionbar panel" id="actionbar">${actionbarHTML(app)}</div>
  </div>`;
}

export function terrainBadge(app) {
  const S = app.room.state; const C = S.combat;
  const t = TERRAINS[C.terrain];
  const w = t.warn ? t.warn(C) : null;
  return `<div class="terrain-badge" title="${esc(t.desc)}">${t.icon} ${t.name}${C.terrain === 'frozen' ? (C.round % 2 ? ' · ❄ FROZEN (ice blocks)' : ' · THAW') : ''}</div>
    ${w ? `<div class="warn-badge">⚠ ${esc(w.text)}</div>` : ''}`;
}

export function hudHTML(app) {
  const S = app.room.state; const C = S.combat;
  const obj = effectiveObjective(S, C);
  const O = OBJECTIVES[obj];
  const target = prestigeTarget(S, C);
  const mine = C.active === app.slot && !app.spectating;
  const bar = (p) => {
    const v = target ? C.ps[p].prestige : structuresOf(C, p).length;
    const max = target || 20;
    return `<div class="row"><span class="${pcls(p)}" style="width:70px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${PN(S, p)}</span><div class="track"><div class="fill p${p}" style="width:${Math.min(100, (v / max) * 100)}%"></div></div><span>${v}${target ? `/${target}` : ''}</span></div>`;
  };
  return `<div class="obj"><span class="ic">${O.icon}</span><div><div class="nm">${O.name}${C.node === 'boss' ? ' · FINAL' : C.node === 'elite' ? ' · ELITE' : ''}</div><div class="ds">${esc(O.desc)}</div></div></div>
    <div class="pbar">${bar(0)}${bar(1)}</div>
    <div class="round title">Round ${C.round}/${roundLimit(S, obj)}${obj === 'domination' && C.domStreak.some((x) => x) ? ` · ★ ${Math.max(...C.domStreak)}/3` : ''}</div>
    <div class="spacer"></div>
    <div class="turn-pill ${mine ? 'mine' : ''}">${C.winner !== null ? 'COMBAT OVER' : mine ? 'YOUR TURN' : `${PN(S, C.active)}'s turn`} <span class="timer" id="timer"></span></div>
    <span id="force"></span>`;
}

export function playersHTML(app) {
  const S = app.room.state; const C = S.combat;
  const order = app.slot === 1 ? [1, 0] : [0, 1];
  return order.map((p) => {
    const ps = C.ps[p]; const rp = S.run.players[p];
    const d = DOCTRINES[rp.doctrine];
    const on = S.players[p] && app.online.has(S.players[p].id);
    const relics = rp.relics.map((id) => {
      const r = RELICS[id];
      const extra = id === 'blood_of_kings' ? `<span class="cnt">${rp.bloodCharges}/5</span>` : id === 'crown_of_conquest' && C.active === p ? `<span class="cnt">${Math.min(3, ps.takenThisTurn)}/3</span>` : '';
      return `<div class="relic-ic" data-tip="relic:${id}" data-relic="${id}">${r.icon}${extra}</div>`;
    }).join('');
    const boons = ps.boons.map((id) => `<div class="relic-ic boon" data-tip="boon:${id}">${BOONS[id].icon}</div>`).join('');
    return `<div class="pcard panel p${p} ${C.active === p && C.winner === null ? 'active' : ''}" id="pcard${p}">
      <div class="top"><span class="dot ${on ? 'on' : ''}" title="${on ? 'Connected' : 'Offline'}"></span><span class="nm">${PN(S, p)}${p === app.slot && !app.hotseat ? ' (you)' : ''}</span>
        <span class="tag" data-tip="doctrine:${rp.doctrine}">${d.icon} ${d.name}</span></div>
      <div class="stats">
        <div class="stat power" id="pw${p}"><div class="v">${ps.power}</div><div class="k">⚡ Power</div></div>
        <div class="stat act"><div class="v">${C.active === p ? C.actions : '–'}</div><div class="k">Actions</div></div>
        <div class="stat free"><div class="v">${ps.freeBuilds}</div><div class="k">Free builds</div></div>
      </div>
      <div class="relics">${relics}${boons}${!relics && !boons ? '<span class="muted" style="font-size:11px">No relics yet</span>' : ''}</div>
      <div class="muted" style="font-size:11px;margin-top:8px">VP ${rp.vp} · ${structuresOf(C, p).length} structures</div>
    </div>`;
  }).join('');
}

export function lawsHTML(S) {
  const laws = S.run.laws;
  return `<div class="laws panel"><div class="sect-title"><span>Laws of the world</span><span class="tag corr">☣ ${S.run.corruption}</span></div>
    ${laws.length ? laws.map((id) => lawRow(id)).join('') : '<div class="muted" style="font-size:12px">No laws yet. The world is still simple… for now.</div>'}</div>`;
}
const lawRow = (id) => {
  const L = LAWS[id];
  return `<div class="law ${L.forbidden ? 'forb' : ''}" id="law-${id}"><div class="n"><span>${L.forbidden ? '⛧ ' : '§ '}${L.name}</span>${L.corruption ? `<span class="tag corr">+${L.corruption}</span>` : ''}</div><div class="d">${esc(L.desc)}</div></div>`;
};

export function logHTML(S) {
  return `<div class="log panel"><div class="sect-title"><span>Chronicle</span></div><div class="log-list" id="loglist">${logLines(S)}</div></div>`;
}
export function logLines(S) {
  return S.log.slice(-90).map((l) => `<div class="${esc(l.c)}">${esc(l.t)}</div>`).join('');
}

export function actionbarHTML(app) {
  const S = app.room.state; const C = S.combat;
  const mine = C.active === app.slot && C.winner === null;
  if (!mine) return `<span class="hint">${C.winner !== null ? 'Combat over…' : `Waiting for ${PN(S, C.active)}… watch the board.`}</span>`;
  const abs = app.ui.abilities || [];
  const btns = abs.map((a) => `<button class="ab ${app.ui.targeting === a.id ? 'on' : ''}" data-act="ability" data-v="${a.id}" ${a.available ? '' : 'disabled'} title="${esc(a.desc || '')} ${a.reason ? `(${a.reason})` : ''}">
      <span class="t">${esc(a.name)}</span><span class="c">${a.cost ? `${a.cost}⚡` : 'free'}${a.once ? ` · 1/${a.once}` : ''}</span><span class="s">${esc(a.reason || a.srcName)}</span></button>`).join('');
  const noMoves = C.actions === 0 && C.ps[app.slot].freeBuilds === 0;
  return `${btns}<span class="spacer"></span>
    <span class="hint">${app.ui.targeting ? 'Pick a highlighted hex · Esc to cancel' : 'Click a glowing hex · hover to preview the chain'}</span>
    <button class="btn ${noMoves ? 'gold pulse' : ''}" data-act="endTurn">End turn ⏎</button>`;
}

// ───────────────────────── REWARD ─────────────────────────
function card({ act, v, icon, name, desc, rarity = 'common', tags = '', picked = false, votes = '', disabled = false }) {
  return `<button class="card ${rarity} ${picked ? 'picked' : ''}" data-act="${act}" data-v="${esc(v)}" ${disabled ? 'disabled' : ''}>
    <span class="rar">${rarity}</span><div class="ic">${icon}</div><div class="nm">${esc(name)}</div><div class="ds">${esc(desc)}</div>
    ${tags ? `<div class="meta">${tags}</div>` : ''}${votes ? `<div class="votes">${votes}</div>` : ''}</button>`;
}
const lawCard = (S, id, act, votes, myVote, disabled) => {
  const L = LAWS[id];
  const rar = L.forbidden ? 'forbidden' : L.rarity;
  const tags = `${L.corruption ? `<span class="tag corr">☣ +${L.corruption} Corruption</span>` : '<span class="tag">No corruption</span>'}${L.forbidden ? '<span class="tag forb">FORBIDDEN</span>' : ''}`;
  return card({ act, v: id, icon: L.forbidden ? '⛧' : '§', name: L.name, desc: L.desc, rarity: rar, tags, picked: myVote === id, votes, disabled });
};
const voteChips = (S, votes, v) => [0, 1].filter((p) => votes[p] === v).map((p) => `<span class="vchip p${p}">${PN(S, p)}</span>`).join('');

export function rewardHTML(app) {
  const S = app.room.state; const pd = S.run.pending; const me = app.slot;
  const won = pd.winner === me;
  const last = S.run.history[S.run.history.length - 1];
  const headline = app.hotseat ? `${PN(S, pd.winner)} WINS` : won ? 'VICTORY' : 'DEFEAT';
  const relicBlock = `<div class="block"><h2>${won || app.hotseat ? '👑 Claim a Relic' : `${PN(S, pd.winner)} claims a Relic`}</h2>
    <div class="why">Relics let their owner cheat the laws of the world.${pd.elite ? ' ELITE bonus: you also get a random extra relic.' : ''}</div>
    <div class="cards">${pd.relicOffers.map((id) => { const r = RELICS[id]; return card({ act: 'pickRelic', v: id, icon: r.icon, name: r.name, desc: r.desc, rarity: r.rarity, picked: pd.relic === id, disabled: !!pd.relic || pd.winner !== me }); }).join('')}</div>
    ${pd.relic ? '' : pd.winner !== me ? `<div class="waiting">${PN(S, pd.winner)} is choosing…</div>` : ''}</div>`;
  const boonBlock = `<div class="block"><h2>${!won || app.hotseat ? '🔥 Revenge Boon' : `${PN(S, pd.loser)} takes revenge`}</h2>
    <div class="why">Tactical, one combat only. The comeback starts now.</div>
    <div class="cards">${pd.boonOffers.map((id) => { const b = BOONS[id]; return card({ act: 'pickBoon', v: id, icon: b.icon, name: b.name, desc: b.desc, rarity: 'rare', picked: pd.boon === id, disabled: !!pd.boon || pd.loser !== me }); }).join('')}</div>
    ${pd.boon ? '' : pd.loser !== me ? `<div class="waiting">${PN(S, pd.loser)} is choosing…</div>` : ''}</div>`;
  const lawBlock = `<div class="block"><h2>§ Vote the next LAW</h2>
    <div class="why">Laws apply to BOTH of you. Can you exploit it better than your rival? On a split vote, <b>${PN(S, pd.loser)}</b> (underdog) decides. Current corruption: <b style="color:var(--corrupt)">${S.run.corruption}</b>.</div>
    <div class="cards">${pd.lawOffers.map((id) => lawCard(S, id, 'voteLaw', voteChips(S, pd.votes, id), pd.votes[me], pd.votes[me] !== null)).join('')}</div>
    ${pd.votes.some((v) => v === null) ? `<div class="waiting">${pd.votes[me] === null ? 'Cast your vote.' : 'Waiting for the other vote…'}</div>` : ''}</div>`;
  return `<div class="screen">
    <div class="screen-head"><h1 class="${won || app.hotseat ? 'victory' : 'defeat'}">${headline}</h1>
      <div class="sub">${esc(last ? last.reason : '')} · Victory points ${S.run.players[0].vp} – ${S.run.players[1].vp}</div></div>
    ${relicBlock}${boonBlock}${lawBlock}</div>`;
}

// ───────────────────────── RUN MAP ─────────────────────────
export function runBarHTML(S, app) {
  const c = S.run.corruption;
  const max = 12;
  return `<div class="runbar">
    ${[0, 1].map((p) => { const rp = S.run.players[p]; const d = DOCTRINES[rp.doctrine];
      return `<div class="panel" style="border-left:3px solid var(--p${p})"><div class="sect-title"><span class="${pcls(p)}">${PN(S, p)}${p === app.slot && !app.hotseat ? ' (you)' : ''}</span><span>${d.icon} ${d.name}</span></div>
      <div class="vp">${rp.vp} <span class="muted" style="font-size:13px">VP</span></div>
      <div class="relics">${rp.relics.map((id) => `<div class="relic-ic" data-tip="relic:${id}">${RELICS[id].icon}</div>`).join('') || '<span class="muted" style="font-size:11px">No relics</span>'}
      ${rp.nextBoons.map((id) => `<div class="relic-ic boon" data-tip="boon:${id}">${BOONS[id].icon}</div>`).join('')}</div></div>`; }).join('')}
    <div class="panel"><div class="sect-title"><span>Corruption</span><span class="tag corr">☣ ${c}</span></div>
      <div class="cgauge"><div class="fill" style="width:${Math.min(100, (c / max) * 100)}%"></div>${CORRUPTION_TIERS.map((t) => `<div class="tick" style="left:${(t.at / max) * 100}%"></div>`).join('')}</div>
      <div class="tiers">${CORRUPTION_TIERS.map((t) => `<div class="${c >= t.at ? 'on' : 'off'}" title="${esc(t.desc)}">${c >= t.at ? '◆' : '◇'} ${t.at} · ${t.name} — ${esc(t.desc)}</div>`).join('')}</div></div>
  </div>`;
}

export function mapHTML(app) {
  const S = app.room.state; const run = S.run; const pd = run.pending; const me = app.slot;
  const cap = captainOf(S, run.stage);
  const stages = run.map.map((st, i) => {
    const nodes = st.options.map((n, j) => {
      const T = NODE_TYPES[n.type];
      let cls = i < run.stage ? (st.chosen === j ? 'chosen past' : 'past') : i === run.stage ? 'current' : 'future';
      if (n.type === 'boss') cls += ' boss';
      const votes = i === run.stage ? voteChips(S, pd.votes, j) : '';
      return `<button class="node ${cls}" ${i === run.stage ? `data-act="voteRoute" data-v="${j}"` : 'disabled'} title="${esc(T.desc)}">
        <span class="votes">${votes}</span><span class="ic">${T.icon}</span><span class="nm">${T.name}</span>${n.objective && n.type !== 'boss' ? `<span class="ob">${OBJECTIVES[n.objective].name}</span>` : ''}</button>`;
    }).join('');
    return `<div class="stage"><div class="lbl">${i === run.stage ? '▼ NOW' : `STAGE ${i + 1}`}</div>${nodes}</div>`;
  }).join('<div style="align-self:center;color:var(--line2)">›</div>');
  return `<div class="screen">
    <div class="screen-head"><h1 class="title gold-t">The Road</h1><div class="sub">Choose your next destination together. On a split, the route Captain decides: <b class="${pcls(cap)}">♛ ${PN(S, cap)}</b></div></div>
    ${runBarHTML(S, app)}
    <div class="panel" style="padding:14px"><div class="map">${stages}</div>
      <div class="waiting">${pd.votes[me] === null ? 'Click a glowing node to vote.' : 'Waiting for the other vote…'}</div></div>
    <div class="block">${lawsHTML(S)}</div>
  </div>`;
}

// ───────────────────────── NODES (law / anomaly / shrine / market / event) ─────────────────────────
export function nodeHTML(app) {
  const S = app.room.state; const pd = S.run.pending; const me = app.slot;
  const arr = pd.votes || pd.choices;
  const opts = nodeOptions(S, me);
  const isVote = !!pd.votes;
  let title = ''; let sub = '';
  switch (pd.kind) {
    case 'law': title = '§ Council of Laws'; sub = `Vote a new law. On a split, Captain ${PN(S, captainOf(S, S.run.stage))} decides.`; break;
    case 'anomaly': title = '⌬ Anomaly'; sub = 'Reality tears open. A Forbidden Law wants in. Accept it (both gain a relic) or seal the rift.'; break;
    case 'shrine': title = '✧ Shrine'; sub = 'Each of you chooses a blessing — privately, but the world feels it.'; break;
    case 'market': title = '⚖ Black Market'; sub = 'Every relic bought adds +1 Corruption to the shared world.'; break;
    case 'event': { const E = EVENTS[pd.id]; title = `${E.icon} ${E.name}`; sub = E.text; break; }
    default: break;
  }
  const cards = opts.map((o) => {
    if (o.kind === 'law') return lawCard(S, o.value, 'choose', isVote ? voteChips(S, arr, o.value) : '', arr[me], arr[me] !== null);
    const rel = o.kind === 'relic' ? RELICS[o.value] : null;
    return card({ act: 'choose', v: o.value, icon: rel ? rel.icon : '✦', name: o.label, desc: o.desc, rarity: rel ? rel.rarity : (o.value === 'seal' ? 'common' : 'rare'),
      picked: arr[me] === o.value, disabled: arr[me] !== null || o.disabled, votes: isVote ? voteChips(S, arr, o.value) : '' });
  }).join('');
  const other = me === 0 ? 1 : 0;
  return `<div class="screen">
    <div class="screen-head"><h1 class="title gold-t">${esc(title)}</h1><div class="sub">${esc(sub)}</div></div>
    ${runBarHTML(S, app)}
    <div class="cards">${cards}</div>
    <div class="waiting">${arr[me] === null ? 'Make your choice.' : arr[other] === null ? `Waiting for ${PN(S, other)}…` : ''}</div>
  </div>`;
}

// ───────────────────────── FINAL ─────────────────────────
export function finalHTML(app) {
  const S = app.room.state; const run = S.run; const w = run.winner;
  const tot = (p, f) => run.history.reduce((a, h) => a + f(h, p), 0);
  let best = null;
  for (const h of run.history) if (h.stats.bestCombo && (!best || h.stats.bestCombo.chain > best.chain)) best = { ...h.stats.bestCombo, combat: h.index + 1 };
  const col = (p) => `<div class="panel" style="border-top:3px solid var(--p${p})">
    <h3 class="${pcls(p)}">${p === w ? '♛ ' : ''}${PN(S, p)}</h3>
    <div class="kv"><span>Victory points</span><b>${run.players[p].vp}</b></div>
    <div class="kv"><span>Doctrine(s)</span><b>${run.players[p].doctrineHistory.map((d) => DOCTRINES[d].name).join(' → ')}</b></div>
    <div class="kv"><span>Territory captured</span><b>${tot(p, (h) => h.stats.captures[p] + h.stats.annexes[p])}</b></div>
    <div class="kv"><span>Enemy structures isolated</span><b>${tot(p, (h) => h.stats.isolated[p === 0 ? 1 : 0])}</b></div>
    <div class="kv"><span>Power generated</span><b>${tot(p, (h) => h.stats.powerGen[p])}</b></div>
    <div class="kv"><span>Actions</span><b>${tot(p, (h) => h.stats.actions[p])}</b></div>
    <div class="relics" style="margin-top:10px">${run.players[p].relics.map((id) => `<div class="relic-ic" data-tip="relic:${id}">${RELICS[id].icon}</div>`).join('')}</div>
  </div>`;
  const me = app.slot;
  return `<div class="screen">
    <div class="final-hero"><div class="crown">♛</div>
      <h1 class="title" style="font-size:clamp(34px,7vw,64px);margin:6px 0" ><span class="${pcls(w)}">${PN(S, w)}</span> <span class="gold-t">rules the loop</span></h1>
      <div class="sub">${run.players[0].vp} – ${run.players[1].vp} · ${run.history.length} combats · final corruption ☣ ${run.corruption}</div></div>
    ${best ? `<div class="combo-box"><div class="muted" style="letter-spacing:.3em;font-size:11px">MOST BROKEN COMBO</div><div class="x">CHAIN x${best.chain}</div>
      <div>${PN(S, best.by)} · combat ${best.combat}, round ${best.round}</div><div class="muted">${esc(best.parts.join(' → '))}</div></div>` : ''}
    <div class="recap" style="margin-top:16px">${col(0)}${col(1)}</div>
    <div class="block"><h2>Laws that rewrote this world</h2><div>${run.lawHistory.map((l) => `<span class="tag ${LAWS[l.id].forbidden ? 'forb' : ''}" style="margin:3px">${LAWS[l.id].name}</span>`).join('') || '<span class="muted">None</span>'}</div></div>
    <div class="block"><h2>Combats</h2>${run.history.map((h) => `<div class="kv"><span>#${h.index + 1} ${NODE_TYPES[h.node].name} · ${OBJECTIVES[h.objective].name} · ${TERRAINS[h.terrain].name}</span><b class="${pcls(h.winner)}">${PN(S, h.winner)} — ${esc(h.reason)} (max chain x${h.stats.maxChain})</b></div>`).join('')}</div>
    <div style="text-align:center;margin-top:20px;display:flex;gap:10px;justify-content:center">
      <button class="btn gold big ${S.rematch[me] ? '' : 'pulse'}" data-act="rematch" ${S.rematch[me] && !app.hotseat ? 'disabled' : ''}>${S.rematch[me] ? 'Waiting for rival…' : '⟲ REMATCH'}</button>
      <button class="btn big ghost" data-act="leave">Home</button></div>
  </div>`;
}

export function tipFor(id) {
  const [kind, key] = id.split(':');
  if (kind === 'relic') { const r = RELICS[key]; return `<b>${r.icon} ${r.name}</b> <span class="muted">(${r.rarity})</span><br/>${esc(r.desc)}`; }
  if (kind === 'boon') { const b = BOONS[key]; return `<b>${b.icon} ${b.name}</b> <span class="muted">(boon, this combat)</span><br/>${esc(b.desc)}`; }
  if (kind === 'doctrine') { const d = DOCTRINES[key]; return `<b>${d.icon} ${d.name}</b><br/>${esc(d.passive)}<br/><span class="muted">${d.ability.name}: ${esc(d.ability.desc)}</span>`; }
  return '';
}

export function timerText(C, now) {
  const left = Math.max(0, TURN_TIME_LIMIT_MS - (now - C.turnStartedAt));
  return { left, text: `${Math.ceil(left / 1000)}s` };
}
