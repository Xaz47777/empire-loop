// Small accessors describing "which rules are active". No logic with side effects here.
export const hasLaw = (S, id) => !!S.run && S.run.laws.includes(id);
export const hasRelic = (S, p, id) => p >= 0 && !!S.run && S.run.players[p].relics.includes(id);
export const doctrineOf = (S, p) => (p >= 0 && S.run ? S.run.players[p].doctrine : null);
export const hasDoctrine = (S, p, id) => doctrineOf(S, p) === id;
export const hasBoon = (S, p, id) => p >= 0 && !!S.combat && S.combat.ps[p].boons.includes(id);
export const enemy = (p) => (p === 0 ? 1 : 0);
export const corruption = (S) => (S.run ? S.run.corruption : 0);

export function towerRadius(S, p) {
  return 1 + (hasLaw(S, 'iron_age') ? 1 : 0) + (hasRelic(S, p, 'obsidian_towers') ? 1 : 0);
}

export function exposeDelay(S, p) {
  if (hasLaw(S, 'vultures')) return 0;
  return 1 + (hasDoctrine(S, p, 'nomad') ? 1 : 0) + (hasRelic(S, p, 'long_roots') ? 1 : 0);
}

export function baseActions(S) {
  return hasLaw(S, 'time_fracture') ? 2 : 1;
}

export function roundLimit(S, objective) {
  let base = objective === 'siege' ? 12 : 14;
  if (hasLaw(S, 'time_fracture')) base = Math.round(base * 0.65);
  if (corruption(S) >= 10) base -= 3;
  return base;
}
