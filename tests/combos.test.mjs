import test from 'node:test';
import assert from 'node:assert/strict';
import { LAWS } from '../src/engine/index.js';
import { emit } from '../src/engine/ops.js';
import { battle, put, refresh, turn, act, owner } from './helpers.mjs';

const N = -1;

/**
 * THE ULTIMATE TEST (spec §42): Xavier (P0) cuts a branch, Annexation neutralizes 4 villages,
 * Blood Engine turns them into Power, Manufactory turns Power into a free build, that build
 * (Pincer) cuts a second branch → a new chain reaction.
 */
test("COMBO: Xavier's chain — Annexation + Blood Engine + Manufactory + Pincer", () => {
  const S = battle({ laws: ['annexation', 'manufactory', 'pincer'], relics: [['blood_engine'], []], doctrines: ['engineering', 'commerce'] });
  // Xavier
  ['0,2', '0,1', '1,0'].forEach((k) => put(S, k, 0));
  // Sam: spine 0,-2 → 0,-1 → 0,0 ; branch A behind 0,0 ; branch B behind 0,-1
  ['0,-2', '0,-1', '0,0'].forEach((k) => put(S, k, 1));
  ['-1,1', '-2,2', '-2,3', '-1,2'].forEach((k) => put(S, k, 1)); // branch A (4 villages)
  ['1,-1', '2,-1', '2,-2'].forEach((k) => put(S, k, 1));          // branch B
  refresh(S);
  turn(S, 0, 1);

  // 1) cut branch A
  assert.ok(act(S, 0, 'attack', { hex: '0,0' }).ok);
  for (const k of ['-1,1', '-2,2', '-2,3', '-1,2']) assert.equal(owner(S, k), N, `${k} neutral`);
  assert.equal(S.combat.ps[0].power, 4, 'Blood Engine: 4 neutralizations → 4 Power');
  assert.ok(S.fx.chain >= 5, `first chain x${S.fx.chain}`);
  assert.equal(S.combat.active, 0, 'still Xavier: Manufactory is available');

  // 2) Power → free build
  assert.ok(act(S, 0, 'ability', { id: 'manufacture' }).ok);
  assert.equal(S.combat.ps[0].freeBuilds, 1);

  // 3) the free build behind Sam's lines: grabs neutral -1,1 AND pincers 0,-1 → cuts branch B
  assert.ok(act(S, 0, 'build', { hex: '-1,0' }).ok);
  assert.equal(owner(S, '-1,1'), 0, 'neutral annexed');
  assert.equal(owner(S, '0,-1'), 0, 'Pincer captured the spine');
  for (const k of ['1,-1', '2,-1', '2,-2']) assert.equal(owner(S, k), N, `${k} neutralized (branch B)`);
  assert.ok(S.fx.chain >= 5, `second chain x${S.fx.chain}`);
  assert.ok(S.fx.beats.some((b) => b.label === 'NETWORK SEVERED'));
  assert.ok(S.log.some((l) => /LAW: Annexation triggered/.test(l.t)));
  assert.ok(S.log.some((l) => /RELIC: Blood Engine/.test(l.t)));
  // Sam still has counterplay: his capital stands and neutrals are grabbable by building next to them
  assert.equal(owner(S, '0,-3'), 1);
});

test('COMBO: Cascade + Overrun + Crown of Conquest — domino turn', () => {
  const S = battle({ laws: ['cascade', 'overrun'], relics: [['crown_of_conquest'], []] });
  ['0,2', '0,1', '1,2', '2,1', '-1,3', '-1,2'].forEach((k) => put(S, k, 0));
  put(S, '1,1', 1); put(S, '2,0', 1); put(S, '-1,1', 1); refresh(S);
  turn(S, 0, 1);
  assert.ok(act(S, 0, 'attack', { hex: '1,1' }).ok);
  assert.equal(owner(S, '2,0'), 0);
  assert.ok(S.combat.active === 0, 'overrun / crown granted actions');
});

test('COMBO: Annexation + Contagion + Blitzkrieg chain stays deterministic', () => {
  const mk = () => {
    const S = battle({ laws: ['annexation', 'blitzkrieg', 'contagion'] });
    ['0,2', '0,1'].forEach((k) => put(S, k, 0));
    ['1,1', '1,0', '2,-1'].forEach((k) => put(S, k, N));
    refresh(S); turn(S, 0, 1);
    act(S, 0, 'build', { hex: '1,2' });
    return S;
  };
  const a = mk(); const b = mk();
  assert.deepEqual(a.combat.cells, b.combat.cells);
  assert.ok(a.combat.ps[0].freeBuilds >= 1);
});

test('GUARD: an infinite trigger loop is halted at MAX_CHAIN_DEPTH and logged', () => {
  LAWS.__loop = { id: '__loop', name: 'Ouroboros', corruption: 0, desc: 'test', on: { onUpgrade(ctx, ev) { emit(ctx, 'onUpgrade', ev); return true; } } };
  try {
    const S = battle({ laws: ['__loop'] });
    put(S, '0,2', 0); refresh(S); turn(S, 0, 2);
    const r = act(S, 0, 'upgrade', { hex: '0,2', to: 'tower' });
    assert.ok(r.ok);
    assert.ok(S.log.some((l) => /CHAIN HALTED/.test(l.t)));
    assert.equal(S.fx.aborted, true);
  } finally { delete LAWS.__loop; }
});
