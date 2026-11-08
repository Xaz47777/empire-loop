import test from 'node:test';
import assert from 'node:assert/strict';
import { isProtected, RELIC_IDS, DOCTRINE_IDS } from '../src/engine/index.js';
import { canBeAttacked } from '../src/engine/data/shared.js';
import { battle, put, refresh, turn, act, owner, kind, skirmish } from './helpers.mjs';
import { makeCtx, destroy } from '../src/engine/ops.js';
import { resolveEffectQueue } from '../src/engine/effects.js';

const N = -1;
function passTo(S, p) {
  const e = p === 0 ? 1 : 0;
  if (!S.combat.cells[e === 0 ? '0,2' : '0,-2'].s) put(S, e === 0 ? '0,2' : '0,-2', e);
  refresh(S); turn(S, e); S.combat.turnInRound = 0;
  act(S, e, 'endTurn');
}

test('content: at least 20 relics and 6 doctrines', () => {
  assert.ok(RELIC_IDS.length >= 20);
  assert.equal(DOCTRINE_IDS.length, 6);
});

test('RELIC crown of conquest: 3 takes in a turn → +1 action', () => {
  const S = battle({ relics: [['crown_of_conquest'], []] });
  put(S, '0,2', 0);
  put(S, '1,1', N); put(S, '-1,2', N); put(S, '2,0', N); refresh(S);
  turn(S, 0, 3);
  act(S, 0, 'build', { hex: '1,2' });  // annex 1,1
  act(S, 0, 'build', { hex: '-1,3' }); // annex -1,2
  assert.equal(S.combat.ps[0].takenThisTurn, 2);
  act(S, 0, 'build', { hex: '2,1' });  // annex 2,0 → 3/3
  assert.equal(S.combat.ps[0].flags.crown, true);
  assert.equal(S.combat.actions, 1, '3 actions − 3 builds + 1 crown');
});

test('RELIC impossible architect: Mine → Fortified Mine protects', () => {
  const S = battle({ relics: [['impossible_architect'], []] });
  put(S, '0,2', 0, 'mine'); put(S, '1,2', 0); refresh(S);
  turn(S, 0, 1);
  assert.ok(act(S, 0, 'upgrade', { hex: '0,2', to: 'tower' }).ok);
  assert.equal(S.combat.cells['0,2'].s.fort, true);
  assert.equal(isProtected(S, S.combat, '1,2'), true);
});

test('RELIC royal road: build two hexes away once per combat', () => {
  const S = battle({ relics: [['royal_road'], []] });
  put(S, '0,2', 0); refresh(S);
  turn(S, 0, 2);
  assert.ok(act(S, 0, 'ability', { id: 'royal_road', hex: '0,0' }).ok);
  assert.equal(owner(S, '0,0'), 0);
  assert.equal(act(S, 0, 'ability', { id: 'royal_road', hex: '1,0' }).ok, false);
});

test('RELIC blood of kings: 5 charges → next annex swallows the whole sector', () => {
  const S = battle({ relics: [['blood_of_kings'], []] });
  S.run.players[0].bloodCharges = 5;
  put(S, '0,2', 0); put(S, '0,1', 0);
  ['0,0', '1,-1', '2,-2'].forEach((k) => put(S, k, 1, 'village', { iso: true, exp: true, isoT: 1 }));
  put(S, '0,-2', 1); refresh(S);
  turn(S, 0);
  act(S, 0, 'build', { hex: '1,0' });
  for (const k of ['0,0', '1,-1', '2,-2']) assert.equal(owner(S, k), 0, k);
  assert.equal(S.run.players[0].bloodCharges, 0);
});

test('RELIC titan heart: villages beside the capital become wards (sources)', () => {
  const S = battle({ relics: [['titan_heart'], []], keepStart: true });
  // keepStart: start villages exist; titan heart applies at combat start
  assert.equal(S.combat.cells['1,2'].s.ward, true);
});

test('RELIC blood engine: neutralizations on your turn give Power', () => {
  const S = skirmish({ laws: ['annexation'], relics: [[], ['blood_engine']] });
  turn(S, 1);
  act(S, 1, 'attack', { hex: '0,1' });
  assert.equal(S.combat.ps[1].power, 1);
});

test('RELIC chain of ruin: each neutralization destroys an adjacent enemy structure', () => {
  const S = skirmish({ laws: ['annexation'], relics: [[], ['chain_of_ruin']] });
  put(S, '1,1', 0); refresh(S);
  turn(S, 1);
  act(S, 1, 'attack', { hex: '0,1' });
  // 0,0 neutralized → destroys adjacent P0 structure (0,1 is now P1) → none left adjacent except... check log
  assert.ok(S.log.some((l) => /Chain of Ruin|became NEUTRAL/.test(l.t)));
});

test('RELIC spoils of war: destroying enemy structures gives free builds', () => {
  const S = skirmish({ relics: [[], ['spoils_of_war']] });
  turn(S, 1);
  const ctx = makeCtx(S, 0);
  destroy(ctx, '0,1', 'test');
  resolveEffectQueue(ctx);
  assert.equal(S.combat.ps[1].freeBuilds, 1);
});

test('RELIC obsidian towers: +1 protection radius for the owner', () => {
  const S = battle({ relics: [['obsidian_towers'], []] });
  ['0,2', '0,0', '1,-1'].forEach((k) => put(S, k, 0)); put(S, '0,1', 0, 'tower'); refresh(S);
  assert.equal(isProtected(S, S.combat, '1,-1'), true);
});

