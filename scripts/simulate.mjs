// Fuzz/simulation: two random-but-legal players run complete runs through the AUTHORITY.
// usage: node scripts/simulate.mjs [runs=20] [seedPrefix]
import { createRoomState, applyCommand, legalMoves, nodeOptions, rngFor, LAWS, RELICS } from '../src/engine/index.js';

export function simulateRun(seed, { maxSteps = 6000, verbose = false, laws = [], relics = [[], []] } = {}) {
  const r = rngFor(seed, 'sim');
  let now = 1_000_000;
  let S = createRoomState({ roomId: 'r', code: 'SIM01', hostId: 'A', name: 'Xavier', now, seed, options: { runLength: 'standard', debug: true } });
  const ids = ['A', 'B'];
  let n = 0;
  const cmd = (pid, c) => {
    const res = applyCommand(S, pid, c, now);
    if (res.ok) S = res.state;
    return res;
  };
  cmd('B', { type: 'join', name: 'Sam' });
  cmd('A', { type: 'lobby', op: 'doctrine', value: r.pick(['conquest', 'engineering', 'commerce', 'cult', 'nomad', 'parasite']) });
  cmd('B', { type: 'lobby', op: 'doctrine', value: r.pick(['conquest', 'engineering', 'commerce', 'cult', 'nomad', 'parasite']) });
  cmd('A', { type: 'lobby', op: 'ready', value: true });
  cmd('B', { type: 'lobby', op: 'ready', value: true });
  for (const l of laws) cmd('A', { type: 'debug', op: 'addLaw', id: l });
  relics.forEach((rs, p) => rs.forEach((id) => cmd(ids[p], { type: 'debug', op: 'addRelic', id })));
  let maxChain = 0; let actions = 0;
  const act = (p, type, payload = {}) => cmd(ids[p], { type: 'action', action: { actionId: `a${n++}`, stateVersion: S.version, type, payload, timestamp: now } });
  for (let step = 0; step < maxSteps && S.phase !== 'final'; step++) {
    now += 5000;
    if (S.phase === 'battle') {
      const p = S.combat.active;
      const m = legalMoves(S, p);
      const opts = [];
      m.attack.forEach((x) => opts.push(['attack', { hex: x.k }], ['attack', { hex: x.k }], ['attack', { hex: x.k }]));
      m.build.forEach((x) => opts.push(['build', { hex: x.k }]));
      m.upgrade.forEach((x) => x.to.forEach((to) => opts.push(['upgrade', { hex: x.k, to }])));
      m.abilities.forEach((ab) => opts.push(['ability', { id: ab.id, hex: ab.targets.length ? r.pick(ab.targets) : undefined }]));
      const pick = opts.length && r.float() < 0.93 ? r.pick(opts) : ['endTurn', {}];
      const res = act(p, pick[0], pick[1]);
      if (!res.ok) throw new Error(`Legal move rejected: ${pick[0]} ${JSON.stringify(pick[1])} → ${res.error}`);
      actions++;
      if (S.fx && S.fx.chain > maxChain) maxChain = S.fx.chain;
    } else if (S.phase === 'reward') {
      const pd = S.run.pending;
      if (!pd.relic) act(pd.winner, 'pickRelic', { id: r.pick(pd.relicOffers) });
      else if (!pd.boon) act(pd.loser, 'pickBoon', { id: r.pick(pd.boonOffers) });
      else for (const p of [0, 1]) if (pd.votes[p] === null) { act(p, 'voteLaw', { id: r.pick(pd.lawOffers) }); break; }
    } else if (S.phase === 'map') {
      for (const p of [0, 1]) if (S.run.pending.votes[p] === null) { act(p, 'voteRoute', { index: r.int(S.run.map[S.run.stage].options.length) }); break; }
    } else if (S.phase === 'node') {
      const pd = S.run.pending; const arr = pd.votes || pd.choices;
      for (const p of [0, 1]) if (arr[p] === null) {
        const o = nodeOptions(S, p).filter((x) => !x.disabled);
        const res = act(p, 'choose', { value: r.pick(o).value });
        if (!res.ok) throw new Error(`choose rejected ${res.error}`);
        break;
      }
    }
  }
  if (verbose) console.log(S.log.slice(-30).map((l) => l.t).join('\n'));
  return { S, maxChain, actions, finished: S.phase === 'final' };
}

if (process.argv[1] && process.argv[1].endsWith('simulate.mjs')) {
  const runs = Number(process.argv[2] || 20);
  const prefix = process.argv[3] || 'sim';
  let fin = 0; let best = 0; const t0 = Date.now();
  for (let i = 0; i < runs; i++) {
    const { S, maxChain, finished, actions } = simulateRun(`${prefix}-${i}`);
    if (finished) fin++;
    best = Math.max(best, maxChain);
    console.log(`run ${i}: ${finished ? 'FINISHED' : 'stuck in ' + S.phase} combats=${S.run.history.length} actions=${actions} laws=${S.run.laws.map((l) => LAWS[l].name).join(',')} corruption=${S.run.corruption} maxChain=${maxChain} relics=${S.run.players.map((p) => p.relics.length).join('/')}`);
  }
  console.log(`${fin}/${runs} finished, best chain ${best}, ${Date.now() - t0}ms`);
}
