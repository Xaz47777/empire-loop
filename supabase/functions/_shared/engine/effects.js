// effectRegistry + triggerEngine + resolveEffectQueue().
// Events are processed FIFO in a deterministic order. Handlers come from:
//   Laws (adoption order) → Terrain → Corruption → active player's Doctrine/Relics/Boons → other player's.
import { MAX_CHAIN_DEPTH, MAX_EVENTS_PER_ACTION } from './constants.js';
import { LAWS } from './data/laws.js';
import { RELICS } from './data/relics.js';
import { DOCTRINES, TERRAINS } from './data/world.js';
import { CORRUPTION_SYSTEM } from './data/corruption.js';
import { enemy, hasLaw, hasRelic, exposeDelay } from './rules.js';
import { computeConnectedNetwork, structuresOf } from './core.js';
import { openBeat, closeBeat, touch, log, emit, gainPower, grantActions, pname } from './ops.js';

export const EVENT_NAMES = [
  'onTurnStart', 'onTurnEnd', 'onBuild', 'onUpgrade', 'onNetworkCut', 'onIsolation', 'onReconnect',
  'onNetworkRestored', 'onAnnex', 'onDestroy', 'onCapture', 'onNeutralize', 'onMineProduce',
  'onRoundEnd', 'onCombatStart', 'onCombatEnd',
];

export function collectHandlers(S, name) {
  const out = [];
  const C = S.combat;
  for (const id of S.run.laws) {
    const d = LAWS[id];
    if (d && d.on && d.on[name]) out.push({ src: 'law', def: d, owner: null });
  }
  if (C) {
    const t = TERRAINS[C.terrain];
    if (t && t.on && t.on[name]) out.push({ src: 'terrain', def: t, owner: null });
  }
  if (CORRUPTION_SYSTEM.on[name]) out.push({ src: 'corruption', def: CORRUPTION_SYSTEM, owner: null });
  const order = C ? [C.active, enemy(C.active)] : [0, 1];
  for (const p of order) {
    const doc = DOCTRINES[S.run.players[p].doctrine];
    if (doc && doc.on && doc.on[name]) out.push({ src: 'doctrine', def: doc, owner: p });
    for (const rid of S.run.players[p].relics) {
      const r = RELICS[rid];
      if (r && r.on && r.on[name]) out.push({ src: 'relic', def: r, owner: p });
    }
  }
  return out;
}

/** Recompute both networks; emit isolation/reconnection events for any change. */
export function refreshNetworks(ctx) {
  const { S, C } = ctx;
  for (const p of [0, 1]) {
    const net = computeConnectedNetwork(S, p, C);
    const iso = [];
    const back = [];
    for (const k of structuresOf(C, p)) {
      const s = C.cells[k].s;
      const act = net.active.has(k);
      if (!act && !s.iso) {
        s.iso = true; s.isoT = 0; s.isoAt = C.turn; s.exp = exposeDelay(S, p) === 0;
        iso.push(k);
      } else if (act && s.iso) {
        s.iso = false; s.exp = false; s.isoT = 0;
        back.push(k);
      }
    }
    if (iso.length) {
      openBeat(ctx, 'severed', 'NETWORK SEVERED', 'severed', p);
      iso.forEach((k) => touch(ctx, k));
      C.stats.isolated[p] += iso.length;
      ctx.chain++;
      ctx.comboParts.push(`cut ${iso.length}`);
      log(ctx, `Network cut: ${iso.length} ${pname(S, p)} structure${iso.length > 1 ? 's' : ''} isolated`, 'danger');
      closeBeat(ctx);
      emit(ctx, 'onNetworkCut', { owner: p, keys: iso, by: C.active });
      for (const k of iso) emit(ctx, 'onIsolation', { k, owner: p });
    }
    if (back.length) {
      openBeat(ctx, 'restored', 'RECONNECTED', 'restored', p);
      back.forEach((k) => touch(ctx, k));
      log(ctx, `${pname(S, p)} reconnected ${back.length} structure${back.length > 1 ? 's' : ''}`, `p${p}`);
      closeBeat(ctx);
      for (const k of back) emit(ctx, 'onReconnect', { k, owner: p });
      emit(ctx, 'onNetworkRestored', { owner: p, keys: back });
    }
  }
}

/** Drain the effect queue. Guards: MAX_CHAIN_DEPTH and MAX_EVENTS_PER_ACTION. */
export function resolveEffectQueue(ctx) {
  const { S, C } = ctx;
  closeBeat(ctx);
  refreshNetworks(ctx);
  while (ctx.queue.length) {
    if (C.winner !== null && C.winner !== undefined) { ctx.queue.length = 0; break; }
    const ev = ctx.queue.shift();
    if (ev.depth > MAX_CHAIN_DEPTH) {
      log(ctx, `CHAIN HALTED: depth limit ${MAX_CHAIN_DEPTH} reached (${ev.name}). Reality refuses to go deeper.`, 'danger');
      ctx.aborted = true; ctx.queue.length = 0; break;
    }
    if (++ctx.processed > MAX_EVENTS_PER_ACTION) {
      log(ctx, `CHAIN HALTED: ${MAX_EVENTS_PER_ACTION} events in one action.`, 'danger');
      ctx.aborted = true; ctx.queue.length = 0; break;
    }
    for (const h of collectHandlers(S, ev.name)) {
      ctx.depth = ev.depth + 1;
      openBeat(ctx, `${h.src}:${h.def.id}`, h.def.name, h.src, h.owner);
      const fired = h.def.on[ev.name](ctx, ev.data, h.owner);
      if (fired) {
        ctx.chain++;
        ctx.comboParts.push(h.def.name);
        if (ctx.cur) ctx.cur.kind = 'banner';
        if (h.src === 'law') afterLawTrigger(ctx, h.def);
        else if (h.src === 'relic') log(ctx, `RELIC: ${h.def.name} (${pname(S, h.owner)})`, 'relic');
      }
      closeBeat(ctx);
    }
    ctx.depth = ev.depth + 1;
    refreshNetworks(ctx);
  }
  ctx.depth = 0;
  closeBeat(ctx);
}

function afterLawTrigger(ctx, def) {
  const { S, C } = ctx;
  ctx.lawTriggers++;
  C.stats.lawTriggers++;
  log(ctx, `LAW: ${def.name} triggered`, 'law');
  if (hasLaw(S, 'feedback_loop') && def.id !== 'feedback_loop') gainPower(ctx, C.active, 1, 'Feedback Loop');
  if (hasRelic(S, C.active, 'resonator') && ctx.lawTriggers % 3 === 0) grantActions(ctx, C.active, 1, 'Resonator');
}
