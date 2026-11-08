// RUN — roguelite structure: shared route map, rewards, events, corruption, final result.
// Randomness only lives here (offers), always derived from the run seed.
import { rngFor } from './rng.js';
import { LOG_CAP } from './constants.js';
import { LAWS, NORMAL_LAW_IDS, FORBIDDEN_LAW_IDS } from './data/laws.js';
import { RELICS, RELIC_IDS } from './data/relics.js';
import { DOCTRINES, DOCTRINE_IDS, BOONS, BOON_IDS, TERRAINS, MUTANT_TERRAINS } from './data/world.js';
import { createCombat, OBJECTIVES } from './combat.js';
import { enemy } from './rules.js';

export const NODE_TYPES = {
  battle: { name: 'Battle', icon: '⚔', desc: 'A standard combat.' },
  elite: { name: 'Elite', icon: '☠', desc: 'Mutant terrain guaranteed. Winner picks from 4 relics and gets a bonus relic.' },
  boss: { name: 'Final Battle', icon: '♛', desc: 'Worth 2 Victory Points. Mutant terrain, higher Prestige target.' },
  law: { name: 'Law', icon: '§', desc: 'Vote a new Law into the world.' },
  event: { name: 'Event', icon: '?', desc: 'Something happens. Each of you decides.' },
  shrine: { name: 'Shrine', icon: '✧', desc: 'Purify Corruption, receive a blessing, or convert.' },
  market: { name: 'Market', icon: '⚖', desc: 'Buy a relic — every purchase corrupts the world (+1).' },
  anomaly: { name: 'Anomaly', icon: '⌬', desc: '+1 Corruption. A Forbidden Law knocks. Accept it… or seal it.' },
};

const RARITY_W = { common: 6, rare: 4, epic: 2, legendary: 1 };

// ───────────────────────── helpers ─────────────────────────
export function runLog(S, text, cls = 'run') {
  S.log.push({ t: text, c: cls, r: 0 });
  if (S.log.length > LOG_CAP) S.log.splice(0, S.log.length - LOG_CAP);
}
const nm = (S, p) => (S.players[p] ? S.players[p].name : `P${p + 1}`);
export function rng(S, label) { return rngFor(S.run.seed, `${label}#${S.run.rngCounter++}`); }

export function addCorruption(S, n, why = '') {
  if (!n) return;
  S.run.corruption = Math.max(0, S.run.corruption + n);
  runLog(S, `CORRUPTION ${n > 0 ? '+' : ''}${n} → ${S.run.corruption}${why ? ` (${why})` : ''}`, 'corrupt');
}
export function adoptLaw(S, id) {
  if (!LAWS[id] || S.run.laws.includes(id)) return;
  S.run.laws.push(id);
  S.run.lawHistory.push({ id, stage: S.run.stage });
  runLog(S, `NEW LAW: ${LAWS[id].name}${LAWS[id].forbidden ? ' (FORBIDDEN)' : ''}`, 'law');
  addCorruption(S, LAWS[id].corruption, LAWS[id].name);
}
export function repealLaw(S, id) {
  const i = S.run.laws.indexOf(id);
  if (i < 0) return;
  S.run.laws.splice(i, 1);
  runLog(S, `LAW REPEALED: ${LAWS[id].name}`, 'law');
}
export function giveRelic(S, p, id) {
  if (!RELICS[id] || S.run.players[p].relics.includes(id)) return;
  S.run.players[p].relics.push(id);
  runLog(S, `${nm(S, p)} obtains relic ${RELICS[id].name}`, `p${p}`);
}
export function relicOffers(S, p, n, label) {
  const owned = S.run.players[p].relics;
  const pool = RELIC_IDS.filter((id) => !owned.includes(id));
  return rng(S, label).sample(pool, n, (id) => RARITY_W[RELICS[id].rarity] || 1);
}
function giveRandomRelic(S, p, label) {
  const [id] = relicOffers(S, p, 1, label);
  if (id) giveRelic(S, p, id);
  return id;
}
export function addBoon(S, p, id) {
  S.run.players[p].nextBoons.push(id);
  runLog(S, `${nm(S, p)} gains boon ${BOONS[id].name} (next combat)`, `p${p}`);
}
export function lawOffers(S, label) {
  const r = rng(S, label);
  const pool = NORMAL_LAW_IDS.filter((id) => !S.run.laws.includes(id));
  const forbidden = FORBIDDEN_LAW_IDS.filter((id) => !S.run.laws.includes(id));
  const calm = pool.filter((id) => LAWS[id].corruption <= 1);
  const wild = pool.filter((id) => LAWS[id].corruption >= 2);
  const out = r.sample(calm.length >= 2 ? calm : pool, 2);
  const c = S.run.corruption;
  const forbChance = 0.12 + c * 0.05 + (c >= 10 ? 0.2 : 0);
  if (forbidden.length && r.float() < forbChance) out.push(r.pick(forbidden));
  else {
    const w = wild.filter((id) => !out.includes(id));
    const rest = pool.filter((id) => !out.includes(id));
    if (w.length) out.push(r.pick(w)); else if (rest.length) out.push(r.pick(rest));
  }
  return out;
}

