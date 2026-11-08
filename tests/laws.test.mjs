import test from 'node:test';
import assert from 'node:assert/strict';
import { isProtected, listAbilities, effectiveObjective, prestigeTarget, LAWS, NORMAL_LAW_IDS, FORBIDDEN_LAW_IDS } from '../src/engine/index.js';
import { attackRequirement, canBeAttacked } from '../src/engine/data/shared.js';
import { battle, put, refresh, turn, act, owner, kind, iso, skirmish } from './helpers.mjs';

const N = -1;
/** Make p's opponent end its turn so that p's turn starts (and turn-start triggers fire). */
function passTo(S, p) {
  const e = p === 0 ? 1 : 0;
  if (!S.combat.cells[e === 0 ? '0,2' : '0,-2'].s) put(S, e === 0 ? '0,2' : '0,-2', e);
  refresh(S);
  turn(S, e);
  S.combat.turnInRound = 0;
  act(S, e, 'endTurn');
  assert.equal(S.combat.active, p);
}

test('content: at least 24 normal laws and 8 forbidden laws', () => {
  assert.ok(NORMAL_LAW_IDS.length >= 24, `${NORMAL_LAW_IDS.length}`);
  assert.ok(FORBIDDEN_LAW_IDS.length >= 8);
  for (const id of Object.keys(LAWS)) assert.ok(LAWS[id].name && LAWS[id].desc, id);
});

test('LAW annexation: cut structures turn neutral at once', () => {
  const S = skirmish({ laws: ['annexation'] });
  turn(S, 1);
  act(S, 1, 'attack', { hex: '0,1' });
  assert.equal(owner(S, '0,0'), N);
});

test('LAW blitzkrieg: annexing grants a free build', () => {
  const S = battle({ laws: ['blitzkrieg'] });
  put(S, '0,2', 0); put(S, '0,1', N); refresh(S);
  turn(S, 0);
  act(S, 0, 'build', { hex: '1,1' });
  assert.equal(owner(S, '0,1'), 0);
  assert.equal(S.combat.ps[0].freeBuilds, 1);
});

test('LAW scorched earth: captured structures burn and the hex is scorched', () => {
  const S = skirmish({ laws: ['scorched_earth'] });
  turn(S, 1);
  act(S, 1, 'attack', { hex: '0,1' });
  assert.equal(owner(S, '0,1'), null);
  assert.ok(S.combat.cells['0,1'].scorch >= S.combat.round);
});

test('LAW open borders: networks flow through enemy villages', () => {
  const S = battle({ laws: ['open_borders'] });
  put(S, '0,2', 0); put(S, '0,1', 1); put(S, '0,0', 0); refresh(S);
  assert.equal(iso(S, '0,0'), false);
});

test('LAW feudalism: crown a duchy in a 5+ group; it becomes a source', () => {
  const S = battle({ laws: ['feudalism'] });
  ['0,2', '0,1', '0,0', '1,-1', '-1,1'].forEach((k) => put(S, k, 0)); refresh(S);
  turn(S, 0);
  const ab = listAbilities(S, 0).find((a) => a.id === 'crown_duchy');
  assert.ok(ab.available && ab.targets.includes('0,0'));
  assert.ok(act(S, 0, 'ability', { id: 'crown_duchy', hex: '0,0' }).ok);
  S.combat.cells['0,1'].s = null; refresh(S);
  assert.equal(iso(S, '1,-1'), false);
});

test('LAW anarchy: nothing isolated, villages fall to 1 pressure, towers useless', () => {
  const S = battle({ laws: ['anarchy'] });
  put(S, '0,2', 0); put(S, '0,0', 0); put(S, '1,0', 0, 'tower');
  put(S, '0,-2', 1); put(S, '0,-1', 1); refresh(S);
  assert.equal(iso(S, '0,0'), false);
  assert.equal(isProtected(S, S.combat, '0,0'), false);
  assert.equal(attackRequirement(S, S.combat, 1, '0,0'), 1);
  turn(S, 1);
  assert.ok(act(S, 1, 'attack', { hex: '0,0' }).ok);
});

test('LAW iron age: towers protect at distance 2', () => {
  const S = battle();
  ['0,2', '0,0', '1,-1'].forEach((k) => put(S, k, 0)); put(S, '0,1', 0, 'tower'); refresh(S);
  assert.equal(isProtected(S, S.combat, '1,-1'), false);
  S.run.laws.push('iron_age');
  assert.equal(isProtected(S, S.combat, '1,-1'), true);
});

test('LAW gold rush: 3 active mines → +1 action at turn start', () => {
  const S = battle({ laws: ['gold_rush'] });
  ['0,2', '1,2', '-1,3'].forEach((k) => put(S, k, 0, 'mine'));
  passTo(S, 0);
  assert.equal(S.combat.actions, 2);
});

