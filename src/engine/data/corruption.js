// CORRUPTION — the stronger the run gets, the more the world mutates. Systemic, never "+20% stats".
import { hasLaw } from '../rules.js';
import { distancesFromCapital } from '../core.js';
import { destroy, log } from '../ops.js';

export const CORRUPTION_TIERS = [
  { at: 2, name: 'Mutation', desc: 'Battles take place on mutant terrain (river, volcano, abyss…).' },
  { at: 4, name: 'Ruins', desc: '2 Neutral ruins rise near the center at combat start. Build next to them to annex.' },
  { at: 6, name: "Usurper's Curse", desc: 'The run leader\'s opponent gets +1 Action on each of their first 2 turns.' },
  { at: 8, name: 'Doom Pulse', desc: 'Every 4th round end, each player loses their structure farthest from the Capital.' },
  { at: 10, name: 'Collapse', desc: 'Combats are 3 rounds shorter and Prestige targets drop by 2. Forbidden Laws appear more often.' },
];

export function activeTiers(c) { return CORRUPTION_TIERS.filter((t) => c >= t.at); }

export const CORRUPTION_SYSTEM = {
  id: 'corruption', name: 'Doom Pulse',
  on: {
    onRoundEnd(ctx) {
      const { S, C } = ctx;
      if (S.run.corruption < 8 || hasLaw(S, 'apocalypse') || C.round % 4 !== 0) return false;
      let any = false;
      for (const p of [0, 1]) {
        const d = distancesFromCapital(C, p);
        let best = null;
        for (const k of C.order) {
          const s = C.cells[k].s;
          if (s && s.o === p && s.k !== 'capital' && (best === null || d[k] >= d[best])) best = k;
        }
        if (best) any = destroy(ctx, best, 'Doom Pulse') || any;
      }
      if (any) log(ctx, 'CORRUPTION: the Doom Pulse consumes the frontier', 'danger');
      return any;
    },
  },
};