// ───────────────────────── map ─────────────────────────
function genMap(S, length) {
  const r = rngFor(S.run.seed, 'map');
  const objectives = ['domination', 'siege', 'ascendancy'];
  const combat = () => [
    { type: 'battle', objective: r.pick(objectives) },
    { type: 'elite', objective: r.pick(objectives) },
  ];
  const choice = (pool) => r.sample(pool, 3).map((type) => ({ type }));
  const A = ['law', 'event', 'shrine', 'market'];
  const B = ['event', 'anomaly', 'market', 'shrine', 'law'];
  const stages = length === 'short'
    ? [[{ type: 'battle', objective: 'domination' }], choice(A), combat(), choice(B), [{ type: 'boss', objective: 'domination' }]]
    : [[{ type: 'battle', objective: 'domination' }], choice(A), combat(), choice(B), combat(), choice(B), combat(), [{ type: 'boss', objective: 'domination' }]];
  return stages.map((options) => ({ options, chosen: null }));
}
export const captainOf = (S, stage) => (stage + S.run.captainBase) % 2;

// ───────────────────────── run lifecycle ─────────────────────────
export function startRun(S, now) {
  S.run = {
    seed: S.seed, stage: 0, corruption: 0, laws: [], lawHistory: [], rngCounter: 0,
    captainBase: 0, history: [], lastWinner: null, lastLoser: null, skipNextBattle: false, nextTerrain: null,
    players: [0, 1].map((p) => ({
      doctrine: S.players[p].doctrine, relics: [], nextBoons: [], vp: 0, wins: 0, bloodCharges: 0, mods: {},
      doctrineHistory: [S.players[p].doctrine],
    })),
    pending: null, winner: null, map: null, startedAt: now,
  };
  S.run.map = genMap(S, S.options.runLength);
  S.log = [];
  runLog(S, `═══ THE RUN BEGINS — seed ${S.seed} ═══`, 'title');
  S.run.map[0].chosen = 0;
  resolveNode(S, S.run.map[0].options[0], now);
}

function pickTerrain(S, node) {
  if (S.run.nextTerrain) { const t = S.run.nextTerrain; S.run.nextTerrain = null; return t; }
  if (node.type === 'elite' || node.type === 'boss' || S.run.corruption >= 2) {
    return rng(S, `terrain-${S.run.stage}`).pick(MUTANT_TERRAINS);
  }
  return 'normal';
}

function resolveNode(S, node, now) {
  const run = S.run;
  run.pending = null;
  switch (node.type) {
    case 'battle': case 'elite': case 'boss': {
      if (node.type === 'battle' && run.skipNextBattle) {
        run.skipNextBattle = false;
        runLog(S, 'PEACE TREATY honored: this battle never happens.', 'run');
        return advanceStage(S, now);
      }
      const first = run.lastLoser !== null ? run.lastLoser : 0;
      createCombat(S, {
        index: run.history.length, node: node.type, objective: node.objective || 'domination',
        terrain: pickTerrain(S, node), first, now,
      });
      S.phase = 'battle';
      return;
    }
    case 'law':
      run.pending = { kind: 'law', offers: lawOffers(S, `lawnode-${run.stage}`), votes: [null, null] };
      break;
    case 'anomaly': {
      addCorruption(S, 1, 'Anomaly');
      const forb = rng(S, `anomaly-${run.stage}`).sample(FORBIDDEN_LAW_IDS.filter((id) => !run.laws.includes(id)), 2);
      run.pending = { kind: 'anomaly', offers: [...forb, 'seal'], votes: [null, null] };
      break;
    }
    case 'shrine': {
      const docs = [0, 1].map((p) => rng(S, `shrine-doc-${p}-${run.stage}`).pick(DOCTRINE_IDS.filter((d) => d !== run.players[p].doctrine)));
      run.pending = { kind: 'shrine', convert: docs, choices: [null, null] };
      break;
    }
    case 'market':
      run.pending = { kind: 'market', offers: [0, 1].map((p) => relicOffers(S, p, 3, `market-${p}-${run.stage}`)), choices: [null, null] };
      break;
    case 'event': {
      const id = rng(S, `event-${run.stage}`).pick(Object.keys(EVENTS).filter((e) => !(run.seenEvents || []).includes(e)));
      run.seenEvents = [...(run.seenEvents || []), id];
      const data = EVENTS[id].setup ? EVENTS[id].setup(S) : {};
      run.pending = { kind: 'event', id, data, choices: [null, null] };
      break;
    }
    default: break;
  }
  S.phase = 'node';
}