test('LAW exodus: the capital relocates to a village', () => {
  const S = battle({ laws: ['exodus'] });
  put(S, '0,2', 0); put(S, '0,1', 0); refresh(S);
  turn(S, 0);
  assert.ok(act(S, 0, 'ability', { id: 'exodus', hex: '0,1' }).ok);
  assert.equal(kind(S, '0,1'), 'capital');
  assert.equal(kind(S, '0,3'), 'village');
});

test('LAW holy war: 2 sites → +1 action; sites need +1 pressure', () => {
  const S = battle({ laws: ['holy_war'] });
  ['0,2', '0,1', '0,0', '-1,1', '-2,1'].forEach((k) => put(S, k, 0));
  passTo(S, 0);
  assert.equal(S.combat.actions, 2);
  assert.equal(attackRequirement(S, S.combat, 1, '0,0'), 3);
});

test('LAW manufactory: 3 Power → free build', () => {
  const S = battle({ laws: ['manufactory'] });
  put(S, '0,2', 0); refresh(S);
  turn(S, 0); S.combat.ps[0].power = 3;
  assert.ok(act(S, 0, 'ability', { id: 'manufacture' }).ok);
  assert.equal(S.combat.ps[0].freeBuilds, 1);
  assert.equal(S.combat.ps[0].power, 0);
});

test('LAW pincer: building to pressure 2 captures instantly', () => {
  const S = battle({ laws: ['pincer'] });
  put(S, '0,2', 0); put(S, '0,1', 0); put(S, '1,1', 1); refresh(S);
  turn(S, 0);
  act(S, 0, 'build', { hex: '1,2' });
  assert.equal(owner(S, '1,1'), 0);
});

test('LAW cascade: captures topple adjacent pressured villages', () => {
  const S = battle({ laws: ['cascade'] });
  ['0,2', '0,1', '1,2', '2,1'].forEach((k) => put(S, k, 0));
  put(S, '1,1', 1); put(S, '2,0', 1); refresh(S);
  turn(S, 0);
  assert.ok(act(S, 0, 'attack', { hex: '1,1' }).ok);
  assert.equal(owner(S, '2,0'), 0);
});

test('LAW martyrdom: losing a structure gives its owner 1 Power', () => {
  const S = skirmish({ laws: ['martyrdom'] });
  turn(S, 1);
  act(S, 1, 'attack', { hex: '0,1' });
  assert.equal(S.combat.ps[0].power, 1);
});

test('LAW tithe: +1 Power per site held at turn start', () => {
  const S = battle({ laws: ['tithe'] });
  ['0,2', '0,1', '0,0', '-1,1', '-2,1'].forEach((k) => put(S, k, 0));
  passTo(S, 0);
  assert.equal(S.combat.ps[0].power, 2);
});

test('LAW contagion: neutrals infect adjacent isolated structures at round end', () => {
  const S = battle({ laws: ['contagion'] });
  put(S, '0,2', 0); put(S, '1,0', 0); put(S, '2,-1', N); put(S, '0,-2', 1); refresh(S);
  assert.equal(iso(S, '1,0'), true);
  turn(S, 0); S.combat.turnInRound = 1;
  act(S, 0, 'endTurn');
  assert.equal(owner(S, '1,0'), N);
});

test('LAW stonework: towers are immune to attack', () => {
  const S = skirmish({ laws: ['stonework'] });
  S.combat.cells['0,1'].s.k = 'tower';
  assert.equal(canBeAttacked(S, S.combat, '0,1'), false);
});

test('LAW vultures: isolated structures are exposed immediately', () => {
  const S = skirmish({ laws: ['vultures'] });
  turn(S, 1);
  act(S, 1, 'attack', { hex: '0,1' });
  assert.equal(S.combat.cells['0,0'].s.exp, true);
});

test('LAW reunification: reconnecting 2+ gives +1 action', () => {
  const S = battle({ laws: ['reunification'] });
  put(S, '0,2', 0); put(S, '0,0', 0); put(S, '1,-1', 0); refresh(S);
  turn(S, 0, 1);
  act(S, 0, 'build', { hex: '0,1' });
  assert.equal(S.combat.active, 0);
  assert.equal(S.combat.actions, 1);
});

test('LAW salvage: destroyed structures leave rubble; building on rubble is free', () => {
  const S = battle({ laws: ['salvage'], doctrines: ['cult', 'commerce'] });
  put(S, '0,2', 0); put(S, '1,2', 0); refresh(S);
  turn(S, 0, 1);
  assert.ok(act(S, 0, 'ability', { id: 'sacrifice', hex: '1,2' }).ok);
  assert.equal(S.combat.cells['1,2'].rubble, 1);
  const before = S.combat.actions;
  assert.ok(act(S, 0, 'build', { hex: '1,2' }).ok);
  assert.equal(S.combat.actions, before);
});

