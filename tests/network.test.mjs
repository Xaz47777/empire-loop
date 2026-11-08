import test from 'node:test';
import assert from 'node:assert/strict';
import { computeConnectedNetwork } from '../src/engine/index.js';
import { battle, put, refresh, iso, skirmish, turn, act } from './helpers.mjs';

test('network: simple chain from the capital is active', () => {
  const S = battle();
  ['0,2', '0,1', '0,0'].forEach((k) => put(S, k, 0));
  const net = computeConnectedNetwork(S, 0);
  assert.deepEqual([...net.active].sort(), ['0,0', '0,1', '0,2', '0,3'].sort());
});

test('network: branches are all connected', () => {
  const S = battle();
  ['0,2', '1,1', '1,0', '-1,2', '-2,2'].forEach((k) => put(S, k, 0));
  const net = computeConnectedNetwork(S, 0);
  for (const k of ['0,2', '1,1', '1,0', '-1,2', '-2,2']) assert.ok(net.active.has(k), k);
});

test('network: removing a link isolates everything beyond it', () => {
  const S = battle();
  ['0,2', '0,1', '0,0', '1,-1'].forEach((k) => put(S, k, 0));
  refresh(S);
  S.combat.cells['0,1'].s = null;
  refresh(S);
  assert.equal(iso(S, '0,2'), false);
  assert.equal(iso(S, '0,0'), true);
  assert.equal(iso(S, '1,-1'), true);
});

test('network: building a bridge reconnects an isolated sector', () => {
  const S = battle();
  ['0,2', '0,0', '1,-1'].forEach((k) => put(S, k, 0));
  refresh(S);
  assert.equal(iso(S, '0,0'), true);
  turn(S, 0);
  const r = act(S, 0, 'build', { hex: '0,1' });
  assert.ok(r.ok, r.error);
  assert.equal(iso(S, '0,0'), false);
  assert.equal(iso(S, '1,-1'), false);
});

test('network: multiple sources (Duchy) keep a cut sector alive', () => {
  const S = battle();
  ['0,2', '0,0', '1,-1'].forEach((k) => put(S, k, 0));
  S.combat.cells['0,0'].s.duchy = true;
  refresh(S);
  assert.equal(iso(S, '0,0'), false);
  assert.equal(iso(S, '1,-1'), false);
});

test('network: enemy structures never conduct (without Open Borders)', () => {
  const S = battle();
  put(S, '0,2', 0); put(S, '0,1', 1); put(S, '0,0', 0);
  refresh(S);
  assert.equal(iso(S, '0,0'), true);
});

test('network: Open Borders lets networks flow through enemy Villages but not Towers', () => {
  const S = battle({ laws: ['open_borders'] });
  put(S, '0,2', 0); put(S, '0,1', 1); put(S, '0,0', 0);
  refresh(S);
  assert.equal(iso(S, '0,0'), false);
  S.combat.cells['0,1'].s.k = 'tower';
  refresh(S);
  assert.equal(iso(S, '0,0'), true);
});

test('network: Ley Lines link owned Sites, Tunnels link Mines', () => {
  const S = battle({ laws: ['ley_lines'] });
  put(S, '-1,3', 0); put(S, '-2,3', 0); put(S, '-2,2', 0); put(S, '-2,1', 0); // reaches site -2,1
  put(S, '2,-1', 0); // far site, no physical link
  refresh(S);
  assert.equal(iso(S, '2,-1'), false);
  const T = battle({ laws: ['tunnels'] });
  put(T, '0,2', 0, 'mine'); put(T, '2,-2', 0, 'mine'); put(T, '2,-3', 0);
  refresh(T);
  assert.equal(iso(T, '2,-2'), false);
  assert.equal(iso(T, '2,-3'), false);
});

test('network: Frozen World ice does not relay on odd rounds', () => {
  const S = battle({ terrain: 'frozen' });
  // 1,1 is ice. chain 0,3 → 1,2 → 1,1(ice) → 1,0
  put(S, '1,2', 0); put(S, '1,1', 0); put(S, '1,0', 0);
  S.combat.round = 1; refresh(S);
  assert.equal(iso(S, '1,1'), false, 'ice structure itself is reached');
  assert.equal(iso(S, '1,0'), true, 'but ice does not relay on odd rounds');
  S.combat.round = 2; refresh(S);
  assert.equal(iso(S, '1,0'), false);
});

test('network: the standard skirmish is fully connected', () => {
  const S = skirmish();
  for (const k of ['0,2', '0,1', '0,0', '0,-2', '0,-1', '-1,0', '-1,1', '1,-1', '1,0']) assert.equal(iso(S, k), false, k);
});
