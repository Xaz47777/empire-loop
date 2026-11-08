-- EMPIRE LOOP — schema, RLS and realtime.
-- Writes happen ONLY through the `empire` Edge Function (service role). Players can only READ
-- the rooms they are seated in. Anonymous sign-ins must be enabled (Auth → Providers → Anonymous).

create extension if not exists pgcrypto;

-- ───────────────────────── rooms ─────────────────────────
create table if not exists public.rooms (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique check (code ~ '^[A-Z0-9]{4,8}$'),
  host_id     uuid not null,
  p1_id       uuid,
  p2_id       uuid,
  phase       text not null default 'lobby',
  version     integer not null default 1,
  state       jsonb not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists rooms_p1_idx on public.rooms (p1_id);
create index if not exists rooms_p2_idx on public.rooms (p2_id);
create index if not exists rooms_updated_idx on public.rooms (updated_at);

alter table public.rooms enable row level security;

drop policy if exists "players read their room" on public.rooms;
create policy "players read their room" on public.rooms
  for select to authenticated
  using (auth.uid() = p1_id or auth.uid() = p2_id);
-- No insert/update/delete policies: only the service role (Edge Function) can write.

-- Realtime: broadcast row changes to the seated players (RLS is enforced by Realtime).
alter table public.rooms replica identity full;
do $$ begin
  alter publication supabase_realtime add table public.rooms;
exception when duplicate_object then null; end $$;

-- ───────────────────────── action log (replay / audit / dedupe) ─────────────────────────
create table if not exists public.room_actions (
  id            bigserial primary key,
  room_id       uuid not null references public.rooms (id) on delete cascade,
  action_id     text not null,
  player_id     uuid not null,
  type          text not null,
  payload       jsonb not null default '{}'::jsonb,
  state_version integer not null,
  created_at    timestamptz not null default now(),
  unique (room_id, action_id)
);
alter table public.room_actions enable row level security;
drop policy if exists "players read their actions" on public.room_actions;
create policy "players read their actions" on public.room_actions
  for select to authenticated
  using (exists (select 1 from public.rooms r where r.id = room_id and (r.p1_id = auth.uid() or r.p2_id = auth.uid())));

-- ───────────────────────── analytics ─────────────────────────
create table if not exists public.match_stats (
  id            bigserial primary key,
  room_id       uuid references public.rooms (id) on delete set null,
  seed          text,
  winner_slot   smallint,
  vp            integer[],
  combats       jsonb not null,           -- per-combat: duration, actions, captures, isolations, max chain…
  laws          text[],
  relics        jsonb,
  doctrines     text[],
  corruption    integer,
  created_at    timestamptz not null default now()
);
alter table public.match_stats enable row level security; -- service role only

-- ───────────────────────── housekeeping ─────────────────────────
-- Delete abandoned rooms (no activity for 3 days). Schedule with pg_cron if you like:
--   select cron.schedule('empire-cleanup', '17 4 * * *', $$ select public.empire_cleanup() $$);
create or replace function public.empire_cleanup() returns integer
language sql security definer set search_path = public as $$
  with d as (delete from public.rooms where updated_at < now() - interval '3 days' returning 1)
  select count(*)::int from d;
$$;
revoke all on function public.empire_cleanup() from public, anon, authenticated;
