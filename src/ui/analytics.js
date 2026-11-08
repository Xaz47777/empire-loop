// Local analytics — recorded in localStorage, shaped so it can be POSTed to Supabase later
// (see supabase/migrations: match_stats). Records each finished combat once.
import { store } from './dom.js';

export function recordCombats(S) {
  if (!S.run) return;
  const key = `${S.roomId}:${S.seed}`;
  const seen = store.get('analytics.seen', {});
  const all = store.get('analytics.combats', []);
  let changed = false;
  for (const h of S.run.history) {
    const id = `${key}:${h.index}`;
    if (seen[id]) continue;
    seen[id] = 1; changed = true;
    all.push({
      id, at: Date.now(), mode: S.roomId.startsWith('local') ? 'local' : 'online',
      combat: h.index + 1, node: h.node, objective: h.objective, terrain: h.terrain,
      durationMs: h.durationMs, turns: h.turns, rounds: h.rounds,
      actions: h.stats.actions, captures: h.stats.captures, annexes: h.stats.annexes,
      isolated: h.stats.isolated, powerGenerated: h.stats.powerGen, maxChain: h.stats.maxChain,
      winnerSlot: h.winner, laws: h.laws, relics: h.relics, corruption: h.corruption,
    });
  }
  if (changed) { store.set('analytics.seen', seen); store.set('analytics.combats', all.slice(-300)); }
}

export function summary() {
  const all = store.get('analytics.combats', []);
  if (!all.length) return { combats: 0 };
  const sum = (f) => all.reduce((a, c) => a + f(c), 0);
  const lawCount = {};
  all.forEach((c) => c.laws.forEach((l) => { lawCount[l] = (lawCount[l] || 0) + 1; }));
  return {
    combats: all.length,
    avgDurationSec: Math.round(sum((c) => c.durationMs) / all.length / 1000),
    avgTurns: +(sum((c) => c.turns) / all.length).toFixed(1),
    p1WinRate: +(all.filter((c) => c.winnerSlot === 0).length / all.length).toFixed(2),
    maxChain: Math.max(...all.map((c) => c.maxChain)),
    totalCaptures: sum((c) => c.captures[0] + c.captures[1]),
    totalIsolated: sum((c) => c.isolated[0] + c.isolated[1]),
    powerGenerated: sum((c) => c.powerGenerated[0] + c.powerGenerated[1]),
    topLaws: Object.entries(lawCount).sort((a, b) => b[1] - a[1]).slice(0, 5),
    lastCorruption: all[all.length - 1].corruption,
  };
}