function advanceStage(S, now) {
  const run = S.run;
  run.stage++;
  if (run.stage >= run.map.length) return finishRun(S, now);
  run.pending = { kind: 'map', votes: [null, null] };
  S.phase = 'map';
}

/** Called by the authority after every battle action. */
export function afterCombatCheck(S, now) {
  const C = S.combat;
  if (!C || C.winner === null || S.phase !== 'battle') return;
  const run = S.run;
  const w = C.winner; const l = enemy(w);
  const worth = C.node === 'boss' ? 2 : 1;
  run.players[w].vp += worth;
  run.players[w].wins++;
  run.lastWinner = w; run.lastLoser = l;
  run.history.push({
    index: C.index, node: C.node, objective: C.objective, terrain: C.terrain, winner: w, reason: C.endReason,
    rounds: C.round, turns: C.turn, durationMs: Math.max(0, (C.endedAt || now) - C.startsAt),
    stats: JSON.parse(JSON.stringify(C.stats)), prestige: C.ps.map((x) => x.prestige),
    laws: run.laws.slice(), relics: run.players.map((x) => x.relics.slice()), corruption: run.corruption,
    power: C.ps.map((x) => x.power),
  });
  runLog(S, `${nm(S, w)} wins combat ${C.index + 1} (+${worth} VP) — ${C.endReason}`, 'win');
  if (run.stage >= run.map.length - 1) return finishRun(S, now);
  const elite = C.node === 'elite';
  run.pending = {
    kind: 'reward', winner: w, loser: l, elite,
    relicOffers: relicOffers(S, w, elite ? 4 : 3, `reward-relic-${run.stage}`),
    boonOffers: rng(S, `reward-boon-${run.stage}`).sample(BOON_IDS, 3),
    lawOffers: lawOffers(S, `reward-law-${run.stage}`),
    relic: null, boon: null, votes: [null, null],
  };
  S.phase = 'reward';
}

function finishRun(S, now) {
  const run = S.run;
  const vp = run.players.map((x) => x.vp);
  const last = run.history[run.history.length - 1];
  run.winner = vp[0] === vp[1] ? (last ? last.winner : 0) : (vp[0] > vp[1] ? 0 : 1);
  run.endedAt = now;
  run.pending = null;
  S.phase = 'final';
  S.rematch = [false, false];
  runLog(S, `★★★ ${nm(S, run.winner)} WINS THE RUN (${vp[0]}–${vp[1]}) ★★★`, 'win');
}

// ───────────────────────── run actions (votes / picks) ─────────────────────────
export const RUN_ACTIONS = ['pickRelic', 'pickBoon', 'voteLaw', 'voteRoute', 'choose', 'rematch'];

