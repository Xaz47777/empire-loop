// Axial hex coordinates (q, r). Flat-top orientation. Pure + deterministic.
export const DIRS = [
  [1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1],
];

export const key = (q, r) => `${q},${r}`;
export const parse = (k) => {
  const i = k.indexOf(',');
  return [Number(k.slice(0, i)), Number(k.slice(i + 1))];
};

export const dist = (a, b) => {
  const [aq, ar] = typeof a === 'string' ? parse(a) : a;
  const [bq, br] = typeof b === 'string' ? parse(b) : b;
  return (Math.abs(aq - bq) + Math.abs(ar - br) + Math.abs(aq + ar - bq - br)) / 2;
};

export const inRadius = (q, r, R) => Math.abs(q) <= R && Math.abs(r) <= R && Math.abs(q + r) <= R;

/** All hex keys within radius R, in a canonical deterministic order (column then row). */
export function hexesInRadius(R) {
  const out = [];
  for (let q = -R; q <= R; q++) {
    for (let r = -R; r <= R; r++) if (inRadius(q, r, R)) out.push(key(q, r));
  }
  return out;
}

export function neighborKeys(k) {
  const [q, r] = parse(k);
  return DIRS.map(([dq, dr]) => key(q + dq, r + dr));
}

/** Point mirror through the center (used for symmetric boards and Mirror World). */
export const mirror = (k) => {
  const [q, r] = parse(k);
  return key(-q || 0, -r || 0);
};

/** Human label like "D4": column letter by q, row index (1-based, top to bottom) within column. */
export function label(k, R = 3) {
  const [q, r] = parse(k);
  const rmin = Math.max(-R, -q - R);
  return 'ABCDEFGHIJK'[q + R] + (r - rmin + 1);
}

/** Pixel position for a flat-top hex of given size. */
export function toPixel(q, r, size) {
  return [size * 1.5 * q, size * Math.sqrt(3) * (r + q / 2)];
}

export function ringKeys(R) {
  return hexesInRadius(R).filter((k) => dist(k, '0,0') === R);
}
