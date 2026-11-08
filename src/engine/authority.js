// SERVER AUTHORITY — the single entry point that mutates a room.
// Runs inside the Supabase Edge Function (production) and inside the local transport (dev).
// Pure: (state, playerId, command, now) → { ok, state, error }. Never trusts the client:
// membership, turn ownership, action legality, stateVersion and duplicate actionIds are all checked here.
import { RECENT_ACTION_CAP } from './constants.js';
import { DOCTRINE_IDS } from './data/world.js';
import { LAWS } from './data/laws.js';
import { RELICS } from './data/relics.js';
import { isBattleAction, applyBattleAction, createCombat } from './combat.js';
import { RUN_ACTIONS, applyRunAction, afterCombatCheck, startRun, adoptLaw, giveRelic, addCorruption } from './run.js';
import { makeCtx, gainPower, log } from './ops.js';
import { resolveEffectQueue } from './effects.js';
import { endCombat } from './combat.js';
import { makeRoomCode } from './rng.js';

export const SCHEMA_VERSION = 1;

export function createRoomState({ roomId, code, hostId, name, now, seed, options = {} }) {
  return {
    v: SCHEMA_VERSION, roomId, code, hostId, createdAt: now, serverTime: now,
    phase: 'lobby', version: 1,
    options: { runLength: options.runLength === 'short' ? 'short' : 'standard', debug: !!options.debug },
    seed: seed || `${code}-${now.toString(36)}`,
    players: [newPlayer(hostId, name, 0), null],
    run: null, combat: null, log: [], fx: null, recentActionIds: [], rematch: [false, false], rematchCount: 0,
  };
}

