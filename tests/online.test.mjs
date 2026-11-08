import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createRoomState, applyCommand, rngFor, legalMoves } from '../src/engine/index.js';
import { lawOffers } from '../src/engine/run.js';
import { simulateRun } from '../scripts/simulate.mjs';

const act = (S, pid, type, payload = {}, now = 1e9) =>
  applyCommand(S, pid, { type: 'action', action: { actionId: Math.random().toString(36), stateVersion: S.version, type, payload, timestamp: now } }, now);

test('ONLINE: create → join → full → ready → battle', () => {
  let S = createRoomState({ roomId: 'id', code: 'K7HF2', hostId: 'xavier', name: 'Xavier', now: 0 });
  assert.equal(S.phase, 'lobby');
  let r = applyCommand(S, 'sam', { type: 'join', name: 'Sam' }, 1); S = r.state;
  assert.equal(S.players[1].name, 'Sam');
  r = applyCommand(S, 'intruder', { type: 'join', name: 'X' }, 2);
  assert.equal(r.ok, false); assert.equal(r.error, 'ROOM FULL');
  S = applyCommand(S, 'xavier', { type: 'lobby', op: 'ready', value: true }, 3).state;
  assert.equal(S.phase, 'lobby');
  S = applyCommand(S, 'sam', { type: 'lobby', op: 'ready', value: true }, 4).state;
  assert.equal(S.phase, 'battle');
  assert.ok(S.combat.startsAt > 4, 'countdown before play');
  // both start with 1 capital + 2 villages
  for (const p of [0, 1]) assert.equal(S.combat.order.filter((k) => S.combat.cells[k].s && S.combat.cells[k].s.o === p).length, 3);
});

test('ONLINE: reconnect (rejoin with same id) keeps the slot and changes nothing', () => {
  let S = createRoomState({ roomId: 'id', code: 'K7HF2', hostId: 'xavier', name: 'Xavier', now: 0 });
  S = applyCommand(S, 'sam', { type: 'join', name: 'Sam' }, 1).state;
  const r = applyCommand(S, 'sam', { type: 'join', name: 'Sam' }, 2);
  assert.ok(r.ok); assert.equal(r.noop, true); assert.equal(r.state.version, S.version);
});

test('ONLINE: A plays, the shared state is what B sees; turns alternate; victory identical', () => {
  let S = createRoomState({ roomId: 'id', code: 'K7HF2', hostId: 'A', name: 'Xavier', now: 0 });
  S = applyCommand(S, 'B', { type: 'join', name: 'Sam' }, 0).state;
  S = applyCommand(S, 'A', { type: 'lobby', op: 'ready', value: true }, 0).state;
  S = applyCommand(S, 'B', { type: 'lobby', op: 'ready', value: true }, 0).state;
  const t = S.combat.startsAt + 1;
  let r = act(S, 'A', 'build', { hex: legalMoves(S, 0).build[0].k }, t); assert.ok(r.ok, r.error); S = r.state;
  assert.equal(S.combat.active, 1, 'A used its only action → B to play');
  assert.equal(act(S, 'A', 'endTurn', {}, t).ok, false, 'A cannot play during B turn');
  r = act(S, 'B', 'build', { hex: legalMoves(S, 1).build[0].k }, t); assert.ok(r.ok); S = r.state;
  if (S.combat.active === 1) { r = act(S, 'B', 'endTurn', {}, t); assert.ok(r.ok); S = r.state; } // B still had Overtime available
  assert.equal(S.combat.active, 0);
  // "B's client" = JSON round-trip of what the server stored
  const seenByB = JSON.parse(JSON.stringify(S));
  assert.deepEqual(seenByB, S);
});

test('ONLINE: full runs go through rewards, map votes, nodes and reach the final screen', () => {
  for (const seed of ['alpha', 'beta', 'gamma']) {
    const { S, finished } = simulateRun(seed);
    assert.ok(finished, `${seed} finished`);
    assert.equal(S.phase, 'final');
    assert.ok(S.run.history.length >= 4);
    assert.ok(S.run.winner === 0 || S.run.winner === 1);
  }
});

test('ONLINE: rematch resets to lobby with a new seed', () => {
  let { S } = simulateRun('rematch');
  const seed = S.seed;
  S = act(S, 'A', 'rematch').state;
  assert.equal(S.phase, 'final');
  S = act(S, 'B', 'rematch').state;
  assert.equal(S.phase, 'lobby');
  assert.notEqual(S.seed, seed);
});

test('RNG: same seed → same offers; different seed → different', () => {
  const mk = (seed) => ({ seed, run: { seed, laws: [], corruption: 0, rngCounter: 0 } });
  assert.deepEqual(lawOffers(mk('s1'), 'x'), lawOffers(mk('s1'), 'x'));
  const a = rngFor('s1', 'x'); const b = rngFor('s2', 'x');
  assert.notDeepEqual([a.float(), a.float()], [b.float(), b.float()]);
});

test('DETERMINISM: same seed + same inputs → identical full run state', () => {
  const a = simulateRun('det-1').S; const b = simulateRun('det-1').S;
  assert.deepEqual(a, b);
});

test('DEPLOY: Edge Function engine copy is in sync with src/engine', () => {
  const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)).map((x) => join(f, x)) : [f]));
  const src = 'src/engine'; const dst = 'supabase/functions/_shared/engine';
  for (const f of walk(src)) assert.equal(readFileSync(join(dst, f), 'utf8'), readFileSync(join(src, f), 'utf8'), `${f} out of sync — run npm run sync-engine`);
});
