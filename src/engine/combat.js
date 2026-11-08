// COMBAT — board creation, action validation/application, turn flow, victory.
import { hexesInRadius, dist } from './hex.js';
import { BOARD_RADIUS, P_START, DEFAULT_SITES, NEUTRAL, COUNTDOWN_MS, TURN_TIME_LIMIT_MS } from './constants.js';
import { hasLaw, hasRelic, hasDoctrine, hasBoon, enemy, baseActions, roundLimit, exposeDelay, corruption } from './rules.js';
import { neighbors, structuresOf, pressure, isProtected, capitalOf, isBesieged, activeOfKind, sitesHeld, isLand } from './core.js';
import { makeCtx, openBeat, closeBeat, log, emit, gainPower, place, upgrade, capture, pname, L, kname } from './ops.js';
import { resolveEffectQueue, refreshNetworks } from './effects.js';
import { LAWS } from './data/laws.js';
import { RELICS } from './data/relics.js';
import { DOCTRINES, BOONS, TERRAINS } from './data/world.js';
import { canBeAttacked, attackRequirement } from './data/shared.js';

export const OBJECTIVES = {
  domination: { name: 'Domination', icon: '⛬', desc: 'Score 1 Prestige per Site held at each round end. Reach the target — or hold ALL Sites for 3 straight rounds.' },
  siege: { name: 'Siege', icon: '♚', desc: 'No Prestige. Leave the enemy Capital with no friendly neighbor at the end of its owner\'s turn.' },
  ascendancy: { name: 'Ascendancy', icon: '✶', desc: 'Each round end: +1 Prestige per Site held AND per active Mine. Economy is victory.' },
  total_war: { name: 'Total War', icon: '☠', desc: 'Annihilation only: leave the enemy with nothing but a Capital, or besiege it.' },
};

export function effectiveObjective(S, C) {
  return hasLaw(S, 'total_war') ? 'total_war' : C.objective;
}
export function prestigeTarget(S, C) {
  const obj = effectiveObjective(S, C);
  if (obj === 'siege' || obj === 'total_war') return null;
  let t = obj === 'ascendancy' ? 12 : C.sites.length * 2 + 1;
  if (C.node === 'boss') t += 2;
  if (corruption(S) >= 10) t -= 2;
  return t;
}