export function validateRunAction(S, p, a) {
  const run = S.run;
  const pl = a.payload || {};
  const pd = run && run.pending;
  switch (a.type) {
    case 'pickRelic':
      if (S.phase !== 'reward' || pd.winner !== p) return 'Only the winner picks a relic';
      if (pd.relic) return 'Already picked';
      if (!pd.relicOffers.includes(pl.id)) return 'Not offered';
      return null;
    case 'pickBoon':
      if (S.phase !== 'reward' || pd.loser !== p) return 'Only the loser picks a boon';
      if (pd.boon) return 'Already picked';
      if (!pd.boonOffers.includes(pl.id)) return 'Not offered';
      return null;
    case 'voteLaw':
      if (S.phase !== 'reward') return 'No law vote now';
      if (pd.votes[p] !== null) return 'Already voted';
      if (!pd.lawOffers.includes(pl.id)) return 'Not offered';
      return null;
    case 'voteRoute': {
      if (S.phase !== 'map') return 'Not on the map';
      if (pd.votes[p] !== null) return 'Already voted';
      const opts = run.map[run.stage].options;
      if (!Number.isInteger(pl.index) || pl.index < 0 || pl.index >= opts.length) return 'Invalid route';
      return null;
    }
    case 'choose': {
      if (S.phase !== 'node') return 'Nothing to choose';
      const arr = pd.votes || pd.choices;
      if (arr[p] !== null) return 'Already chosen';
      const opts = nodeOptions(S, p).filter((o) => !o.disabled).map((o) => o.value);
      if (!opts.includes(pl.value)) return 'Invalid choice';
      return null;
    }
    case 'rematch':
      if (S.phase !== 'final') return 'Run not finished';
      return null;
    default: return 'Unknown action';
  }
}

export function applyRunAction(S, p, a, now) {
  const err = validateRunAction(S, p, a);
  if (err) return { ok: false, error: err };
  const run = S.run;
  const pd = run && run.pending;
  const pl = a.payload || {};
  switch (a.type) {
    case 'pickRelic': pd.relic = pl.id; break;
    case 'pickBoon': pd.boon = pl.id; break;
    case 'voteLaw': pd.votes[p] = pl.id; break;
    case 'voteRoute': pd.votes[p] = pl.index; break;
    case 'choose': (pd.votes || pd.choices)[p] = pl.value; break;
    case 'rematch': S.rematch[p] = true; break;
    default: break;
  }
  if (S.phase === 'reward' && pd.relic && pd.boon && pd.votes[0] !== null && pd.votes[1] !== null) completeReward(S, now);
  else if (S.phase === 'map' && pd.votes[0] !== null && pd.votes[1] !== null) completeMap(S, now);
  else if (S.phase === 'node' && (pd.votes || pd.choices).every((x) => x !== null)) completeNode(S, now);
  return { ok: true };
}

function completeReward(S, now) {
  const run = S.run; const pd = run.pending;
  giveRelic(S, pd.winner, pd.relic);
  if (pd.elite) {
    const extra = relicOffers(S, pd.winner, 1, `elite-bonus-${run.stage}`)[0];
    if (extra) giveRelic(S, pd.winner, extra);
  }
  addBoon(S, pd.loser, pd.boon);
  const [a, b] = pd.votes;
  const law = a === b ? a : pd.votes[pd.loser];
  if (a !== b) runLog(S, `Votes split — Underdog's Prerogative: ${nm(S, pd.loser)} decides`, 'run');
  adoptLaw(S, law);
  advanceStage(S, now);
}

function completeMap(S, now) {
  const run = S.run; const pd = run.pending;
  const [a, b] = pd.votes;
  const cap = captainOf(S, run.stage);
  const idx = a === b ? a : pd.votes[cap];
  if (a !== b) runLog(S, `Route split — Captain ${nm(S, cap)} decides`, 'run');
  run.map[run.stage].chosen = idx;
  const node = run.map[run.stage].options[idx];
  runLog(S, `The empires march to: ${NODE_TYPES[node.type].name.toUpperCase()}`, 'run');
  resolveNode(S, node, now);
}

/** Options for the current node, from the point of view of player p. */
export function nodeOptions(S, p) {
  const run = S.run; const pd = run.pending;
  if (!pd) return [];
  switch (pd.kind) {
    case 'law': return pd.offers.map((id) => ({ value: id, kind: 'law', label: LAWS[id].name, desc: LAWS[id].desc }));
    case 'anomaly': return pd.offers.map((id) => (id === 'seal'
      ? { value: 'seal', label: 'SEAL THE RIFT', desc: 'Refuse the Forbidden Law. Nothing changes.' }
      : { value: id, kind: 'law', label: LAWS[id].name, desc: `${LAWS[id].desc} Accepting gives BOTH players a relic.` }));
    case 'shrine': return [
      { value: 'purify', label: 'Purify', desc: '−1 Corruption for the whole world.' },
      { value: 'blessing', label: 'Blessing', desc: 'Receive a random relic.' },
      { value: 'convert', label: `Convert to ${DOCTRINES[pd.convert[p]].name}`, desc: DOCTRINES[pd.convert[p]].passive },
    ];
    case 'market': return [
      ...pd.offers[p].map((id) => ({ value: id, kind: 'relic', label: RELICS[id].name, desc: `${RELICS[id].desc} (+1 Corruption)` })),
      { value: 'skip', label: 'Walk away', desc: 'Buy nothing.' },
    ];
    case 'event': return EVENTS[pd.id].options(S, p, pd.data);
    default: return [];
  }
}

