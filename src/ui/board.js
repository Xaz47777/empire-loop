// SVG hex board renderer. Pure function of (state, view options) → SVG markup.
import { hex as H, computeConnectedNetwork } from '../engine/index.js';

const SIZE = 48;
const COLORS = { 0: 'var(--p0)', 1: 'var(--p1)', '-1': 'var(--neutral)' };

export function hexCenter(k, flip) {
  const [q, r] = H.parse(k);
  return H.toPixel(flip ? -q : q, flip ? -r : r, SIZE);
}
function poly(cx, cy, s) {
  const pts = [];
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 180) * (60 * i);
    pts.push(`${(cx + s * Math.cos(a)).toFixed(1)},${(cy + s * Math.sin(a)).toFixed(1)}`);
  }
  return pts.join(' ');
}

const DEFS = `
<defs>
  <filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="2.4" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  <filter id="softshadow" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="0" dy="2" stdDeviation="2" flood-color="#000" flood-opacity=".8"/></filter>
  <radialGradient id="tileShade" cx="50%" cy="35%" r="70%"><stop offset="0" stop-color="#fff" stop-opacity=".07"/><stop offset="1" stop-color="#000" stop-opacity=".18"/></radialGradient>
  <pattern id="waves" width="16" height="10" patternUnits="userSpaceOnUse"><path d="M0 6 Q4 2 8 6 T16 6" fill="none" stroke="#2f6ea8" stroke-width="1.2" opacity=".6"/></pattern>
  <pattern id="frost" width="12" height="12" patternUnits="userSpaceOnUse"><path d="M0 12 L12 0 M6 12 L12 6 M0 6 L6 0" stroke="#9fe0ff" stroke-width=".8" opacity=".35"/></pattern>
  <symbol id="g-capital" viewBox="0 0 100 100"><g stroke="#05070c" stroke-width="5" stroke-linejoin="round">
    <path d="M14 88 V46 h12 v-12 h10 v12 h8 V30 h12 v16 h8 v-12 h10 v12 h12 V88 Z" fill="currentColor"/>
    <path d="M30 22 l8 -14 l12 10 l12 -10 l8 14 Z" fill="#ffd56a"/>
    <rect x="42" y="62" width="16" height="26" rx="7" fill="#05070c" stroke="none"/></g></symbol>
  <symbol id="g-village" viewBox="0 0 100 100"><g stroke="#05070c" stroke-width="6" stroke-linejoin="round">
    <path d="M18 52 L50 22 L82 52 Z" fill="currentColor"/><rect x="26" y="50" width="48" height="36" fill="currentColor"/>
    <rect x="44" y="64" width="12" height="22" fill="#05070c" stroke="none"/></g></symbol>
  <symbol id="g-tower" viewBox="0 0 100 100"><g stroke="#05070c" stroke-width="6" stroke-linejoin="round">
    <path d="M28 92 L32 34 H68 L72 92 Z" fill="currentColor"/>
    <path d="M24 34 V14 h10 v8 h8 v-8 h16 v8 h8 v-8 h10 v20 Z" fill="currentColor"/>
    <rect x="45" y="48" width="10" height="16" rx="5" fill="#05070c" stroke="none"/></g></symbol>
  <symbol id="g-mine" viewBox="0 0 100 100"><g stroke="#05070c" stroke-width="6" stroke-linejoin="round">
    <path d="M50 10 L80 40 L50 92 L20 40 Z" fill="currentColor"/>
    <path d="M20 40 H80 M50 10 L38 40 L50 92 L62 40 Z" fill="none" stroke-width="4"/>
    <circle cx="50" cy="40" r="6" fill="#fff6c8" stroke="none"/></g></symbol>
  <symbol id="g-crown" viewBox="0 0 100 60"><path d="M6 54 L14 10 L34 34 L50 4 L66 34 L86 10 L94 54 Z" fill="#ffd56a" stroke="#05070c" stroke-width="6" stroke-linejoin="round"/></symbol>
  <symbol id="g-shield" viewBox="0 0 100 100"><path d="M50 6 L88 20 V50 C88 74 70 88 50 96 C30 88 12 74 12 50 V20 Z" fill="#9fe0ff" stroke="#05070c" stroke-width="8"/></symbol>
</defs>`;

/**
 * opts: { S, cells?, me, legal?, abilityTargets?, hover?, beat?, showCoords, showNetwork, warn }
 */
