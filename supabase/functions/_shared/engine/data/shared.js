// Attack rules shared by base attacks and law/relic driven captures.
import { NEUTRAL } from '../constants.js';
import { hasLaw, hasRelic, hasBoon } from '../rules.js';
import { isTowerLike } from '../core.js';

/** Can the structure at k be targeted by attacks at all (immunities)? */
export function canBeAttacked(S, C, k) {
  const s = C.cells[k] && C.cells[k].s;
  if (!s || s.o === NEUTRAL) return false;
  if (s.k === 'capital' && !hasLaw(S, 'death_of_kings')) return false;
  if (hasLaw(S, 'stonework') && s.k === 'tower') return false;
  if (hasRelic(S, s.o, 'wardens_key') && C.cells[k].site) return false;
  return true;
}

/** Pressure that player p needs on k to capture it with an Attack. */
export function attackRequirement(S, C, p, k) {
  const cell = C.cells[k];
  const s = cell.s;
  let req = 2;
  if (isTowerLike(S, s) || s.k === 'capital' || s.ward || s.duchy) req = 3;
  if (hasLaw(S, 'anarchy') && s.k === 'village' && !s.ward && !s.duchy) req = 1;
  if (hasLaw(S, 'holy_war') && cell.site) req += 1;
  if (C.ps[p].flags.assault) req -= 1;
  if (hasBoon(S, p, 'martial_law')) req -= 1;
  return Math.max(1, req);
}