// ───────────────────────── creation ─────────────────────────
export function createCombat(S, { index, node = 'battle', objective = 'domination', terrain = 'normal', first = 0, now = 0 }) {
  const order = hexesInRadius(BOARD_RADIUS);
  const cells = {};
  for (const k of order) cells[k] = { t: 'land', s: null };
  const C = {
    index, node, objective, terrain,
    sites: DEFAULT_SITES.slice(),
    round: 1, turn: 1, turnInRound: 0, first, active: first, actions: 0,
    startsAt: now + COUNTDOWN_MS, turnStartedAt: now + COUNTDOWN_MS, startedAt: now, endedAt: null,
    cells, order,
    ps: [0, 1].map(() => ({
      power: 0, prestige: 0, freeBuilds: 0, bankedActions: 0, flags: {}, combatFlags: {},
      takenThisTurn: 0, boons: [], hadFirstTurn: false, turnsTaken: 0,
    })),
    domStreak: [0, 0],
    winner: null, endReason: '',
    stats: {
      actions: [0, 0], captures: [0, 0], annexes: [0, 0], isolated: [0, 0], neutralized: [0, 0], destroyed: [0, 0],
      powerGen: [0, 0], builds: [0, 0], maxChain: 0, bestCombo: null, lawTriggers: 0,
    },
  };
  S.combat = C;
  const t = TERRAINS[terrain];
  if (t && t.build) t.build(C);
  C.sites = C.sites.filter((k) => isLand(cells[k]));
  for (const k of C.sites) cells[k].site = 1;

  for (const p of [0, 1]) {
    const rp = S.run.players[p];
    const ps = C.ps[p];
    ps.boons = rp.nextBoons.slice();
    rp.nextBoons = [];
    const st = P_START[p];
    cells[st.capital].t = 'land';
    cells[st.capital].s = { o: p, k: 'capital', iso: false, exp: false, isoT: 0 };
    let villages = st.villages.slice();
    const sabotaged = C.ps[enemy(p)] && S.run.players[enemy(p)].nextBoons.includes('sabotage');
    if (sabotaged || hasBoon(S, enemy(p), 'sabotage')) villages = villages.slice(0, 1);
    if (rp.mods.fewerVillages) { villages = villages.slice(0, Math.max(0, villages.length - rp.mods.fewerVillages)); rp.mods.fewerVillages = 0; }
    for (const v of villages) {
      cells[v].t = 'land';
      cells[v].s = { o: p, k: ps.boons.includes('bulwark') ? 'tower' : 'village', iso: false, exp: false, isoT: 0 };
    }
    if (ps.boons.includes('forward_base') && isLand(cells[st.forward]) && !cells[st.forward].s) {
      cells[st.forward].s = { o: p, k: 'village', iso: false, exp: false, isoT: 0 };
    }
    ps.power = (hasDoctrine(S, p, 'commerce') ? 2 : 0) + (ps.boons.includes('war_chest') ? 4 : 0) + (p !== first ? 1 : 0) + (rp.mods.bonusPower || 0);
    rp.mods.bonusPower = 0;
  }
  if (corruption(S) >= 4) {
    for (const k of ['-1,1', '1,-1']) if (isLand(cells[k]) && !cells[k].s && !cells[k].site) cells[k].s = { o: NEUTRAL, k: 'village', iso: false, exp: false, isoT: 0 };
  }
  const ctx = makeCtx(S, now);
  log(ctx, `═══ COMBAT ${index + 1}: ${OBJECTIVES[effectiveObjective(S, C)].name.toUpperCase()} on ${TERRAINS[terrain].name.toUpperCase()} ═══`, 'title');
  refreshNetworks(ctx);
  emit(ctx, 'onCombatStart', {});
  resolveEffectQueue(ctx);
  startTurn(ctx, first);
  S.fx = { seq: (S.fx ? S.fx.seq : 0) + 1, by: -1, type: 'combatStart', beats: [], chain: 0 };
  return C;
}

// ───────────────────────── legality ─────────────────────────
function activeStructAdj(C, p, k, radius = 1) {
  if (radius === 1) return neighbors(C, k).some((n) => { const s = C.cells[n].s; return s && s.o === p && !s.iso; });
  for (const o of C.order) {
    const s = C.cells[o].s;
    if (s && s.o === p && !s.iso && dist(o, k) <= radius) return true;
  }
  return false;
}

export function canBuildAt(S, C, p, k, jump = false) {
  const cell = C.cells[k];
  if (!isLand(cell) || cell.s) return false;
  if (cell.scorch && cell.scorch >= C.round) return false;
  return activeStructAdj(C, p, k, jump ? 2 : 1);
}

/** Which resource pays for a Village build at k? 'rubble'|'hearth'|'free'|'action'|null */
export function buildPayment(S, C, p, k) {
  if (C.cells[k].rubble && hasLaw(S, 'salvage')) return 'rubble';
  const cap = capitalOf(C, p);
  if (hasRelic(S, p, 'hearthstone') && !C.ps[p].flags.hearth && cap && neighbors(C, cap).includes(k)) return 'hearth';
  if (C.ps[p].freeBuilds > 0) return 'free';
  if (C.actions > 0) return 'action';
  return null;
}
export function upgradePayment(S, C, p) {
  if (hasLaw(S, 'masons_guild') && !C.ps[p].flags.mason) return 'mason';
  return C.actions > 0 ? 'action' : null;
}