export function renderBoard(opts) {
  const { S, me = 0 } = opts;
  const C = S.combat;
  const cells = opts.cells || C.cells;
  const flip = me === 1;
  const Cv = { ...C, cells };
  const pos = {};
  let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
  for (const k of C.order) {
    const [x, y] = hexCenter(k, flip);
    pos[k] = [x, y];
    minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  const pad = SIZE * 1.15;
  const vb = `${minX - pad} ${minY - pad} ${maxX - minX + pad * 2} ${maxY - minY + pad * 2}`;
  const out = [`<svg viewBox="${vb}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Hex board">`, DEFS];

  // 1. tiles
  const tiles = [];
  const overlays = [];
  for (const k of C.order) {
    const c = cells[k];
    const [x, y] = pos[k];
    const s = c.s;
    let cls = 'hex ';
    if (c.t === 'water') cls += 'water';
    else if (c.t === 'lava') cls += 'lava';
    else if (c.t === 'void') cls += 'void';
    else if (s) cls += s.o === -1 ? 'oN' : `o${s.o}`;
    else cls += c.t === 'ice' ? 'ice' : 'land';
    if (s && s.iso) cls += ' isoT';
    if (c.scorch && !s) cls += ' scorch';
    tiles.push(`<polygon class="${cls}" points="${poly(x, y, SIZE - 2)}"/>`);
    if (c.t === 'water') tiles.push(`<polygon points="${poly(x, y, SIZE - 4)}" fill="url(#waves)" pointer-events="none"/>`);
    if (c.t === 'ice') tiles.push(`<polygon points="${poly(x, y, SIZE - 4)}" fill="url(#frost)" pointer-events="none"/>`);
    if (c.t !== 'void' && c.t !== 'water') tiles.push(`<polygon points="${poly(x, y, SIZE - 2)}" fill="url(#tileShade)" pointer-events="none"/>`);
    if (c.site) {
      overlays.push(`<polygon class="site-ring" points="${poly(x, y, SIZE - 9)}"/>`);
      const st = c.star ? 1.6 : 1;
      overlays.push(`<path class="site-star" transform="translate(${x},${y - SIZE * 0.62}) scale(${st})" d="M0,-7 L2,-2 L7,-2 L3,1.5 L4.5,7 L0,3.6 L-4.5,7 L-3,1.5 L-7,-2 L-2,-2 Z"/>`);
    }
    if (c.rubble && !s) overlays.push(`<g opacity=".6" pointer-events="none"><circle cx="${x - 8}" cy="${y + 4}" r="3" fill="#8a7f6a"/><circle cx="${x + 6}" cy="${y - 2}" r="4" fill="#6f6553"/><circle cx="${x + 2}" cy="${y + 9}" r="2.5" fill="#9c907a"/></g>`);
  }
  out.push('<g class="tiles">', ...tiles, ...overlays, '</g>');

  // 2. warnings
  if (opts.warn && opts.warn.keys) for (const k of opts.warn.keys) if (pos[k]) out.push(`<polygon class="warn-hex" points="${poly(...pos[k], SIZE - 6)}"/>`);

  // 3. network edges
  if (opts.showNetwork !== false) {
    const edges = [];
    for (const p of [0, 1]) {
      const net = computeConnectedNetwork(S, p, Cv);
      for (const [a, b, on, link] of net.edges) {
        const [x1, y1] = pos[a]; const [x2, y2] = pos[b];
        edges.push(`<line class="edge o${p} ${on ? 'on' : 'off'} ${link ? 'link' : ''}" x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}"/>`);
      }
    }
    out.push('<g class="edges">', ...edges, '</g>');
  }

  // 4. legal targets
  const L = opts.legal;
  if (L) {
    for (const b of L.build) out.push(`<polygon class="target-build" points="${poly(...pos[b.k], SIZE - 7)}"/>`);
    for (const u of L.upgrade) out.push(`<polygon class="target-up" points="${poly(...pos[u.k], SIZE - 5)}"/>`);
    for (const a of L.attack) out.push(`<polygon class="target-attack" points="${poly(...pos[a.k], SIZE - 4)}"/>`);
  }
  if (opts.abilityTargets) for (const k of opts.abilityTargets) out.push(`<polygon class="target-ab" points="${poly(...pos[k], SIZE - 4)}"/>`);

  // 5. structures
  const structs = [];
  for (const k of C.order) {
    const s = cells[k].s;
    if (!s) continue;
    const [x, y] = pos[k];
    const g = s.k === 'capital' ? 52 : s.k === 'village' ? 40 : 46;
    structs.push(`<g class="struct ${s.iso ? 'iso' : ''}" style="color:${COLORS[s.o]}" filter="url(#softshadow)">`);
    structs.push(`<use href="#g-${s.k}" x="${x - g / 2}" y="${y - g / 2 - 2}" width="${g}" height="${g}"/>`);
    if (s.fort) structs.push(`<use href="#g-shield" x="${x + 8}" y="${y + 4}" width="16" height="16"/>`);
    if (s.ward || s.duchy) structs.push(`<use href="#g-crown" x="${x - 10}" y="${y - g / 2 - 14}" width="20" height="12"/>`);
    structs.push('</g>');
    if (s.iso) structs.push(`<g pointer-events="none"><circle cx="${x + 18}" cy="${y - 18}" r="8" fill="#200a0e" stroke="var(--danger)" stroke-width="2"/><path d="M${x + 14.5} ${y - 21.5} l7 7 m0 -7 l-7 7" stroke="var(--danger)" stroke-width="2.4"/></g>`);
    if (s.exp) structs.push(`<polygon class="exp-ring" points="${poly(x, y, SIZE - 5)}"/>`);
  }
  out.push('<g class="structs">', ...structs, '</g>');

  // 6. beat highlight (combo replay)
  if (opts.beat) {
    for (const k of opts.beat.keys || []) if (pos[k]) out.push(`<polygon class="beat-hex ${opts.beat.kind}" points="${poly(...pos[k], SIZE - 3)}"/>`);
    (opts.beat.pops || []).forEach((p, i) => {
      if (!p.k || !pos[p.k]) return;
      out.push(`<text class="popup" x="${pos[p.k][0]}" y="${pos[p.k][1] - 10 - i * 4}" text-anchor="middle" fill="#ffd84a">${p.text}</text>`);
    });
  }

  // 7. hover + coords + hit areas (top)
  if (opts.hover && pos[opts.hover]) out.push(`<polygon class="hover-ring" points="${poly(...pos[opts.hover], SIZE - 3)}"/>`);
  if (opts.showCoords) for (const k of C.order) out.push(`<text class="coord" x="${pos[k][0]}" y="${pos[k][1] + SIZE * 0.72}" text-anchor="middle">${H.label(k)} ${k}</text>`);
  for (const k of C.order) {
    if (cells[k].t === 'void') continue;
    out.push(`<polygon class="hit" data-k="${k}" points="${poly(...pos[k], SIZE - 1)}"/>`);
  }
  out.push('</svg>');
  return out.join('');
}
