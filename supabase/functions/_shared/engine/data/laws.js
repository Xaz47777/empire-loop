// LAWS — rules of the WORLD. Symmetric: they apply to BOTH players.
// Data-driven: each law = metadata + optional `on` triggers + optional `ability` + passive flags
// read by the engine (core.js / combat.js) via hasLaw().
import { NEUTRAL } from '../constants.js';
import { neighbors, structAt, sitesHeld, activeOfKind, pressure, isProtected, structuresOf,
  distancesFromCapital, groupOf } from '../core.js';
import { enemy } from '../rules.js';
import { mirror } from '../hex.js';
import { gainPower, grantActions, grantFreeBuild, neutralize, destroy, capture, place, log, L, pname, touch } from '../ops.js';
import { canBeAttacked } from './shared.js';

const isLand = (c) => c && (c.t === 'land' || c.t === 'ice');

function captureSweep(ctx, by, center, cause) {
  const C = ctx.C;
  let n = 0;
  for (const nb of neighbors(C, center)) {
    const s = C.cells[nb].s;
    if (!s || s.o !== enemy(by) || s.k !== 'village') continue;
    if (!canBeAttacked(ctx.S, C, nb)) continue;
    if (isProtected(ctx.S, C, nb)) continue;
    if (pressure(ctx.S, C, by, nb) < 2) continue;
    capture(ctx, nb, by, cause);
    n++;
  }
  return n > 0;
}

function farthest(C, p, exclude = []) {
  const d = distancesFromCapital(C, p);
  let best = null;
  for (const k of C.order) {
    const s = C.cells[k].s;
    if (!s || s.o !== p || s.k === 'capital' || exclude.includes(k)) continue;
    if (best === null || d[k] >= d[best]) best = k;
  }
  return best;
}

