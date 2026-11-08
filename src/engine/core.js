// Board queries + the central network computation.
import { neighborKeys, dist } from './hex.js';
import { NEUTRAL } from './constants.js';
import { hasLaw, hasRelic, hasDoctrine, towerRadius, enemy } from './rules.js';

export const cellAt = (C, k) => C.cells[k];
export const structAt = (C, k) => (C.cells[k] ? C.cells[k].s : null);
export const isLand = (cell) => !!cell && (cell.t === 'land' || cell.t === 'ice');

export function structuresOf(C, p) {
  const out = [];
  for (const k of C.order) {
    const s = C.cells[k].s;
    if (s && s.o === p) out.push(k);
  }
  return out;
}

export const neighbors = (C, k) => neighborKeys(k).filter((n) => C.cells[n]);

export const isTowerLike = (S, s) =>
  !!s && (s.k === 'tower' || (s.k === 'mine' && s.fort) || (s.k === 'capital' && hasLaw(S, 'divine_right')));

export function isSource(S, C, k, s) {
  if (!s) return false;
  if (s.k === 'capital' || s.ward || s.duchy) return true;
  if (hasLaw(S, 'heresy') && C.cells[k].site) return true;
  return false;
}

/**
 * computeConnectedNetwork(S, playerId)
 * BFS from every network source (Capital, Wards, Duchies, Heretic sites) through the
 * player's structures. Returns { active:Set<key>, edges:[[a,b]], relays:Set<key> }.
 * Rules that touch topology: Anarchy, Open Borders, Ley Lines, Tunnels, Frozen ice.
 */
export function computeConnectedNetwork(S, p, C = S.combat) {
  const active = new Set();
  const relays = new Set();
  const edges = [];
  const mine = structuresOf(C, p);
  const openBorders = hasLaw(S, 'open_borders');
  const leyLines = hasLaw(S, 'ley_lines');
  const tunnels = hasLaw(S, 'tunnels');
  const frozenOdd = C.terrain === 'frozen' && C.round % 2 === 1;

  const owned = (k) => {
    const s = C.cells[k].s;
    return s && s.o === p;
  };
  const conducts = (k) => !(frozenOdd && C.cells[k].t === 'ice' && !isSource(S, C, k, C.cells[k].s));

  const extraLinks = (k) => {
    const s = C.cells[k].s;
    const out = [];
    if (leyLines && C.cells[k].site) for (const o of mine) if (o !== k && C.cells[o].site) out.push(o);
    if (tunnels && s.k === 'mine') for (const o of mine) if (o !== k && C.cells[o].s.k === 'mine') out.push(o);
    return out;
  };

  if (hasLaw(S, 'anarchy')) {
    for (const k of mine) active.add(k);
  } else {
    const queue = [];
    for (const k of mine) if (isSource(S, C, k, C.cells[k].s)) { active.add(k); queue.push(k); }
    while (queue.length) {
      const u = queue.shift();
      if (!conducts(u)) continue;
      const next = neighbors(C, u).concat(relays.has(u) ? [] : extraLinks(u));
      for (const v of next) {
        if (active.has(v) || relays.has(v)) continue;
        const sv = C.cells[v].s;
        if (!sv) continue;
        if (sv.o === p) { active.add(v); queue.push(v); }
        else if (openBorders && sv.o === enemy(p) && sv.k === 'village') { relays.add(v); queue.push(v); }
      }
    }
  }
  // edges for rendering: every adjacency between two owned structures (active or not)
  for (const k of mine) {
    for (const n of neighbors(C, k)) if (n > k && owned(n)) edges.push([k, n, active.has(k) && active.has(n)]);
    for (const n of extraLinks(k)) if (n > k) edges.push([k, n, active.has(k) && active.has(n), 'link']);
  }
  return { active, edges, relays };
}

export function sitesHeld(S, C, p) {
  let n = 0;
  for (const k of C.sites) {
    const s = C.cells[k] && C.cells[k].s;
    if (s && s.o === p && !s.iso) n += C.cells[k].star ? 2 : 1;
  }
  return n;
}

export function activeOfKind(C, p, kind) {
  let n = 0;
  for (const k of C.order) {
    const s = C.cells[k].s;
    if (s && s.o === p && s.k === kind && !s.iso) n++;
  }
  return n;
}

/** Pressure that player p exerts on hex k (their ACTIVE adjacent structures). */
export function pressure(S, C, p, k) {
  let n = 0;
  for (const nb of neighbors(C, k)) {
    const s = C.cells[nb].s;
    if (!s || s.o !== p || s.iso) continue;
    n += hasDoctrine(S, p, 'engineering') && isTowerLike(S, s) ? 2 : 1;
  }
  return n;
}

/** Is the structure at k shielded by one of its owner's active towers? */
export function isProtected(S, C, k) {
  const s = structAt(C, k);
  if (!s || s.o === NEUTRAL) return false;
  if (hasLaw(S, 'anarchy')) return false;
  const R = towerRadius(S, s.o);
  for (const t of C.order) {
    if (t === k) continue;
    const ts = C.cells[t].s;
    if (!ts || ts.o !== s.o || ts.iso || !isTowerLike(S, ts)) continue;
    if (dist(t, k) <= R) return true;
  }
  return false;
}

export function capitalOf(C, p) {
  for (const k of C.order) {
    const s = C.cells[k].s;
    if (s && s.o === p && s.k === 'capital') return k;
  }
  return null;
}

export function isBesieged(C, p) {
  const cap = capitalOf(C, p);
  if (!cap) return true;
  return !neighbors(C, cap).some((n) => {
    const s = C.cells[n].s;
    return s && s.o === p;
  });
}

/** BFS distances from p's capital through p's structures (for Apocalypse/Entropy). */
export function distancesFromCapital(C, p) {
  const cap = capitalOf(C, p);
  const d = {};
  if (!cap) return d;
  d[cap] = 0;
  const q = [cap];
  while (q.length) {
    const u = q.shift();
    for (const v of neighbors(C, u)) {
      const s = C.cells[v].s;
      if (s && s.o === p && d[v] === undefined) { d[v] = d[u] + 1; q.push(v); }
    }
  }
  // disconnected structures are "infinitely" far → use hex distance + 100
  for (const k of structuresOf(C, p)) if (d[k] === undefined) d[k] = 100 + dist(k, cap);
  return d;
}

/** Connected group of structures owned by `owner` containing k (pure adjacency). */
export function groupOf(C, k, owner, filter = () => true) {
  const seen = new Set([k]);
  const q = [k];
  while (q.length) {
    const u = q.shift();
    for (const v of neighbors(C, u)) {
      const s = C.cells[v].s;
      if (s && s.o === owner && !seen.has(v) && filter(s, v)) { seen.add(v); q.push(v); }
    }
  }
  return [...seen];
}

export { hasRelic };