function newPlayer(id, name, slot) {
  return { id, name: cleanName(name, slot), ready: false, doctrine: DOCTRINE_IDS[slot === 0 ? 0 : 2] };
}
function cleanName(n, slot) {
  const s = String(n || '').replace(/[<>&"']/g, '').trim().slice(0, 16);
  return s || (slot === 0 ? 'Azure' : 'Ember');
}

export const slotOf = (S, playerId) => S.players.findIndex((p) => p && p.id === playerId);

export function applyCommand(S0, playerId, cmd, now) {
  const S = JSON.parse(JSON.stringify(S0));
  const res = dispatch(S, playerId, cmd || {}, now);
  if (!res.ok) return { ok: false, error: res.error, code: res.code || 'REJECTED', state: S0 };
  if (res.noop) return { ok: true, noop: true, state: S0 };
  S.version = (S0.version || 0) + 1;
  S.serverTime = now;
  return { ok: true, state: S };
}

function dispatch(S, playerId, cmd, now) {
  if (cmd.type === 'join') return join(S, playerId, cmd.name);
  const slot = slotOf(S, playerId);
  if (slot < 0) return { ok: false, error: 'You are not in this room', code: 'NOT_MEMBER' };
  switch (cmd.type) {
    case 'lobby': return lobby(S, slot, cmd, now);
    case 'action': return action(S, slot, cmd.action || {}, now);
    case 'debug': return debug(S, slot, cmd, now);
    default: return { ok: false, error: 'Unknown command' };
  }
}

function join(S, playerId, name) {
  if (slotOf(S, playerId) >= 0) return { ok: true, noop: true }; // reconnect: already seated
  if (S.players[1]) return { ok: false, error: 'ROOM FULL', code: 'ROOM_FULL' };
  S.players[1] = newPlayer(playerId, name, 1);
  if (S.players[1].name === S.players[0].name) S.players[1].name += ' II';
  return { ok: true };
}

function lobby(S, slot, cmd, now) {
  const me = S.players[slot];
  switch (cmd.op) {
    case 'name': me.name = cleanName(cmd.value, slot); return { ok: true };
    case 'doctrine':
      if (S.phase !== 'lobby') return { ok: false, error: 'Run already started' };
      if (!DOCTRINE_IDS.includes(cmd.value)) return { ok: false, error: 'Unknown doctrine' };
      me.doctrine = cmd.value; me.ready = false; return { ok: true };
    case 'options':
      if (S.phase !== 'lobby') return { ok: false, error: 'Run already started' };
      if (slot !== 0) return { ok: false, error: 'Only the host changes options' };
      if (cmd.value && cmd.value.runLength) S.options.runLength = cmd.value.runLength === 'short' ? 'short' : 'standard';
      S.players.forEach((p) => { if (p) p.ready = false; });
      return { ok: true };
    case 'ready':
      if (S.phase !== 'lobby') return { ok: false, error: 'Run already started' };
      me.ready = !!cmd.value;
      if (S.players[0] && S.players[1] && S.players[0].ready && S.players[1].ready) startRun(S, now);
      return { ok: true };
    default: return { ok: false, error: 'Unknown lobby op' };
  }
}

function action(S, slot, a, now) {
  if (!a.actionId || typeof a.actionId !== 'string') return { ok: false, error: 'Missing actionId' };
  if (S.recentActionIds.includes(a.actionId)) return { ok: true, noop: true }; // duplicate click / retry
  const battle = isBattleAction(a.type);
  if (battle) {
    if (S.phase !== 'battle') return { ok: false, error: 'No battle in progress' };
    // Strict optimistic concurrency for board actions: client must act on the latest state.
    if (a.stateVersion !== S.version) return { ok: false, error: 'State changed — resyncing', code: 'STALE_STATE' };
    const r = applyBattleAction(S, slot, a, now);
    if (!r.ok) return r;
    afterCombatCheck(S, now);
  } else if (RUN_ACTIONS.includes(a.type)) {
    if (a.type === 'rematch') return rematch(S, slot, a, now);
    const r = applyRunAction(S, slot, a, now);
    if (!r.ok) return r;
  } else return { ok: false, error: 'Unknown action type' };
  S.recentActionIds.push(a.actionId);
  if (S.recentActionIds.length > RECENT_ACTION_CAP) S.recentActionIds.splice(0, S.recentActionIds.length - RECENT_ACTION_CAP);
  return { ok: true };
}

function rematch(S, slot, a, now) {
  const r = applyRunAction(S, slot, a, now);
  if (!r.ok) return r;
  S.recentActionIds.push(a.actionId);
  if (S.rematch[0] && S.rematch[1]) {
    S.rematchCount = (S.rematchCount || 0) + 1;
    S.seed = `${S.code}-${S.rematchCount}-${now.toString(36)}`;
    S.phase = 'lobby'; S.run = null; S.combat = null; S.fx = null; S.rematch = [false, false];
    S.players.forEach((p) => { if (p) p.ready = false; });
    S.log = [];
  }
  return { ok: true };
}

// ───────────────────────── DEBUG (only when room.options.debug) ─────────────────────────
function debug(S, slot, cmd, now) {
  if (!S.options.debug) return { ok: false, error: 'Debug disabled for this room' };
  const C = S.combat;
  const p = Number.isInteger(cmd.player) ? cmd.player : slot;
  switch (cmd.op) {
    case 'addPower': { if (!C) break; const ctx = makeCtx(S, now); gainPower(ctx, p, cmd.n || 5, 'debug'); break; }
    case 'addActions': if (C) C.actions += cmd.n || 1; break;
    case 'addLaw': if (S.run && LAWS[cmd.id]) adoptLaw(S, cmd.id); break;
    case 'addRelic': if (S.run && RELICS[cmd.id]) giveRelic(S, p, cmd.id); break;
    case 'corruption': if (S.run) addCorruption(S, cmd.n || 1, 'debug'); break;
    case 'winNow': {
      if (!C || S.phase !== 'battle') break;
      const ctx = makeCtx(S, now);
      endCombat(ctx, p, 'debug victory');
      afterCombatCheck(S, now);
      break;
    }
    case 'resetCombat':
      if (!C || S.phase !== 'battle') break;
      createCombat(S, { index: C.index, node: C.node, objective: C.objective, terrain: cmd.terrain || C.terrain, first: C.first, now: now - 4000 });
      break;
    case 'setActive':
      if (!C) break;
      C.active = p; C.actions = Math.max(C.actions, 1); C.turnStartedAt = now;
      log(makeCtx(S, now), `[debug] control switched to P${p + 1}`, 'sys');
      break;
    case 'skipCountdown': if (C) { C.startsAt = now; C.turnStartedAt = now; } break;
    default: return { ok: false, error: 'Unknown debug op' };
  }
  if (C) { const ctx = makeCtx(S, now); resolveEffectQueue(ctx); }
  return { ok: true };
}

export { makeRoomCode };