test("LAW masons' guild: first upgrade each turn is free", () => {
  const S = battle({ laws: ['masons_guild'] });
  put(S, '0,2', 0); put(S, '1,2', 0); refresh(S);
  turn(S, 0, 1);
  act(S, 0, 'upgrade', { hex: '0,2', to: 'tower' });
  assert.equal(S.combat.actions, 1);
  act(S, 0, 'upgrade', { hex: '1,2', to: 'mine' });
  assert.equal(kind(S, '1,2'), 'mine');
});

test('LAW ley lines + tunnels: remote links keep structures active', () => {
  const S = battle({ laws: ['ley_lines', 'tunnels'] });
  ['-1,3', '-2,3', '-2,2', '-2,1'].forEach((k) => put(S, k, 0));
  put(S, '2,-1', 0); refresh(S);
  assert.equal(iso(S, '2,-1'), false);
});

test('LAW overrun: first capture each turn gives +1 action', () => {
  const S = skirmish({ laws: ['overrun'] });
  turn(S, 1, 1);
  act(S, 1, 'attack', { hex: '0,1' });
  assert.equal(S.combat.active, 1);
  assert.equal(S.combat.actions, 1);
});

test('LAW feedback loop: any other law trigger gives the active player Power', () => {
  const S = skirmish({ laws: ['annexation', 'feedback_loop'] });
  turn(S, 1);
  act(S, 1, 'attack', { hex: '0,1' });
  assert.ok(S.combat.ps[1].power >= 1);
});

test('LAW divine right: capitals protect like towers and produce Power', () => {
  const S = battle({ laws: ['divine_right'] });
  put(S, '0,2', 0); refresh(S);
  assert.equal(isProtected(S, S.combat, '0,2'), true);
  passTo(S, 0);
  assert.equal(S.combat.ps[0].power, 1);
});

test('FORBIDDEN death of kings: capitals can fall, a new one is crowned', () => {
  const S = battle({ laws: ['death_of_kings'] });
  put(S, '-2,3', 0);
  for (const k of ['1,2', '0,2', '-1,3']) put(S, k, 1, 'village', { duchy: true });
  refresh(S);
  turn(S, 1);
  const r = act(S, 1, 'attack', { hex: '0,3' });
  assert.ok(r.ok, r.error);
  assert.equal(owner(S, '0,3'), 1);
  assert.equal(kind(S, '-2,3'), 'capital');
});

test('FORBIDDEN entropy: the 8th structure destroys the farthest one', () => {
  const S = battle({ laws: ['entropy'] });
  ['0,2', '0,1', '0,0', '1,-1', '2,-2', '2,-1'].forEach((k) => put(S, k, 0)); refresh(S);
  turn(S, 0);
  act(S, 0, 'build', { hex: '1,2' });
  const count = S.combat.order.filter((k) => owner(S, k) === 0).length;
  assert.equal(count, 7);
  assert.equal(owner(S, '1,2'), 0);
});

test('FORBIDDEN apocalypse: every 3rd round end the frontier dies', () => {
  const S = battle({ laws: ['apocalypse'] });
  put(S, '0,2', 0); put(S, '0,1', 0); put(S, '0,-2', 1); put(S, '0,-1', 1); refresh(S);
  turn(S, 0); S.combat.round = 3; S.combat.turnInRound = 1;
  act(S, 0, 'endTurn');
  assert.equal(owner(S, '0,1'), null);
  assert.equal(owner(S, '0,-1'), null);
});

test('FORBIDDEN heresy: sites become network sources', () => {
  const S = battle({ laws: ['heresy'] });
  put(S, '0,0', 0); put(S, '1,-1', 0); refresh(S);
  assert.equal(iso(S, '1,-1'), false);
});

test('FORBIDDEN total war: no prestige, annihilation objective', () => {
  const S = battle({ laws: ['total_war'] });
  assert.equal(effectiveObjective(S, S.combat), 'total_war');
  assert.equal(prestigeTarget(S, S.combat), null);
});

test('FORBIDDEN blood moon: isolated structures die at turn end', () => {
  const S = battle({ laws: ['blood_moon'] });
  put(S, '0,2', 0); put(S, '0,0', 0); refresh(S);
  turn(S, 0); act(S, 0, 'endTurn');
  assert.equal(owner(S, '0,0'), null);
});

test('FORBIDDEN mirror world: your build spawns an enemy village on the mirror hex', () => {
  const S = battle({ laws: ['mirror_world'] });
  turn(S, 0);
  act(S, 0, 'build', { hex: '1,2' });
  assert.equal(owner(S, '-1,-2'), 1);
});

test('FORBIDDEN time fracture: two actions per turn', () => {
  const S = battle({ laws: ['time_fracture'] });
  put(S, '0,2', 0);
  passTo(S, 0);
  assert.equal(S.combat.actions, 2);
});