export const LAWS = {
  // ─────────────── NORMAL LAWS ───────────────
  annexation: {
    name: 'Annexation', rarity: 'rare', corruption: 1, tags: ['isolation', 'neutral'],
    desc: 'Structures that become Isolated turn NEUTRAL immediately. Anyone who builds next to a Neutral structure annexes it.',
    on: {
      onIsolation(ctx, ev) {
        const s = structAt(ctx.C, ev.k);
        if (!s || s.o !== ev.owner || !s.iso) return false;
        return neutralize(ctx, ev.k, 'Annexation');
      },
    },
  },
  blitzkrieg: {
    name: 'Blitzkrieg', rarity: 'rare', corruption: 2, tags: ['annex', 'free-build'],
    desc: 'Each time you ANNEX a structure, gain 1 Free Build (a Village that costs no action).',
    on: { onAnnex(ctx, ev) { grantFreeBuild(ctx, ev.by, 1, 'Blitzkrieg'); return true; } },
  },
  scorched_earth: {
    name: 'Scorched Earth', rarity: 'common', corruption: 1, tags: ['capture', 'destroy'],
    desc: 'When a structure is Captured or Annexed it burns instead: destroyed, and its hex is unbuildable until next round ends.',
    on: {
      onCapture(ctx, ev) { return burn(ctx, ev); },
      onAnnex(ctx, ev) { return burn(ctx, ev); },
    },
  },
  open_borders: {
    name: 'Open Borders', rarity: 'common', corruption: 0, tags: ['network'],
    desc: 'Networks flow THROUGH enemy Villages (not Towers, Mines or Capitals). Cutting gets much harder.',
  },
  feudalism: {
    name: 'Feudalism', rarity: 'rare', corruption: 1, tags: ['network', 'ability'],
    desc: 'Once per combat: crown a Village that sits in a group of 5+ of your structures as a DUCHY — a second network source (needs 3 pressure to attack).',
    ability: {
      id: 'crown_duchy', name: 'Crown Duchy', cost: 0, once: 'combat', target: 'own-village',
      filter: (S, C, p, k) => groupOf(C, k, p).length >= 5,
      apply(ctx, p, k) { ctx.C.cells[k].s.duchy = true; touch(ctx, k); log(ctx, `${pname(ctx.S, p)} crowns a DUCHY at ${L(k)}`, 'law'); },
    },
  },
  anarchy: {
    name: 'Anarchy', rarity: 'epic', corruption: 2, tags: ['network', 'attack'],
    desc: 'Nothing is ever Isolated. BUT Towers protect nothing, and Villages fall to just 1 pressure.',
  },
  iron_age: {
    name: 'Iron Age', rarity: 'common', corruption: 0, tags: ['tower'],
    desc: 'Towers protect everything within 2 hexes (instead of 1).',
  },
  gold_rush: {
    name: 'Gold Rush', rarity: 'rare', corruption: 1, tags: ['mine', 'actions'],
    desc: 'Start your turn with 3+ active Mines → +1 Action.',
    on: {
      onTurnStart(ctx, ev) {
        if (activeOfKind(ctx.C, ev.p, 'mine') < 3) return false;
        grantActions(ctx, ev.p, 1, 'Gold Rush'); return true;
      },
    },
  },
  exodus: {
    name: 'Exodus', rarity: 'common', corruption: 0, tags: ['capital', 'ability'],
    desc: 'Once per combat (free): your Capital moves to one of your active Villages. The old Capital becomes a Village.',
    ability: {
      id: 'exodus', name: 'Exodus', cost: 0, once: 'combat', target: 'own-village',
      apply(ctx, p, k) {
        const C = ctx.C;
        for (const c of C.order) { const s = C.cells[c].s; if (s && s.o === p && s.k === 'capital') { s.k = 'village'; touch(ctx, c); } }
        C.cells[k].s.k = 'capital'; touch(ctx, k);
        log(ctx, `EXODUS: ${pname(ctx.S, p)} moves the Capital to ${L(k)}`, 'law');
      },
    },
  },
  holy_war: {
    name: 'Holy War', rarity: 'rare', corruption: 1, tags: ['site', 'actions'],
    desc: 'Sites become fortresses: structures on Sites need +1 pressure to attack. Hold 2+ Sites at turn start → +1 Action.',
    on: {
      onTurnStart(ctx, ev) {
        if (sitesHeld(ctx.S, ctx.C, ev.p) < 2) return false;
        grantActions(ctx, ev.p, 1, 'Holy War'); return true;
      },
    },
  },
  manufactory: {
    name: 'Manufactory', rarity: 'rare', corruption: 1, tags: ['power', 'free-build', 'ability'],
    desc: 'Ability (repeatable): spend 3 Power → 1 Free Build. Power becomes territory.',
    ability: {
      id: 'manufacture', name: 'Manufacture', cost: 3, once: null, target: 'none',
      apply(ctx, p) { grantFreeBuild(ctx, p, 1, 'Manufactory'); },
    },
  },
  pincer: {
    name: 'Pincer', rarity: 'epic', corruption: 2, tags: ['build', 'capture'],
    desc: 'BUILDING next to an unprotected enemy Village that you then pressure with 2+ captures it instantly — no attack action needed.',
    on: {
      onBuild(ctx, ev) {
        if (ev.by < 0 || ev.cause === 'spawn') return false;
        return captureSweep(ctx, ev.by, ev.k, 'Pincer');
      },
    },
  },
  cascade: {
    name: 'Cascade', rarity: 'epic', corruption: 2, tags: ['capture', 'chain'],
    desc: 'Each capture immediately captures every adjacent unprotected enemy Village you pressure with 2+. Dominoes.',
    on: { onCapture(ctx, ev) { return captureSweep(ctx, ev.by, ev.k, 'Cascade'); } },
  },
  martyrdom: {
    name: 'Martyrdom', rarity: 'common', corruption: 0, tags: ['power', 'comeback'],
    desc: 'Whenever you lose a structure (captured, annexed, neutralized, destroyed), gain 1 Power.',
    on: {
      onCapture: (ctx, ev) => martyr(ctx, ev),
      onAnnex: (ctx, ev) => martyr(ctx, ev),
      onNeutralize: (ctx, ev) => martyr(ctx, ev),
      onDestroy: (ctx, ev) => martyr(ctx, ev),
    },
  },
  tithe: {
    name: 'Tithe', rarity: 'common', corruption: 0, tags: ['site', 'power'],
    desc: 'At the start of your turn, gain 1 Power per Site you hold.',
    on: {
      onTurnStart(ctx, ev) {
        const n = sitesHeld(ctx.S, ctx.C, ev.p);
        if (!n) return false;
        gainPower(ctx, ev.p, n, 'Tithe'); return true;
      },
    },
  },
  contagion: {
    name: 'Contagion', rarity: 'rare', corruption: 2, tags: ['neutral', 'isolation'],
    desc: 'At each round end, every Neutral structure converts adjacent ISOLATED structures to Neutral.',
    on: {
      onRoundEnd(ctx) {
        const C = ctx.C;
        const neutrals = C.order.filter((k) => C.cells[k].s && C.cells[k].s.o === NEUTRAL);
        let n = 0;
        for (const k of neutrals) for (const nb of neighbors(C, k)) {
          const s = C.cells[nb].s;
          if (s && s.o >= 0 && s.iso && s.k !== 'capital') { neutralize(ctx, nb, 'Contagion'); n++; }
        }
        return n > 0;
      },
    },
  },
  stonework: {
    name: 'Stonework', rarity: 'common', corruption: 0, tags: ['tower'],
    desc: 'Towers can no longer be attacked. The only way to take a Tower is to cut it off.',
  },
  vultures: {
    name: 'Vultures', rarity: 'rare', corruption: 1, tags: ['isolation', 'annex'],
    desc: 'Isolated structures are EXPOSED instantly — no waiting a turn. Build next to them to annex right away.',
  },
  reunification: {
    name: 'Reunification', rarity: 'common', corruption: 0, tags: ['comeback', 'actions'],
    desc: 'Reconnect 2+ isolated structures on your turn → +1 Action (once per turn). The riposte law.',
    on: {
      onNetworkRestored(ctx, ev) {
        const C = ctx.C;
        if (ev.owner !== C.active || ev.keys.length < 2 || C.ps[ev.owner].flags.reunif) return false;
        C.ps[ev.owner].flags.reunif = true;
        grantActions(ctx, ev.owner, 1, 'Reunification'); return true;
      },
    },
  },
  salvage: {
    name: 'Salvage', rarity: 'common', corruption: 1, tags: ['destroy', 'free-build'],
    desc: 'Destroyed structures leave RUBBLE. Building a Village on rubble costs no action.',
    on: {
      onDestroy(ctx, ev) {
        const cell = ctx.C.cells[ev.k];
        if (!isLand(cell) || cell.s) return false;
        cell.rubble = 1; touch(ctx, ev.k); return true;
      },
    },
  },
  masons_guild: {
    name: "Masons' Guild", rarity: 'common', corruption: 0, tags: ['upgrade', 'actions'],
    desc: 'Your first Upgrade each turn costs no action.',
  },
  ley_lines: {
    name: 'Ley Lines', rarity: 'rare', corruption: 1, tags: ['network', 'site'],
    desc: 'Sites you own are linked to each other: they count as adjacent for your network.',
  },
  tunnels: {
    name: 'Tunnels', rarity: 'rare', corruption: 1, tags: ['network', 'mine'],
    desc: 'Your Mines are linked underground: all your Mines count as adjacent to each other.',
  },
  overrun: {
    name: 'Overrun', rarity: 'rare', corruption: 1, tags: ['capture', 'actions'],
    desc: 'The first capture you make each turn grants +1 Action.',
    on: {
      onCapture(ctx, ev) {
        const C = ctx.C;
        if (ev.by !== C.active || C.ps[ev.by].flags.overrun) return false;
        C.ps[ev.by].flags.overrun = true;
        grantActions(ctx, ev.by, 1, 'Overrun'); return true;
      },
    },
  },
  feedback_loop: {
    name: 'Feedback Loop', rarity: 'legendary', corruption: 3, tags: ['power', 'chain'],
    desc: 'Every time ANY other Law triggers, the active player gains 1 Power. Chains become engines.',
    // handled in effects.resolveEffectQueue (meta-trigger)
  },
  divine_right: {
    name: 'Divine Right', rarity: 'common', corruption: 0, tags: ['capital', 'tower'],
    desc: 'Capitals act as Towers (protect nearby) and produce 1 Power each turn.',
    on: { onTurnStart(ctx, ev) { gainPower(ctx, ev.p, 1, 'Divine Right'); return true; } },
  },

  // ─────────────── FORBIDDEN LAWS ───────────────
  death_of_kings: {
    name: 'Death of Kings', rarity: 'forbidden', forbidden: true, corruption: 3, tags: ['capital'],
    desc: 'Capitals can be captured (3 pressure). Losing it does not end the combat: your largest group crowns a new Capital.',
  },
  entropy: {
    name: 'Entropy', rarity: 'forbidden', forbidden: true, corruption: 3, tags: ['build', 'destroy'],
    desc: 'With 7+ structures, every Village you build destroys your structure farthest from your Capital.',
    on: {
      onBuild(ctx, ev) {
        if (ev.by < 0 || (ev.cause !== 'build' && ev.cause !== 'free')) return false;
        if (structuresOf(ctx.C, ev.by).length < 8) return false;
        const k = farthest(ctx.C, ev.by, [ev.k]);
        return k ? destroy(ctx, k, 'Entropy') : false;
      },
    },
  },
  apocalypse: {
    name: 'Apocalypse', rarity: 'forbidden', forbidden: true, corruption: 3, tags: ['destroy'],
    desc: 'Every 3rd round end, each player loses the structure farthest from their Capital.',
    on: {
      onRoundEnd(ctx) {
        if (ctx.C.round % 3 !== 0) return false;
        let any = false;
        for (const p of [0, 1]) { const k = farthest(ctx.C, p); if (k) any = destroy(ctx, k, 'Apocalypse') || any; }
        return any;
      },
    },
  },
  heresy: {
    name: 'Heresy', rarity: 'forbidden', forbidden: true, corruption: 3, tags: ['site', 'network'],
    desc: 'Structures on Sites become Capitals for networking: each held Site is a network source.',
  },
  total_war: {
    name: 'Total War', rarity: 'forbidden', forbidden: true, corruption: 3, tags: ['objective'],
    desc: 'Prestige is abolished. Win only by annihilation: leave the enemy with no structures besides the Capital, or besiege it. At time limit, the bigger empire wins.',
  },
  blood_moon: {
    name: 'Blood Moon', rarity: 'forbidden', forbidden: true, corruption: 3, tags: ['isolation', 'destroy'],
    desc: 'At the end of every turn, ALL isolated structures are destroyed.',
    on: {
      onTurnEnd(ctx) {
        const C = ctx.C;
        const iso = C.order.filter((k) => C.cells[k].s && C.cells[k].s.o >= 0 && C.cells[k].s.iso);
        iso.forEach((k) => destroy(ctx, k, 'Blood Moon'));
        return iso.length > 0;
      },
    },
  },
  mirror_world: {
    name: 'Mirror World', rarity: 'forbidden', forbidden: true, corruption: 3, tags: ['build'],
    desc: 'Every Village you build spawns an enemy Village on the mirrored hex (if empty).',
    on: {
      onBuild(ctx, ev) {
        if (ev.by < 0 || (ev.cause !== 'build' && ev.cause !== 'free')) return false;
        const m = mirror(ev.k);
        const cell = ctx.C.cells[m];
        if (!isLand(cell) || cell.s || m === ev.k) return false;
        place(ctx, m, enemy(ev.by), 'village', 'mirror');
        return true;
      },
    },
  },
  time_fracture: {
    name: 'Time Fracture', rarity: 'forbidden', forbidden: true, corruption: 3, tags: ['actions'],
    desc: 'Everyone has 2 Actions per turn. Combats are a third shorter.',
  },
};

function burn(ctx, ev) {
  const C = ctx.C;
  const s = structAt(C, ev.k);
  if (!s || s.k === 'capital') return false;
  destroy(ctx, ev.k, 'Scorched Earth');
  C.cells[ev.k].scorch = C.round + 1;
  touch(ctx, ev.k);
  return true;
}
function martyr(ctx, ev) {
  if (ev.from === undefined || ev.from < 0) return false;
  gainPower(ctx, ev.from, 1, 'Martyrdom');
  return true;
}

for (const [id, d] of Object.entries(LAWS)) d.id = id;
export const NORMAL_LAW_IDS = Object.keys(LAWS).filter((id) => !LAWS[id].forbidden);
export const FORBIDDEN_LAW_IDS = Object.keys(LAWS).filter((id) => LAWS[id].forbidden);