function completeNode(S, now) {
  const run = S.run; const pd = run.pending;
  const ch = pd.votes || pd.choices;
  switch (pd.kind) {
    case 'law': {
      const law = ch[0] === ch[1] ? ch[0] : ch[captainOf(S, run.stage)];
      adoptLaw(S, law);
      break;
    }
    case 'anomaly': {
      const pick = ch[0] === ch[1] ? ch[0] : ch[captainOf(S, run.stage)];
      if (pick === 'seal') runLog(S, 'The rift is sealed.', 'run');
      else { adoptLaw(S, pick); for (const p of [0, 1]) giveRandomRelic(S, p, `anomaly-gift-${p}`); }
      break;
    }
    case 'shrine':
      for (const p of [0, 1]) {
        if (ch[p] === 'purify') addCorruption(S, -1, `${nm(S, p)} purifies`);
        else if (ch[p] === 'blessing') giveRandomRelic(S, p, `shrine-bless-${p}`);
        else if (ch[p] === 'convert') setDoctrine(S, p, pd.convert[p]);
      }
      break;
    case 'market':
      for (const p of [0, 1]) if (ch[p] !== 'skip') { giveRelic(S, p, ch[p]); addCorruption(S, 1, `${nm(S, p)}'s purchase`); }
      break;
    case 'event': EVENTS[pd.id].resolve(S, ch, pd.data); break;
    default: break;
  }
  advanceStage(S, now);
}

export function setDoctrine(S, p, id) {
  S.run.players[p].doctrine = id;
  S.run.players[p].doctrineHistory.push(id);
  S.players[p].doctrine = id;
  runLog(S, `${nm(S, p)} converts to ${DOCTRINES[id].name}`, `p${p}`);
}

