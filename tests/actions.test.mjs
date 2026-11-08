import test from 'node:test';
import assert from 'node:assert/strict';
import { createRoomState, applyCommand } from '../src/engine/index.js';
import { battle, put, refresh, turn, act, owner, kind, skirmish, NOW } from './helpers.mjs';

function liveRoom() {
  let S = createRoomState({ roomId: 'r', code: 'ABCDE', hostId: 'A', name: 'Xavier', now: 0, seed: 's' });
  S = applyCommand(S, 'B', { type: 'join', name: 'Sam' }, 0).state;
  S = applyCommand(S, 'A', { type: 'lobby', op: 'ready', value: true }, 0).state;
  S = applyCommand(S, 'B', { type: 'lobby', op: 'ready', value: true }, 0).state;
  return S;
}
const A = (S, type, payload, extra = {}) => ({ type: 'action', action: { actionId: extra.id || Math.random().toString(36), stateVersion: extra.v ?? S.version, type, payload, timestamp: 0 } });

test('actions: valid build consumes the action and records the village', () => {
  const S = battle();
  turn(S, 0);
  assert.ok(act(S, 0, 'build', { hex: '0,2' }).ok);
  assert.equal(owner(S, '0,2'), 0);
  assert.equal(kind(S, '0,2'), 'village');
});

test('actions: building on a non-adjacent hex is rejected', () => {
  const S = battle();
  turn(S, 0);
  const r = act(S, 0, 'build', { hex: '0,0' });
  assert.equal(r.ok, false);
  assert.match(r.error, /ACTIVE network/);
});

test('actions: building on an occupied, void or water hex is rejected', () => {
  const S = battle({ terrain: 'river' });
  turn(S, 0);
  assert.equal(act(S, 0, 'build', { hex: '0,3' }).ok, false);
  put(S, '0,2', 0); put(S, '0,1', 0); refresh(S);
  assert.equal(act(S, 0, 'build', { hex: '1,0' }).ok, false, '1,0 is water on the river map');
  assert.equal(act(S, 0, 'build', { hex: '9,9' }).ok, false);
});

test('actions: wrong player cannot act during the opponent turn', () => {
  const S = battle();
  turn(S, 0);
  const r = act(S, 1, 'build', { hex: '0,-2' });
  assert.equal(r.ok, false);
  assert.equal(r.error, 'Not your turn');
});

test('actions: no action left → second build rejected (no double play)', () => {
  const S = battle();
  turn(S, 0, 1);
  S.combat.ps[0].freeBuilds = 0;
  // put another legal target so the turn is not auto-ended
  put(S, '-1,3', 0); refresh(S);
  assert.ok(act(S, 0, 'build', { hex: '0,2' }).ok);
  // turn auto-ended because no move remained → it's now P1's turn
  assert.equal(S.combat.active, 1);
  assert.equal(act(S, 0, 'build', { hex: '1,2' }).ok, false);
});

test('actions: upgrade Village → Tower / Mine, not Capital', () => {
  const S = battle();
  put(S, '0,2', 0); put(S, '1,2', 0); refresh(S);
  turn(S, 0, 3);
  assert.ok(act(S, 0, 'upgrade', { hex: '0,2', to: 'tower' }).ok);
  assert.ok(act(S, 0, 'upgrade', { hex: '1,2', to: 'mine' }).ok);
  assert.equal(kind(S, '0,2'), 'tower');
  assert.equal(kind(S, '1,2'), 'mine');
  assert.equal(act(S, 0, 'upgrade', { hex: '0,3', to: 'tower' }).ok, false);
});

test('actions: attack needs pressure 2 and captures as a Village', () => {
  const S = skirmish();
  turn(S, 1);
  const r = act(S, 1, 'attack', { hex: '0,1' });
  assert.ok(r.ok, r.error);
  assert.equal(owner(S, '0,1'), 1);
});

test('actions: attack with too little pressure is rejected', () => {
  const S = battle();
  put(S, '0,2', 0); put(S, '0,1', 0);
  put(S, '0,-2', 1); put(S, '0,-1', 1); put(S, '0,0', 1); refresh(S);
  turn(S, 1);
  const r = act(S, 1, 'attack', { hex: '0,1' });
  assert.equal(r.ok, false);
  assert.match(r.error, /Pressure 1\/2/);
});

test('actions: towers protect adjacent structures', () => {
  const S = skirmish();
  put(S, '1,1', 0, 'tower'); put(S, '1,2', 0); refresh(S);
  turn(S, 1);
  const r = act(S, 1, 'attack', { hex: '0,1' });
  assert.equal(r.ok, false);
  assert.match(r.error, /Protected/);
});

test('authority: duplicate actionId is ignored (idempotent)', () => {
  let S = liveRoom();
  const now = S.combat.startsAt + 10;
  const cmd = A(S, 'build', { hex: '0,2' }, { id: 'same-id' });
  const r1 = applyCommand(S, 'A', cmd, now);
  assert.ok(r1.ok);
  const r2 = applyCommand(r1.state, 'A', { ...cmd, action: { ...cmd.action, stateVersion: r1.state.version } }, now);
  assert.ok(r2.ok);
  assert.equal(r2.noop, true);
  assert.equal(r2.state.version, r1.state.version);
});

test('authority: stale stateVersion is rejected for board actions', () => {
  const S = liveRoom();
  const now = S.combat.startsAt + 10;
  const r = applyCommand(S, 'A', A(S, 'build', { hex: '0,2' }, { v: S.version - 1 }), now);
  assert.equal(r.ok, false);
  assert.equal(r.code, 'STALE_STATE');
});

test('authority: cannot act before the 3-2-1 countdown ends', () => {
  const S = liveRoom();
  const r = applyCommand(S, 'A', A(S, 'build', { hex: '0,2' }), S.combat.startsAt - 1);
  assert.equal(r.ok, false);
});

test('authority: non-member is rejected; version increments by exactly one', () => {
  const S = liveRoom();
  assert.equal(applyCommand(S, 'Z', A(S, 'endTurn', {}), NOW).code, 'NOT_MEMBER');
  const r = applyCommand(S, 'A', A(S, 'endTurn', {}), S.combat.startsAt + 1);
  assert.equal(r.state.version, S.version + 1);
  assert.equal(r.state.combat.active, 1);
});

test('authority: playing during the opponent turn is rejected', () => {
  const S = liveRoom();
  const r = applyCommand(S, 'B', A(S, 'build', { hex: '0,-2' }), S.combat.startsAt + 1);
  assert.equal(r.ok, false);
  assert.equal(r.error, 'Not your turn');
});

test('authority: force end turn only after the timer', () => {
  const S = liveRoom();
  const t0 = S.combat.turnStartedAt;
  assert.equal(applyCommand(S, 'B', A(S, 'forceEndTurn', {}), t0 + 1000).ok, false);
  const r = applyCommand(S, 'B', A(S, 'forceEndTurn', {}), t0 + 91_000);
  assert.ok(r.ok, r.error);
  assert.equal(r.state.combat.active, 1);
});