export function upgradeOptions(S, C, p, k) {
  const s = C.cells[k] && C.cells[k].s;
  if (!s || s.o !== p || s.iso) return [];
  if (s.k === 'village') return ['tower', 'mine'];
  if (s.k === 'mine' && !s.fort && hasRelic(S, p, 'impossible_architect')) return ['tower'];
  return [];
}

export function attackInfo(S, C, p, k) {
  const s = C.cells[k] && C.cells[k].s;
  if (!s || s.o !== enemy(p)) return null;
  if (!canBeAttacked(S, C, k)) return { ok: false, reason: 'Immune' };
  const req = attackRequirement(S, C, p, k);
  const pr = pressure(S, C, p, k);
  const prot = isProtected(S, C, k);
  const engines = hasRelic(S, p, 'siege_engines') && !C.ps[p].flags.engines;
  if (prot && !engines) return { ok: false, req, pr, reason: 'Protected by a Tower' };
  if (pr < req) return { ok: false, req, pr, reason: `Pressure ${pr}/${req}` };
  return { ok: true, req, pr, usesEngines: prot };
}

// ───────────────────────── abilities ─────────────────────────
export function abilitySources(S, p) {
  const out = [];
  const C = S.combat;
  const doc = DOCTRINES[S.run.players[p].doctrine];
  if (doc && doc.ability) out.push({ src: 'doctrine', srcName: doc.name, ...doc.ability });
  for (const id of S.run.laws) if (LAWS[id] && LAWS[id].ability) out.push({ src: 'law', srcName: LAWS[id].name, ...LAWS[id].ability });
  for (const id of S.run.players[p].relics) if (RELICS[id] && RELICS[id].ability) out.push({ src: 'relic', srcName: RELICS[id].name, ...RELICS[id].ability });
  if (C) for (const id of C.ps[p].boons) if (BOONS[id] && BOONS[id].ability) out.push({ src: 'boon', srcName: BOONS[id].name, ...BOONS[id].ability });
  return out;
}

function abilityTargets(S, C, p, ab) {
  const res = [];
  for (const k of C.order) {
    const s = C.cells[k].s;
    let ok = false;
    switch (ab.target) {
      case 'own-village': ok = !!s && s.o === p && s.k === 'village' && !s.iso; break;
      case 'own-village-any': ok = !!s && s.o === p && s.k === 'village'; break;
      case 'enemy-village-pressure': ok = !!s && s.o === enemy(p) && s.k === 'village' && canBeAttacked(S, C, k) && pressure(S, C, p, k) >= 2; break;
      case 'enemy-village-adjacent': ok = !!s && s.o === enemy(p) && s.k === 'village' && activeStructAdj(C, p, k); break;
      case 'jump': ok = canBuildAt(S, C, p, k, true) && !!buildPayment(S, C, p, k); break;
      default: ok = false;
    }
    if (ok && ab.filter && !ab.filter(S, C, p, k)) ok = false;
    if (ok) res.push(k);
  }
  return res;
}

export function listAbilities(S, p) {
  const C = S.combat;
  return abilitySources(S, p).map((ab) => {
    const flagKey = `ab:${ab.id}`;
    let reason = '';
    if (ab.once === 'turn' && C.ps[p].flags[flagKey]) reason = 'Used this turn';
    else if (ab.once === 'combat' && C.ps[p].combatFlags[flagKey]) reason = 'Used this combat';
    else if (C.ps[p].power < ab.cost) reason = `Needs ${ab.cost}⚡`;
    const targets = ab.target === 'none' ? [] : abilityTargets(S, C, p, ab);
    if (!reason && ab.target !== 'none' && !targets.length) reason = 'No valid target';
    return { id: ab.id, name: ab.name, cost: ab.cost, once: ab.once, target: ab.target, src: ab.src, srcName: ab.srcName,
      desc: ab.desc || '', available: !reason, reason, targets };
  });
}