// ───────────────────────── EVENTS ─────────────────────────
export const EVENTS = {
  civil_war: {
    name: 'Civil War', icon: '⚔',
    text: 'Your provinces rise against the crown. How do you answer?',
    setup: (S) => ({ reform: [0, 1].map((p) => rng(S, `cw-${p}`).pick(DOCTRINE_IDS.filter((d) => d !== S.run.players[p].doctrine))) }),
    options: (S, p, d) => [
      { value: 'secede', label: 'Let them secede', desc: 'Start next combat with one fewer Village — but gain a random relic.' },
      { value: 'reform', label: `Reform → ${DOCTRINES[d.reform[p]].name}`, desc: `Change your Doctrine. ${DOCTRINES[d.reform[p]].passive}` },
      { value: 'crush', label: 'Crush the rebels', desc: '+1 Corruption. Gain War Chest (+4 Power next combat).' },
    ],
    resolve(S, ch, d) {
      for (const p of [0, 1]) {
        if (ch[p] === 'secede') { S.run.players[p].mods.fewerVillages = 1; giveRandomRelic(S, p, `cw-relic-${p}`); }
        if (ch[p] === 'reform') setDoctrine(S, p, d.reform[p]);
        if (ch[p] === 'crush') { addCorruption(S, 1, 'Civil War'); addBoon(S, p, 'war_chest'); }
      }
    },
  },
  prophet: {
    name: 'The Prophet', icon: '☉',
    text: 'A prophet offers forbidden knowledge. If EITHER of you listens, the world\'s oldest Law is replaced by a Forbidden one.',
    setup: (S) => { const pool = FORBIDDEN_LAW_IDS.filter((id) => !S.run.laws.includes(id)); return { law: rng(S, 'prophet').pick(pool.length ? pool : FORBIDDEN_LAW_IDS) }; },
    options: (S, p, d) => [
      { value: 'heed', label: 'Heed the Prophet', desc: `Unleash ${LAWS[d.law].name}: ${LAWS[d.law].desc} You gain a relic.` },
      { value: 'burn', label: 'Burn the heretic', desc: 'Gain Ambush (+2 Actions on your first turn next combat).' },
    ],
    resolve(S, ch, d) {
      if (ch.includes('heed')) {
        if (S.run.laws.length) repealLaw(S, S.run.laws[0]);
        adoptLaw(S, d.law);
      }
      for (const p of [0, 1]) {
        if (ch[p] === 'heed') giveRandomRelic(S, p, `prophet-${p}`);
        else addBoon(S, p, 'ambush');
      }
    },
  },
  peace_treaty: {
    name: 'Peace Treaty', icon: '✍',
    text: 'Envoys propose peace. If both sign, the next regular Battle is skipped and both receive a relic (+1 Corruption: the world festers).',
    options: () => [
      { value: 'sign', label: 'Sign', desc: 'Both sign → skip the next Battle, both gain a relic. Betrayed → you get Bulwark.' },
      { value: 'refuse', label: 'Refuse', desc: 'If they signed, you get Ambush. If nobody signs: both get War Chest, +1 Corruption.' },
    ],
    resolve(S, ch) {
      if (ch[0] === 'sign' && ch[1] === 'sign') {
        S.run.skipNextBattle = true; addCorruption(S, 1, 'Peace Treaty');
        for (const p of [0, 1]) giveRandomRelic(S, p, `peace-${p}`);
      } else if (ch[0] === 'refuse' && ch[1] === 'refuse') {
        addCorruption(S, 1, 'War fever');
        for (const p of [0, 1]) addBoon(S, p, 'war_chest');
      } else {
        for (const p of [0, 1]) addBoon(S, p, ch[p] === 'sign' ? 'bulwark' : 'ambush');
      }
    },
  },
  machine: {
    name: 'The Machine', icon: '⚙',
    text: 'An ancient machine hums. Feed it a relic and it will erase a Law from existence.',
    options: (S, p) => {
      const hasRelic = S.run.players[p].relics.length > 0;
      const opts = S.run.laws.slice(0, 4).map((id) => ({
        value: `repeal:${id}`, label: `Sacrifice relic → repeal ${LAWS[id].name}`,
        desc: hasRelic ? `Lose your newest relic (${RELICS[S.run.players[p].relics.at(-1)].name}).` : 'You have no relic to sacrifice.',
        disabled: !hasRelic,
      }));
      opts.push({ value: 'overclock', label: 'Overclock it', desc: '+2 Corruption. Gain a random relic.' });
      opts.push({ value: 'leave', label: 'Walk away', desc: 'Nothing happens.' });
      return opts;
    },
    resolve(S, ch) {
      for (const p of [0, 1]) {
        if (ch[p].startsWith('repeal:')) {
          const lost = S.run.players[p].relics.pop();
          runLog(S, `${nm(S, p)} feeds ${RELICS[lost].name} to the Machine`, `p${p}`);
          repealLaw(S, ch[p].slice(7));
        } else if (ch[p] === 'overclock') { addCorruption(S, 2, 'Overclock'); giveRandomRelic(S, p, `machine-${p}`); }
      }
    },
  },
  mercenaries: {
    name: 'Mercenaries', icon: '⚑',
    text: 'A sellsword company offers its banners.',
    options: () => [
      { value: 'hire', label: 'Hire them', desc: '+1 Corruption. Next combat: Ambush AND Forward Base.' },
      { value: 'decline', label: 'Decline', desc: 'Start next combat with +3 Power.' },
    ],
    resolve(S, ch) {
      for (const p of [0, 1]) {
        if (ch[p] === 'hire') { addCorruption(S, 1, 'Mercenaries'); addBoon(S, p, 'ambush'); addBoon(S, p, 'forward_base'); }
        else S.run.players[p].mods.bonusPower = (S.run.players[p].mods.bonusPower || 0) + 3;
      }
    },
  },
  cartographer: {
    name: 'The Cartographer', icon: '⌖',
    text: 'A mapmaker can redraw the next battlefield. Vote — on a split, the route Captain decides.',
    setup: (S) => ({ terrains: rng(S, 'carto').sample(MUTANT_TERRAINS.concat(['normal']), 3) }),
    options: (S, p, d) => d.terrains.map((t) => ({ value: t, label: TERRAINS[t].name, desc: TERRAINS[t].desc })),
    resolve(S, ch) {
      const t = ch[0] === ch[1] ? ch[0] : ch[captainOf(S, S.run.stage)];
      S.run.nextTerrain = t;
      runLog(S, `The next battlefield will be: ${TERRAINS[t].name}`, 'run');
    },
  },
};
for (const [id, e] of Object.entries(EVENTS)) e.id = id;

export { OBJECTIVES };
