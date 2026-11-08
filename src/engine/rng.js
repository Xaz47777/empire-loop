// Seeded deterministic RNG. Randomness only decides what is OFFERED between battles,
// never the outcome of an action on the board.

export function hashString(str) {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^= h >>> 16) >>> 0;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Stream derived from runSeed + a label + a counter → reproducible offers. */
export function rngFor(seed, labelStr) {
  const r = mulberry32(hashString(`${seed}::${labelStr}`));
  return {
    float: r,
    int: (n) => Math.floor(r() * n),
    pick: (arr) => arr[Math.floor(r() * arr.length)],
    /** Pick n distinct items, optional weight fn. */
    sample(arr, n, weight) {
      const pool = arr.slice();
      const out = [];
      while (out.length < n && pool.length) {
        let idx;
        if (weight) {
          const ws = pool.map(weight);
          const tot = ws.reduce((a, b) => a + b, 0);
          let x = r() * tot;
          idx = 0;
          while (idx < pool.length - 1 && x >= ws[idx]) { x -= ws[idx]; idx++; }
        } else idx = Math.floor(r() * pool.length);
        out.push(pool.splice(idx, 1)[0]);
      }
      return out;
    },
  };
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I
export function makeRoomCode(randFloat = Math.random, len = 5) {
  let s = '';
  for (let i = 0; i < len; i++) s += CODE_ALPHABET[Math.floor(randFloat() * CODE_ALPHABET.length)];
  return s;
}
export const normalizeCode = (c) => String(c || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