// ───────────────────────── legal move summary (UI + auto end turn) ─────────────────────────
export function legalMoves(S, p) {
  const C = S.combat;
  const out = { build: [], upgrade: [], attack: [], abilities: [] };
  if (!C || C.winner !== null || C.active !== p) return out;
  for (const k of C.order) {
    if (canBuildAt(S, C, p, k)) { const pay = buildPayment(S, C, p, k); if (pay) out.build.push({ k, pay }); }
    const ups = upgradeOptions(S, C, p, k);
    if (ups.length) { const pay = upgradePayment(S, C, p); if (pay) out.upgrade.push({ k, to: ups, pay }); }
    if (C.actions > 0) { const a = attackInfo(S, C, p, k); if (a && a.ok) out.attack.push({ k, ...a }); }
  }
  out.abilities = listAbilities(S, p).filter((a) => a.available);
  return out;
}
export function hasAnyMove(S, p) {
  const m = legalMoves(S, p);
  return m.build.length + m.upgrade.length + m.attack.length + m.abilities.length > 0;
}

// ───────────────────────── validation ─────────────────────────
const BATTLE_TYPES = ['build', 'upgrade', 'attack', 'ability', 'endTurn', 'forceEndTurn', 'concede'];
export const isBattleAction = (t) => BATTLE_TYPES.includes(t);

export function validateBattleAction(S, p, a, now) {
  const C = S.combat;
  if (!C) return 'No combat in progress';
  if (C.winner !== null) return 'Combat is over';
  if (now < C.startsAt) return 'Combat has not started yet';
  const pl = a.payload || {};
  if (a.type === 'concede') return null;
  if (a.type === 'forceEndTurn') {
    if (C.active === p) return 'It is your turn — just end it';
    if (now - C.turnStartedAt < TURN_TIME_LIMIT_MS) return 'Turn timer has not expired';
    return null;
  }
  if (C.active !== p) return 'Not your turn';
  const k = pl.hex;
  switch (a.type) {
    case 'endTurn': return null;
    case 'build':
      if (!C.cells[k]) return 'Invalid hex';
      if (!canBuildAt(S, C, p, k)) return 'You can only build on empty land next to your ACTIVE network';
      if (!buildPayment(S, C, p, k)) return 'No actions left';
      return null;
    case 'upgrade': {
      if (!C.cells[k]) return 'Invalid hex';
      if (!upgradeOptions(S, C, p, k).includes(pl.to)) return 'Cannot upgrade that';
      if (!upgradePayment(S, C, p)) return 'No actions left';
      return null;
    }
    case 'attack': {
      if (!C.cells[k]) return 'Invalid hex';
      if (C.actions < 1) return 'No actions left';
      const info = attackInfo(S, C, p, k);
      if (!info) return 'Nothing to attack there';
      if (!info.ok) return info.reason;
      return null;
    }
    case 'ability': {
      const ab = listAbilities(S, p).find((x) => x.id === pl.id);
      if (!ab) return 'Unknown ability';
      if (!ab.available) return ab.reason;
      if (ab.target !== 'none' && !ab.targets.includes(k)) return 'Invalid target';
      return null;
    }
    default: return 'Unknown action';
  }
}

// ───────────────────────── application ─────────────────────────
function payBuild(ctx, p, k) {
  const { S, C } = ctx;
  const pay = buildPayment(S, C, p, k);
  if (pay === 'free') C.ps[p].freeBuilds--;
  else if (pay === 'hearth') C.ps[p].flags.hearth = true;
  else if (pay === 'action') C.actions--;
  return pay;
}

