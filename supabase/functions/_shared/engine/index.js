// Public surface of the deterministic engine (shared by browser, tests and the Supabase Edge Function).
export * from './constants.js';
export * as hex from './hex.js';
export { rngFor, hashString, makeRoomCode, normalizeCode } from './rng.js';
export { computeConnectedNetwork, pressure, isProtected, sitesHeld, structuresOf, isBesieged, capitalOf } from './core.js';
export { hasLaw, hasRelic, enemy, towerRadius, exposeDelay } from './rules.js';
export {
  OBJECTIVES, createCombat, legalMoves, listAbilities, validateBattleAction, applyBattleAction, previewBattleAction,
  canBuildAt, buildPayment, upgradeOptions, attackInfo, prestigeTarget, effectiveObjective,
} from './combat.js';
export { NODE_TYPES, EVENTS, nodeOptions, captainOf, startRun, afterCombatCheck } from './run.js';
export { createRoomState, applyCommand, slotOf, SCHEMA_VERSION } from './authority.js';
export { LAWS, NORMAL_LAW_IDS, FORBIDDEN_LAW_IDS } from './data/laws.js';
export { RELICS, RELIC_IDS } from './data/relics.js';
export { DOCTRINES, DOCTRINE_IDS, BOONS, BOON_IDS, TERRAINS, MUTANT_TERRAINS, volcanoPairFor } from './data/world.js';
export { CORRUPTION_TIERS, activeTiers } from './data/corruption.js';
export { roundLimit } from './rules.js';
