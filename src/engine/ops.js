// Primitive state operations. Every board mutation goes through here so that:
//  - it is logged,
//  - it is recorded into the current animation "beat" (for combo replay on clients),
//  - it emits events into the deterministic effect queue.
import { label, neighborKeys } from './hex.js';
import { NEUTRAL, MAX_FREE_BUILDS, LOG_CAP } from './constants.js';
import { hasRelic, enemy } from './rules.js';
import { structAt, neighbors, groupOf, capitalOf, structuresOf } from './core.js';

export const L = (k) => label(k);
export const pname = (S, p) => (p === NEUTRAL ? 'Neutral' : (S.players[p] && S.players[p].name) || `P${p + 1}`);
export const KIND_NAME = { capital: 'Capital', village: 'Village', tower: 'Tower', mine: 'Mine' };
export const kname = (s) => (s.k === 'mine' && s.fort ? 'Fortified Mine' : KIND_NAME[s.k]);

export function makeCtx(S, now = 0) {
  return {
    S, C: S.combat, now,
    queue: [], depth: 0, chain: 0, processed: 0,
    beats: [], cur: null, aborted: false,
    lawTriggers: 0, active: S.combat ? S.combat.active : 0,
    comboParts: [],
  };
}

export function log(ctx, text, cls = 'sys') {
  const S = ctx.S;
  S.log.push({ t: text, c: cls, r: ctx.C ? ctx.C.round : 0 });
  if (S.log.length > LOG_CAP) S.log.splice(0, S.log.length - LOG_CAP);
}

export function emit(ctx, name, data = {}) {
  ctx.queue.push({ name, data, depth: ctx.depth });
}

// ── beats (animation steps) ────────────────────────────────────────────────
export function openBeat(ctx, src, labelText, kind = 'reaction', owner = null) {
  closeBeat(ctx);
  ctx.cur = { src, label: labelText, kind, owner, keys: [], pops: [] };
}
export function closeBeat(ctx) {
  const b = ctx.cur;
  ctx.cur = null;
  if (!b) return;
  if (!b.keys.length && !b.pops.length && b.kind !== 'banner') return;
  b.cells = {};
  for (const k of b.keys) b.cells[k] = JSON.parse(JSON.stringify(ctx.C.cells[k]));
  ctx.beats.push(b);
}
export function touch(ctx, k) {
  if (!ctx.cur) openBeat(ctx, 'reaction', '', 'reaction');
  if (!ctx.cur.keys.includes(k)) ctx.cur.keys.push(k);
}
function pop(ctx, p, text, k = null) {
  if (!ctx.cur) openBeat(ctx, 'reaction', '', 'reaction');
  ctx.cur.pops.push({ p, text, k });
}

// ── resources ──────────────────────────────────────────────────────────────
export function gainPower(ctx, p, n, why = '') {
  if (p < 0 || !n) return;
  const ps = ctx.C.ps[p];
  ps.power = Math.max(0, ps.power + n);
  if (n > 0) ctx.C.stats.powerGen[p] += n;
  pop(ctx, p, `${n > 0 ? '+' : ''}${n}⚡`);
  if (why) log(ctx, `${pname(ctx.S, p)} ${n > 0 ? '+' : ''}${n} Power (${why})`, `p${p}`);
}
export function grantActions(ctx, p, n, why = '') {
  if (p < 0 || !n) return;
  if (ctx.C.active !== p) { ctx.C.ps[p].bankedActions += n; }
  else ctx.C.actions += n;
  pop(ctx, p, `+${n} ACTION`);
  log(ctx, `BONUS ACTION${n > 1 ? 'S' : ''} +${n} → ${pname(ctx.S, p)}${why ? ` (${why})` : ''}`, 'bonus');
}
export function grantFreeBuild(ctx, p, n, why = '') {
  if (p < 0 || !n) return;
  const ps = ctx.C.ps[p];
  const before = ps.freeBuilds;
  ps.freeBuilds = Math.min(MAX_FREE_BUILDS, ps.freeBuilds + n);
  if (ps.freeBuilds > before) {
    pop(ctx, p, `+${ps.freeBuilds - before} FREE BUILD`);
    log(ctx, `FREE BUILD +${ps.freeBuilds - before} → ${pname(ctx.S, p)}${why ? ` (${why})` : ''}`, 'bonus');
  }
}

// ── board ops ──────────────────────────────────────────────────────────────
export function place(ctx, k, p, kind = 'village', cause = 'build') {
  const cell = ctx.C.cells[k];
  cell.s = { o: p, k: kind, iso: false, exp: false, isoT: 0 };
  delete cell.rubble;
  touch(ctx, k);
  if (cause === 'build' || cause === 'free') ctx.C.stats.builds[p] = (ctx.C.stats.builds[p] || 0) + 1;
  log(ctx, `${pname(ctx.S, p)} ${cause === 'mirror' ? 'mirrors' : 'built'} ${KIND_NAME[kind]} at ${L(k)}`, p >= 0 ? `p${p}` : 'sys');
  emit(ctx, 'onBuild', { k, by: p, kind, cause });
  if (p >= 0) annexAround(ctx, p, k);
}

export function upgrade(ctx, k, to, cause = 'action') {
  const s = structAt(ctx.C, k);
  if (to === 'tower' && s.k === 'mine') s.fort = true;
  else s.k = to;
  touch(ctx, k);
  log(ctx, `${pname(ctx.S, s.o)} raised ${kname(s)} at ${L(k)}`, `p${s.o}`);
  emit(ctx, 'onUpgrade', { k, by: s.o, to, cause });
}