export function applyBattleAction(S, p, a, now) {
  const err = validateBattleAction(S, p, a, now);
  if (err) return { ok: false, error: err };
  const C = S.combat;
  const ctx = makeCtx(S, now);
  const pl = a.payload || {};
  const k = pl.hex;
  if (!['endTurn', 'forceEndTurn', 'concede'].includes(a.type)) C.stats.actions[p]++;
  openBeat(ctx, 'action', a.type, 'action', p);
  switch (a.type) {
    case 'build': {
      const pay = payBuild(ctx, p, k);
      place(ctx, k, p, 'village', pay === 'action' ? 'build' : 'free');
      break;
    }
    case 'upgrade': {
      const pay = upgradePayment(S, C, p);
      if (pay === 'mason') C.ps[p].flags.mason = true; else C.actions--;
      upgrade(ctx, k, pl.to);
      break;
    }
    case 'attack': {
      const info = attackInfo(S, C, p, k);
      if (info.usesEngines) { C.ps[p].flags.engines = true; log(ctx, 'SIEGE ENGINES breach the Tower shield', 'relic'); }
      C.actions--;
      capture(ctx, k, p, 'attack');
      break;
    }
    case 'ability': {
      const ab = abilitySources(S, p).find((x) => x.id === pl.id);
      if (ab.cost) { C.ps[p].power -= ab.cost; }
      if (ab.once === 'turn') C.ps[p].flags[`ab:${ab.id}`] = true;
      if (ab.once === 'combat') C.ps[p].combatFlags[`ab:${ab.id}`] = true;
      log(ctx, `${pname(S, p)} uses ${ab.name}${ab.cost ? ` (−${ab.cost}⚡)` : ''}${k ? ` on ${L(k)}` : ''}`, 'ability');
      if (ab.usesAction) { const pay = payBuild(ctx, p, k); place(ctx, k, p, 'village', pay === 'action' ? 'build' : 'free'); }
      else ab.apply(ctx, p, k);
      break;
    }
    case 'concede':
      closeBeat(ctx);
      endCombat(ctx, enemy(p), `${pname(S, p)} conceded`);
      break;
    default: break;
  }
  closeBeat(ctx);
  if (a.type !== 'endTurn' && a.type !== 'forceEndTurn' && a.type !== 'concede') {
    resolveEffectQueue(ctx);
    checkWipeout(ctx);
  }
  if (C.winner === null && (a.type === 'endTurn' || a.type === 'forceEndTurn')) {
    if (a.type === 'forceEndTurn') log(ctx, `${pname(S, p)} forced the turn to end (timer)`, 'sys');
    endTurn(ctx);
  } else if (C.winner === null && !hasAnyMove(S, p) && a.type !== 'concede') {
    log(ctx, `${pname(S, p)} has no moves left — turn ends`, 'sys');
    endTurn(ctx);
  }
  finalizeFx(ctx, p, a);
  return { ok: true };
}

function finalizeFx(ctx, p, a) {
  const { S, C } = ctx;
  const chain = ctx.chain;
  if (chain > C.stats.maxChain) C.stats.maxChain = chain;
  if (chain >= 2 && (!C.stats.bestCombo || chain > C.stats.bestCombo.chain)) {
    C.stats.bestCombo = { chain, by: p, round: C.round, parts: [...new Set(ctx.comboParts)].slice(0, 8) };
  }
  if (chain >= 3) log(ctx, `CHAIN x${chain}!`, 'chain');
  S.fx = {
    seq: (S.fx ? S.fx.seq : 0) + 1, by: p, type: a.type, hex: (a.payload || {}).hex || null,
    beats: ctx.beats.slice(0, 60), chain, aborted: ctx.aborted, parts: [...new Set(ctx.comboParts)].slice(0, 8),
  };
}

