// EMPIRE LOOP — authoritative game server (Supabase Edge Function, Deno).
// Every write goes through here. The rules engine is the SAME deterministic code as the client
// (copied into ../_shared/engine by `npm run sync-engine`).
//
// ops:
//   create  { name, options?, seed? }        → new room, caller is Player 1
//   join    { code, name }                   → seat caller as Player 2 (or rejoin)
//   command { roomId, cmd }                  → lobby / action / debug command
//
// Concurrency: optimistic — UPDATE … WHERE version = <read version>; retried on conflict.
// Validation: membership, turn, legality, stateVersion and duplicate actionIds (engine/authority.js).
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { applyCommand, createRoomState, makeRoomCode, normalizeCode } from '../_shared/engine/index.js';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const URL_ = Deno.env.get('SUPABASE_URL')!;
const ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ALLOW_DEBUG = (Deno.env.get('EMPIRE_ALLOW_DEBUG') || '').toLowerCase() === 'true';
const admin = createClient(URL_, SERVICE, { auth: { persistSession: false } });

type Room = { id: string; code: string; version: number; state: any };
const toRoom = (r: any): Room => ({ id: r.id, code: r.code, version: r.version, state: r.state });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ ok: false, error: 'POST only' }, 405);
  const now = Date.now();
  try {
    const auth = req.headers.get('Authorization') || '';
    const userClient = createClient(URL_, ANON, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
    const { data: { user } } = await userClient.auth.getUser();
    if (!user) return json({ ok: false, error: 'Not authenticated' }, 401);
    const uid = user.id;
    const body = await req.json().catch(() => ({}));

    switch (body.op) {
      case 'create': return json({ ...(await create(uid, body, now)), now });
      case 'join': return json({ ...(await join(uid, body, now)), now });
      case 'command': return json({ ...(await command(uid, body, now)), now });
      default: return json({ ok: false, error: 'Unknown op', now }, 400);
    }
  } catch (e) {
    console.error(e);
    return json({ ok: false, error: 'Server error', now }, 500);
  }
});

async function create(uid: string, body: any, now: number) {
  const options = { runLength: body.options?.runLength, debug: ALLOW_DEBUG && !!body.options?.debug };
  for (let attempt = 0; attempt < 8; attempt++) {
    const code = makeRoomCode();
    const id = crypto.randomUUID();
    const seed = typeof body.seed === 'string' && body.seed.length <= 40 ? body.seed : undefined;
    const state = createRoomState({ roomId: id, code, hostId: uid, name: body.name, now, seed, options });
    const { data, error } = await admin.from('rooms')
      .insert({ id, code, host_id: uid, p1_id: uid, phase: state.phase, version: state.version, state })
      .select('id,code,version,state').single();
    if (!error) return { ok: true, room: toRoom(data) };
    if (error.code !== '23505') { console.error(error); return { ok: false, error: 'Could not create room' }; }
    // unique violation on code → retry with another code
  }
  return { ok: false, error: 'Could not allocate a room code' };
}

async function join(uid: string, body: any, now: number) {
  const code = normalizeCode(body.code);
  const { data: row } = await admin.from('rooms').select('*').eq('code', code).maybeSingle();
  if (!row) return { ok: false, error: 'ROOM NOT FOUND' };
  return mutate(row, uid, { type: 'join', name: body.name }, now);
}

async function command(uid: string, body: any, now: number) {
  if (!body.roomId || !body.cmd) return { ok: false, error: 'Missing roomId/cmd' };
  const { data: row } = await admin.from('rooms').select('*').eq('id', body.roomId).maybeSingle();
  if (!row) return { ok: false, error: 'ROOM NOT FOUND' };
  if (row.p1_id !== uid && row.p2_id !== uid) return { ok: false, error: 'You are not in this room', code: 'NOT_MEMBER' };
  return mutate(row, uid, body.cmd, now);
}

/** Apply a command with optimistic concurrency; retry a few times if someone else wrote first. */
async function mutate(row: any, uid: string, cmd: any, now: number, attempt = 0): Promise<any> {
  const res = applyCommand(row.state, uid, cmd, now);
  if (!res.ok) return { ok: false, error: res.error, code: res.code, room: toRoom(row) };
  if (res.noop) return { ok: true, room: toRoom(row) };
  const S = res.state;
  const { data, error } = await admin.from('rooms')
    .update({
      state: S, version: S.version, phase: S.phase,
      p1_id: S.players[0]?.id ?? null, p2_id: S.players[1]?.id ?? null,
      updated_at: new Date(now).toISOString(),
    })
    .eq('id', row.id).eq('version', row.version)
    .select('id,code,version,state').maybeSingle();
  if (error) { console.error(error); return { ok: false, error: 'Write failed' }; }
  if (!data) {
    // Lost the race: re-read and retry (the command is re-validated against the new state).
    if (attempt >= 3) return { ok: false, error: 'Busy — try again', code: 'CONFLICT' };
    const { data: fresh } = await admin.from('rooms').select('*').eq('id', row.id).single();
    return mutate(fresh, uid, cmd, now, attempt + 1);
  }
  // best-effort audit log + analytics (errors never fail the move)
  if (cmd.type === 'action' && cmd.action?.actionId) {
    await admin.from('room_actions').insert({
      room_id: row.id, action_id: String(cmd.action.actionId).slice(0, 64), player_id: uid,
      type: String(cmd.action.type).slice(0, 32), payload: cmd.action.payload ?? {}, state_version: row.version,
    }).then(({ error: e }) => e && console.warn('action log', e.message));
  }
  if (row.state.phase !== 'final' && S.phase === 'final' && S.run) {
    await admin.from('match_stats').insert({
      room_id: row.id, seed: S.seed, winner_slot: S.run.winner, vp: S.run.players.map((p: any) => p.vp),
      combats: S.run.history, laws: S.run.laws, relics: S.run.players.map((p: any) => p.relics),
      doctrines: S.run.players.map((p: any) => p.doctrine), corruption: S.run.corruption,
    }).then(({ error: e }) => e && console.warn('match_stats', e.message));
  }
  return { ok: true, room: toRoom(data) };
}
