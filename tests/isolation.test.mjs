import test from 'node:test';
import assert from 'node:assert/strict';
import { isProtected } from '../src/engine/index.js';
import { battle, put, refresh, turn, act, owner, iso, skirmish } from './helpers.mjs';

test('isolation: cutting a spine isolates the sector behind it', () => {
  const S = skirmish();
  turn(S, 1);
  assert.ok(act(S, 1, 'attack', { hex: '0,1' }).ok);
  assert.equal(iso(S, '0,0'), true);
  assert.equal(iso(S, '0,2'), false);
  assert.ok(S.log.some((l) => /Network cut: 1/.test(l.t)));
});

test('isolation: multiple sectors cut by one capture', () => {
  const S = battle();
  // P0 hub at 0,1 feeding two branches
  ['0,2', '0,1', '1,0', '2,-1', '-1,1', '-2,1'].forEach((k) => put(S, k, 0));
  ['0,-2', '0,-1', '0,0', '1,-1', '-1,0'].forEach((k) => put(S, k, 1));
  refresh(S);
  turn(S, 1);
  S.combat.ps[1].flags.assault = true; // need 1 pressure
  const r = act(S, 1, 'attack', { hex: '0,1' });
  assert.ok(r.ok, r.error);
  assert.equal(iso(S, '1,0'), true);
  assert.equal(iso(S, '-1,1'), true);
  assert.equal(iso(S, '2,-1'), true);
  assert.equal(iso(S, '-2,1'), true);
});

test('isolation: an isolated Tower stops protecting', () => {
  const S = battle();
  put(S, '0,2', 0); put(S, '0,1', 0); put(S, '0,0', 0, 'tower'); put(S, '1,-1', 0);
  refresh(S);
  assert.equal(isProtected(S, S.combat, '1,-1'), true);
  S.combat.cells['0,1'].s = null; refresh(S);
  assert.equal(iso(S, '0,0'), true);
  assert.equal(isProtected(S, S.combat, '1,-1'), false);
});

test('isolation: a Capital is never isolated (it is the source)', () => {
  const S = battle();
  refresh(S);
  assert.equal(iso(S, '0,3'), false);
  assert.equal(iso(S, '0,-3'), false);
});

test('isolation: exposed only after its owner ends a full turn isolated; then annexable by building', () => {
  const S = skirmish();
  turn(S, 1, 2);
  assert.ok(act(S, 1, 'attack', { hex: '0,1' }).ok);
  assert.equal(S.combat.cells['0,0'].s.exp, false);
  // Still P1's turn (2 actions). Building next to 0,0 must NOT annex yet.
  // (0,0 has no empty neighbor in this layout; check exposure flag only)
  act(S, 1, 'endTurn');
  assert.equal(S.combat.active, 0);
  assert.equal(S.combat.cells['0,0'].s.exp, false, 'not exposed during owner turn yet');
  act(S, 0, 'endTurn');
  assert.equal(S.combat.cells['0,0'].s.exp, true, 'exposed after owner failed to reconnect');
});

test('isolation: building next to an exposed enemy structure annexes it', () => {
  const S = battle();
  put(S, '0,2', 0); put(S, '0,1', 0);
  put(S, '0,0', 1, 'village', { iso: true, exp: true, isoT: 1 });
  put(S, '0,-2', 1); refresh(S);
  S.combat.cells['0,0'].s.iso = true; S.combat.cells['0,0'].s.exp = true;
  turn(S, 0);
  assert.ok(act(S, 0, 'build', { hex: '1,0' }).ok);
  assert.equal(owner(S, '0,0'), 0);
});

test('isolation: reconnecting clears exposure', () => {
  const S = battle();
  put(S, '0,2', 0); put(S, '0,0', 0, 'village');
  refresh(S);
  S.combat.cells['0,0'].s.exp = true;
  turn(S, 0);
  assert.ok(act(S, 0, 'build', { hex: '0,1' }).ok);
  assert.equal(iso(S, '0,0'), false);
  assert.equal(S.combat.cells['0,0'].s.exp, false);
});

test('siege: a Capital left with no friendly neighbor at the end of its owner turn falls', () => {
  const S = battle();
  put(S, '0,-2', 1);
  refresh(S);
  turn(S, 0);
  act(S, 0, 'endTurn');
  assert.equal(S.combat.winner, 1, 'P0 had no structure next to its capital');
});