// ───────────────────────── turn flow ─────────────────────────
function startTurn(ctx, p) {
  const { S, C } = ctx;
  C.active = p; ctx.active = p;
  const ps = C.ps[p];
  C.actions = baseActions(S) + ps.bankedActions;
  ps.bankedActions = 0;
  ps.flags = {};
  ps.takenThisTurn = 0;
  C.turnStartedAt = Math.max(ctx.now, C.startsAt);
  openBeat(ctx, 'turn', `${pname(S, p)}'s turn`, 'turn', p);
  log(ctx, `— Round ${C.round} · ${pname(S, p)}'s turn —`, `turn p${p}`);
  if (!ps.hadFirstTurn) {
    ps.hadFirstTurn = true;
    if (hasRelic(S, p, 'iron_crown')) { C.actions++; log(ctx, 'Iron Crown: +1 Action', 'relic'); }
    if (ps.boons.includes('ambush')) { C.actions += 2; log(ctx, 'AMBUSH: +2 Actions', 'bonus'); }
  }
  if (corruption(S) >= 6 && ps.turnsTaken < 2) {
    const vp = S.run.players.map((x) => x.vp);
    if (vp[enemy(p)] > vp[p]) { C.actions++; log(ctx, "Usurper's Curse: +1 Action to the underdog", 'law'); }
  }
  // production
  for (const k of C.order) {
    const s = C.cells[k].s;
    if (!s || s.o !== p || s.k !== 'mine') continue;
    if (s.iso && !hasDoctrine(S, p, 'nomad')) continue;
    gainPower(ctx, p, hasRelic(S, p, 'merchants_seal') ? 2 : 1);
    emit(ctx, 'onMineProduce', { k, p });
  }
  emit(ctx, 'onTurnStart', { p });
  closeBeat(ctx);
  resolveEffectQueue(ctx);
  ps.turnsTaken++;
}

function endTurn(ctx) {
  const { S, C } = ctx;
  const p = C.active;
  let exposed = 0;
  for (const k of structuresOf(C, p)) {
    const s = C.cells[k].s;
    if (!s.iso || s.exp) continue;
    if ((s.isoAt ?? -1) < C.turn) s.isoT++;
    if (s.isoT >= exposeDelay(S, p)) { s.exp = true; exposed++; }
  }
  if (exposed) log(ctx, `${exposed} ${pname(S, p)} structure${exposed > 1 ? 's are' : ' is'} now EXPOSED — build next to them to annex`, 'danger');
  emit(ctx, 'onTurnEnd', { p });
  resolveEffectQueue(ctx);
  C.ps[p].freeBuilds = 0;
  if (C.winner !== null) return;
  checkWipeout(ctx);
  if (C.winner !== null) return;
  // A Capital still besieged at the end of its owner's turn falls.
  if (isBesieged(C, p)) { endCombat(ctx, enemy(p), `${pname(S, p)}'s Capital was besieged`); return; }
  const obj = effectiveObjective(S, C);
  if (obj === 'total_war' && structuresOf(C, p).filter((k) => C.cells[k].s.k !== 'capital').length === 0) {
    endCombat(ctx, enemy(p), `${pname(S, p)} was annihilated`); return;
  }
  if (C.turnInRound === 1) {
    roundEnd(ctx);
    if (C.winner !== null) return;
    C.round++;
    C.turnInRound = 0;
  } else C.turnInRound = 1;
  C.turn++;
  startTurn(ctx, enemy(p));
}

function sitesCount(C, p) {
  return C.sites.filter((k) => { const s = C.cells[k].s; return s && s.o === p && !s.iso; }).length;
}