export function capture(ctx, k, p, cause = 'attack') {
  const C = ctx.C;
  const s = structAt(C, k);
  const from = s.o;
  const wasKind = s.k;
  const wasCapital = s.k === 'capital';
  const ward = !!s.ward;
  C.cells[k].s = { o: p, k: 'village', iso: false, exp: false, isoT: 0 };
  touch(ctx, k);
  C.stats.captures[p]++;
  C.ps[p].takenThisTurn++;
  ctx.chain += cause === 'attack' ? 0 : 1;
  log(ctx, `${pname(ctx.S, p)} CAPTURED ${KIND_NAME[wasKind]} at ${L(k)}${cause !== 'attack' ? ` (${cause})` : ''}`, `p${p}`);
  if (wasCapital) relocateCapital(ctx, from);
  emit(ctx, 'onCapture', { k, by: p, from, kind: wasKind, cause, ward });
  annexAround(ctx, p, k);
}

export function annex(ctx, k, p, cause = 'annex') {
  const C = ctx.C;
  const s = structAt(C, k);
  const from = s.o;
  s.o = p; s.iso = false; s.exp = false; s.isoT = 0;
  delete s.ward; delete s.duchy;
  if (hasRelic(ctx.S, p, 'midas_touch') && s.k === 'village') { s.k = 'mine'; }
  touch(ctx, k);
  C.stats.annexes[p]++;
  C.ps[p].takenThisTurn++;
  ctx.chain++;
  log(ctx, `${pname(ctx.S, p)} ANNEXED ${kname(s)} at ${L(k)}${from === NEUTRAL ? ' (neutral)' : ''}`, `p${p}`);
  emit(ctx, 'onAnnex', { k, by: p, from, cause });
}

export function neutralize(ctx, k, cause = '') {
  const s = structAt(ctx.C, k);
  if (!s || s.o === NEUTRAL || s.k === 'capital') return false;
  const from = s.o;
  s.o = NEUTRAL; s.iso = false; s.exp = false; s.isoT = 0;
  delete s.ward; delete s.duchy;
  if (s.k !== 'village') { s.k = s.k === 'mine' ? 'mine' : 'tower'; }
  touch(ctx, k);
  ctx.chain++;
  ctx.C.stats.neutralized[from]++;
  log(ctx, `${KIND_NAME[s.k]} at ${L(k)} became NEUTRAL${cause ? ` (${cause})` : ''}`, 'sys');
  emit(ctx, 'onNeutralize', { k, from, kind: s.k, cause });
  return true;
}

export function destroy(ctx, k, cause = '') {
  const C = ctx.C;
  const s = structAt(C, k);
  if (!s) return false;
  if (s.k === 'capital') return false; // capitals can only be captured (Death of Kings)
  const from = s.o;
  C.cells[k].s = null;
  touch(ctx, k);
  ctx.chain++;
  if (from >= 0) C.stats.destroyed[from]++;
  log(ctx, `${KIND_NAME[s.k]} at ${L(k)} DESTROYED${cause ? ` (${cause})` : ''}`, 'danger');
  emit(ctx, 'onDestroy', { k, from, kind: s.k, cause });
  return true;
}

/** Base annexation rule + neutral grabbing. Called whenever p gains a structure at k. */
export function annexAround(ctx, p, k) {
  const C = ctx.C;
  const e = enemy(p);
  for (const n of neighbors(C, k)) {
    const s = C.cells[n].s;
    if (!s || s.o === p || s.k === 'capital') continue;
    if (s.o === NEUTRAL) { annex(ctx, n, p, 'neutral'); continue; }
    if (s.o === e && s.exp) {
      const rp = ctx.S.run.players[p];
      if (hasRelic(ctx.S, p, 'blood_of_kings') && rp.bloodCharges >= 5) {
        rp.bloodCharges = 0;
        const group = groupOf(C, n, e, (gs) => gs.iso && gs.k !== 'capital');
        openBeat(ctx, 'relic:blood_of_kings', 'BLOOD OF KINGS', 'relic', p);
        log(ctx, `BLOOD OF KINGS: the whole isolated sector (${group.length}) is annexed`, 'relic');
        ctx.chain++;
        for (const g of group) if (C.cells[g].s && C.cells[g].s.o === e) annex(ctx, g, p, 'blood of kings');
      } else annex(ctx, n, p);
    }
  }
}

/** Death of Kings: when a capital falls, the largest remaining group crowns a new capital. */
export function relocateCapital(ctx, p) {
  const C = ctx.C;
  if (capitalOf(C, p)) return;
  const mine = structuresOf(C, p);
  if (!mine.length) return;
  let best = null;
  const seen = new Set();
  for (const k of mine) {
    if (seen.has(k)) continue;
    const g = groupOf(C, k, p);
    g.forEach((x) => seen.add(x));
    if (!best || g.length > best.length) best = g;
  }
  const order = C.order.filter((k) => best.includes(k));
  const nk = order[0];
  C.cells[nk].s.k = 'capital';
  C.cells[nk].s.iso = false; C.cells[nk].s.exp = false;
  touch(ctx, nk);
  log(ctx, `${pname(ctx.S, p)} crowns a NEW CAPITAL at ${L(nk)}`, 'law');
}

export function neighborsOf(k) { return neighborKeys(k); }
