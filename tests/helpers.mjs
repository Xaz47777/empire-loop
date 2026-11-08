import { createRoomState, applyCommand, createCombat, applyBattleAction } from '../src/engine/index.js';
import { makeCtx } from '../src/engine/ops.js';
import { refreshNetworks, resolveEffectQueue } from '../src/engine/effects.js';

export const NOW = 1e9;

/** A room already in battle, with chosen laws/relics/doctrines and an EMPTY board except the two capitals. */
export function battle({ laws = [], relics = [[], []], doctrines = ['conquest', 'commerce'], terrain = 'normal', objective = 'domination', keepStart = false } = {}) {
  let S = createRoomState({ roomId: 'r', code: 'TEST1', hostId: 'A', name: 'Xavier', now: 0, seed: 'test-seed', options: { debug: true } });
  S = applyCommand(S, 'B', { type: 'join', name: 'Sam' }, 0).state;
  S.players[0].doctrine = doctrines[0];
  S.players[1].doctrine = doctrines[1];
  S = applyCommand(S, 'A', { type: 'lobby', op: 'ready', value: true }, 0).state;
  S = applyCommand(S, 'B', { type: 'lobby', op: 'ready', value: true }, 0).state;
  S.run.laws = laws.slice();
  relics.forEach((rs, p) => { S.run.players[p].relics = rs.slice(); });
  createCombat(S, { index: 0, node: 'battle', objective, terrain, first: 0, now: 0 });
  const C = S.combat;
  if (!keepStart) for (const k of C.order) if (C.cells[k].s && C.cells[k].s.k !== 'capital') C.cells[k].s = null;
  C.ps.forEach((ps) => { ps.power = 0; });
  C.startsAt = 0; C.turnStartedAt = 0;
  return S;
}

export function put(S, k, o, kind = 'village', extra = {}) {
  S.combat.cells[k].s = { o, k: kind, iso: false, exp: false, isoT: 0, ...extra };
}
export function refresh(S) {
  const ctx = makeCtx(S, NOW);
  refreshNetworks(ctx);
  resolveEffectQueue(ctx);
  return ctx;
}
export function turn(S, p, actions = 1) {
  S.combat.active = p;
  S.combat.actions = actions;
  S.combat.ps[p].flags = {};
  S.combat.ps[p].takenThisTurn = 0;
}
export function act(S, p, type, payload = {}) {
  return applyBattleAction(S, p, { type, payload, actionId: Math.random().toString(36) }, NOW);
}
export const owner = (S, k) => (S.combat.cells[k].s ? S.combat.cells[k].s.o : null);
export const kind = (S, k) => (S.combat.cells[k].s ? S.combat.cells[k].s.k : null);
export const iso = (S, k) => !!(S.combat.cells[k].s && S.combat.cells[k].s.iso);

/**
 * Standard skirmish used by many tests:
 *   P0 (Azure): capital 0,3 → 0,2 → 0,1 → 0,0  (a single spine; 0,0 is a central Site)
 *   P1 (Ember): capital 0,-3 → 0,-2 → 0,-1 → -1,0 → -1,1  and  0,-1 → 1,-1 → 1,0
 *   P1 pressures 0,1 with (1,0) and (-1,1) = 2.
 */
export function skirmish(opts = {}) {
  const S = battle(opts);
  ['0,2', '0,1', '0,0'].forEach((k) => put(S, k, 0));
  ['0,-2', '0,-1', '-1,0', '-1,1', '1,-1', '1,0'].forEach((k) => put(S, k, 1));
  refresh(S);
  return S;
}