function roundEnd(ctx) {
  const { S, C } = ctx;
  openBeat(ctx, 'round', `Round ${C.round} ends`, 'round', null);
  emit(ctx, 'onRoundEnd', { round: C.round });
  resolveEffectQueue(ctx);
  if (C.winner !== null) return;
  const obj = effectiveObjective(S, C);
  if (obj === 'domination' || obj === 'ascendancy') {
    for (const p of [0, 1]) {
      const gain = sitesHeld(S, C, p) + (obj === 'ascendancy' ? activeOfKind(C, p, 'mine') : 0);
      if (gain) { C.ps[p].prestige += gain; log(ctx, `${pname(S, p)} +${gain} Prestige (${C.ps[p].prestige})`, `p${p}`); }
    }
    if (obj === 'domination' && C.sites.length) {
      for (const p of [0, 1]) {
        C.domStreak[p] = sitesCount(C, p) === C.sites.length ? C.domStreak[p] + 1 : 0;
        if (C.domStreak[p] > 0) log(ctx, `${pname(S, p)} holds ALL Sites (${C.domStreak[p]}/3)`, 'law');
      }
      const dom = [0, 1].find((p) => C.domStreak[p] >= 3);
      if (dom !== undefined) { endCombat(ctx, dom, `${pname(S, dom)} held every Site for 3 rounds`); return; }
    }
    const target = prestigeTarget(S, C);
    const reached = [0, 1].filter((p) => C.ps[p].prestige >= target);
    if (reached.length) {
      const w = reached.length === 2 ? decideTie(ctx) : reached[0];
      endCombat(ctx, w, `${pname(S, w)} reached ${target} Prestige`);
      return;
    }
  }
  for (const k of C.order) if (C.cells[k].scorch && C.cells[k].scorch <= C.round) delete C.cells[k].scorch;
  if (C.round >= roundLimit(S, obj)) {
    const w = decideTie(ctx);
    endCombat(ctx, w, `Time limit — ${pname(S, w)} leads`);
  }
}

function decideTie(ctx) {
  const { S, C } = ctx;
  const obj = effectiveObjective(S, C);
  const score = (p) => [
    obj === 'domination' || obj === 'ascendancy' ? C.ps[p].prestige : 0,
    structuresOf(C, p).filter((k) => !C.cells[k].s.iso).length,
    structuresOf(C, p).length,
  ];
  const a = score(0); const b = score(1);
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] > b[i] ? 0 : 1;
  return enemy(C.first); // full tie: the player who moved second wins
}

function checkWipeout(ctx) {
  const { S, C } = ctx;
  for (const p of [0, 1]) {
    if (!capitalOf(C, p) && structuresOf(C, p).length === 0) { endCombat(ctx, enemy(p), `${pname(S, p)} has nothing left`); return; }
  }
}

export function endCombat(ctx, winner, reason) {
  const { S, C } = ctx;
  if (C.winner !== null) return;
  emit(ctx, 'onCombatEnd', { winner });
  resolveEffectQueue(ctx);
  C.winner = winner;
  C.endReason = reason;
  C.endedAt = ctx.now;
  log(ctx, `★ ${pname(S, winner)} WINS COMBAT ${C.index + 1}: ${reason}`, 'win');
}

// ───────────────────────── preview (hover) ─────────────────────────
export function previewBattleAction(S, p, a) {
  const clone = JSON.parse(JSON.stringify(S));
  const C0 = S.combat;
  const res = applyBattleAction(clone, p, a, Math.max(C0.startsAt, C0.turnStartedAt) + 1);
  if (!res.ok) return { ok: false, error: res.error };
  const C1 = clone.combat;
  const out = { ok: true, gained: 0, lost: 0, neutral: 0, destroyed: 0, isolatedEnemy: 0, isolatedMine: 0, chain: clone.fx.chain,
    power: C1.ps[p].power - C0.ps[p].power, winner: C1.winner };
  const e = enemy(p);
  for (const k of C0.order) {
    const s0 = C0.cells[k].s; const s1 = C1.cells[k].s;
    if (s0 && !s1) out.destroyed++;
    if (s1 && s1.o === p && (!s0 || s0.o !== p) && s0) out.gained++;
    if (s0 && s0.o === p && (!s1 || s1.o !== p)) out.lost++;
    if (s1 && s1.o === NEUTRAL && s0 && s0.o !== NEUTRAL) out.neutral++;
    if (s1 && s1.o === e && s1.iso && !(s0 && s0.iso)) out.isolatedEnemy++;
    if (s1 && s1.o === p && s1.iso && !(s0 && s0.iso)) out.isolatedMine++;
  }
  return out;
}

export { kname };