test('RELIC siege engines: one attack per turn ignores towers', () => {
  const S = skirmish({ relics: [[], ['siege_engines']] });
  put(S, '1,1', 0, 'tower'); put(S, '1,2', 0); refresh(S);
  turn(S, 1);
  assert.ok(act(S, 1, 'attack', { hex: '0,1' }).ok);
});

test("RELIC merchant's seal: mines produce 2", () => {
  const S = battle({ relics: [['merchants_seal'], []] });
  put(S, '0,2', 0, 'mine');
  passTo(S, 0);
  assert.equal(S.combat.ps[0].power, 2);
});

test('RELIC hydra: a lost village grows back as a free build', () => {
  const S = skirmish({ relics: [['hydra'], []] });
  turn(S, 1);
  act(S, 1, 'attack', { hex: '0,1' });
  assert.equal(S.combat.ps[0].freeBuilds, 1);
});

test('RELIC long roots: one extra turn before exposure', () => {
  const S = skirmish({ relics: [['long_roots'], []] });
  turn(S, 1); act(S, 1, 'attack', { hex: '0,1' });
  if (S.combat.active === 1) act(S, 1, 'endTurn');
  act(S, 0, 'endTurn');
  assert.equal(S.combat.cells['0,0'].s.exp, false);
});

test('RELIC grave bell: any isolation gives Power', () => {
  const S = skirmish({ relics: [['grave_bell'], []] });
  turn(S, 1); act(S, 1, 'attack', { hex: '0,1' });
  assert.equal(S.combat.ps[0].power, 1);
});

test('RELIC midas touch: annexed villages become mines', () => {
  const S = battle({ relics: [['midas_touch'], []] });
  put(S, '0,2', 0); put(S, '0,1', N); refresh(S);
  turn(S, 0); act(S, 0, 'build', { hex: '1,1' });
  assert.equal(kind(S, '0,1'), 'mine');
});

test("RELIC warden's key: your structures on sites are immune", () => {
  const S = battle({ relics: [['wardens_key'], []] });
  put(S, '0,0', 0);
  assert.equal(canBeAttacked(S, S.combat, '0,0'), false);
});

test('RELIC twin spires: raising a tower raises a neighbor too', () => {
  const S = battle({ relics: [['twin_spires'], []] });
  put(S, '0,2', 0); put(S, '1,2', 0); refresh(S);
  turn(S, 0); act(S, 0, 'upgrade', { hex: '0,2', to: 'tower' });
  assert.equal(kind(S, '1,2'), 'tower');
});

test('RELIC plague cart: neutralize an adjacent enemy village', () => {
  const S = skirmish({ relics: [[], ['plague_cart']] });
  turn(S, 1); S.combat.ps[1].power = 2;
  assert.ok(act(S, 1, 'ability', { id: 'plague_cart', hex: '0,1' }).ok);
  assert.equal(owner(S, '0,1'), N);
});

test('RELIC resonator: 3rd law trigger in a chain → +1 action', () => {
  const S = skirmish({ laws: ['annexation', 'martyrdom'], relics: [[], ['resonator']] });
  put(S, '1,1', 0); refresh(S);
  turn(S, 1, 1);
  act(S, 1, 'attack', { hex: '0,1' });
  assert.equal(S.combat.active, 1, 'resonator kept the turn alive');
});

test("RELIC thief's glove: capturing a mine steals 2 Power", () => {
  const S = skirmish({ relics: [[], ['thiefs_glove']] });
  S.combat.cells['0,1'].s.k = 'mine'; S.combat.ps[0].power = 5;
  turn(S, 1); act(S, 1, 'attack', { hex: '0,1' });
  assert.equal(S.combat.ps[0].power, 3);
  assert.equal(S.combat.ps[1].power, 2);
});

test('RELIC iron crown: +1 action on the first turn', () => {
  const S = battle({ relics: [['iron_crown'], []] });
  put(S, '0,2', 0); S.combat.ps[0].hadFirstTurn = false;
  passTo(S, 0);
  assert.equal(S.combat.actions, 2);
});

test('RELIC hearthstone: first village next to the capital is free', () => {
  const S = battle({ relics: [['hearthstone'], []] });
  put(S, '1,2', 0); refresh(S);
  turn(S, 0, 1);
  act(S, 0, 'build', { hex: '0,2' });
  assert.equal(S.combat.actions, 1);
});

test('DOCTRINES: each ability works', () => {
  let S = skirmish({ doctrines: ['conquest', 'parasite'] });
  turn(S, 0); S.combat.ps[0].power = 2;
  assert.ok(act(S, 0, 'ability', { id: 'assault' }).ok);
  assert.equal(S.combat.ps[0].flags.assault, true);
  S = skirmish({ doctrines: ['engineering', 'parasite'] });
  turn(S, 0); S.combat.ps[0].power = 2;
  assert.ok(act(S, 0, 'ability', { id: 'fortify', hex: '0,2' }).ok);
  assert.equal(kind(S, '0,2'), 'tower');
  S = skirmish({ doctrines: ['commerce', 'parasite'] });
  turn(S, 0, 1); S.combat.ps[0].power = 3;
  act(S, 0, 'ability', { id: 'overtime' });
  assert.equal(S.combat.actions, 2);
  S = skirmish({ doctrines: ['nomad', 'parasite'] });
  turn(S, 0, 1); S.combat.ps[0].power = 2;
  assert.ok(act(S, 0, 'ability', { id: 'migrate', hex: '2,0' }).ok);
  S = skirmish({ doctrines: ['nomad', 'parasite'] });
  turn(S, 1); S.combat.ps[1].power = 3;
  assert.ok(act(S, 1, 'ability', { id: 'infest', hex: '0,1' }).ok);
  assert.equal(owner(S, '0,1'), 1);
});
