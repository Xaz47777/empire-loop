export const BOARD_RADIUS = 3;
export const MAX_CHAIN_DEPTH = 30;      // anti-infinite-loop guard on reaction depth
export const MAX_EVENTS_PER_ACTION = 400; // hard guard on total processed events
export const MAX_FREE_BUILDS = 6;
export const TURN_TIME_LIMIT_MS = 90_000; // after this, opponent may force end-turn
export const COUNTDOWN_MS = 3_500;
export const LOG_CAP = 160;
export const RECENT_ACTION_CAP = 80;

export const NEUTRAL = -1;
export const KINDS = ['capital', 'village', 'tower', 'mine'];

export const P_START = [
  { capital: '0,3', villages: ['-1,3', '1,2'], forward: '0,2' },
  { capital: '0,-3', villages: ['1,-3', '-1,-2'], forward: '0,-2' },
];

export const DEFAULT_SITES = ['-2,1', '0,0', '2,-1'];
export const PLAYER_NAMES = ['Azure', 'Ember'];
