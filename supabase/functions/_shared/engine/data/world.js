// DOCTRINES (run-long identity), REVENGE BOONS (loser, next combat only), TERRAINS (mutant boards).
import { NEUTRAL } from '../constants.js';
import { sitesHeld, activeOfKind, neighbors } from '../core.js';
import { enemy } from '../rules.js';
import { gainPower, grantActions, destroy, upgrade, capture, log, touch, L } from '../ops.js';

// ───────────────────────── DOCTRINES ─────────────────────────
export const DOCTRINES = {
  conquest: {
    name: 'Conquest', icon: '⚔', tagline: 'Capture. Annex. Never stop.',
    passive: 'Spoils: +1 Power every time you capture or annex an enemy structure.',
    ability: {
      id: 'assault', name: 'Assault', cost: 2, once: 'turn', target: 'none',
      desc: 'This turn, your Attacks need 1 less pressure.',
      apply(ctx, p) { ctx.C.ps[p].flags.assault = true; log(ctx, 'ASSAULT: attacks need 1 less pressure this turn', 'bonus'); },
    },
    on: {
      onCapture: (ctx, ev, o) => spoils(ctx, ev, o),
      onAnnex: (ctx, ev, o) => spoils(ctx, ev, o),
    },
  },
  engineering: {
    name: 'Engineering', icon: '♜', tagline: 'Walls are weapons.',
    passive: 'Bulwarks: your Towers count as 2 pressure when attacking.',
    ability: {
      id: 'fortify', name: 'Fortify', cost: 2, once: 'turn', target: 'own-village',
      desc: 'Raise a Village into a Tower without spending an action.',
      apply(ctx, p, k) { upgrade(ctx, k, 'tower', 'fortify'); },
    },
  },
  commerce: {
    name: 'Commerce', icon: '◈', tagline: 'Power is time.',
    passive: 'Ledger: start every combat with +2 Power. Trade Routes: 3+ active Mines → +1 Power per turn.',
    ability: {
      id: 'overtime', name: 'Overtime', cost: 3, once: 'turn', target: 'none',
      desc: '+1 Action.',
      apply(ctx, p) { grantActions(ctx, p, 1, 'Overtime'); },
    },
    on: {
      onTurnStart(ctx, ev, o) {
        if (ev.p !== o || activeOfKind(ctx.C, o, 'mine') < 3) return false;
        gainPower(ctx, o, 1, 'Trade Routes'); return true;
      },
    },
  },
  cult: {
    name: 'Cult', icon: '☉', tagline: 'Blood for the holy hills.',
    passive: 'Devotion: +1 Power per Site you hold at the start of your turn.',
    ability: {
      id: 'sacrifice', name: 'Sacrifice', cost: 0, once: 'turn', target: 'own-village-any',
      desc: 'Destroy one of your Villages → +1 Action. (Triggers destruction effects!)',
      apply(ctx, p, k) { destroy(ctx, k, 'Sacrifice'); grantActions(ctx, p, 1, 'Sacrifice'); },
    },
    on: {
      onTurnStart(ctx, ev, o) {
        if (ev.p !== o) return false;
        const n = sitesHeld(ctx.S, ctx.C, o);
        if (!n) return false;
        gainPower(ctx, o, n, 'Devotion'); return true;
      },
    },
  },
  nomad: {
    name: 'Nomad', icon: '⤳', tagline: 'Home is wherever we stop.',
    passive: 'Wanderers: your isolated structures need 1 extra turn to become Exposed, and isolated Mines keep producing.',
    ability: {
      id: 'migrate', name: 'Migrate', cost: 2, once: 'turn', target: 'jump', usesAction: true,
      desc: 'Build a Village up to 2 hexes away from your network.',
    },
  },
  parasite: {
    name: 'Parasite', icon: '☣', tagline: 'Why build what you can take?',
    passive: 'Siphon: +1 Power per turn for each enemy active Mine touching your network.',
    ability: {
      id: 'infest', name: 'Infest', cost: 3, once: 'turn', target: 'enemy-village-pressure',
      desc: 'Capture an enemy Village you pressure with 2+, ignoring Towers. No action spent.',
      apply(ctx, p, k) { capture(ctx, k, p, 'Infest'); },
    },
    on: {
      onTurnStart(ctx, ev, o) {
        if (ev.p !== o) return false;
        const C = ctx.C;
        let n = 0;
        for (const k of C.order) {
          const s = C.cells[k].s;
          if (!s || s.o !== enemy(o) || s.k !== 'mine' || s.iso) continue;
          if (neighbors(C, k).some((nb) => { const x = C.cells[nb].s; return x && x.o === o && !x.iso; })) n++;
        }
        if (!n) return false;
        gainPower(ctx, o, n, 'Siphon'); return true;
      },
    },
  },
};
function spoils(ctx, ev, o) {
  if (ev.by !== o || ev.from !== enemy(o)) return false;
  gainPower(ctx, o, 1, 'Spoils'); return true;
}

// ───────────────────────── REVENGE BOONS (loser) ─────────────────────────
export const BOONS = {
  ambush: { name: 'Ambush', icon: '⚡', desc: '+2 Actions on your first turn next combat.' },
  bulwark: { name: 'Bulwark', icon: '♜', desc: 'Next combat, your starting Villages are Towers.' },
  war_chest: { name: 'War Chest', icon: '◈', desc: 'Start next combat with +4 Power.' },
  forward_base: { name: 'Forward Base', icon: '⚑', desc: 'Start next combat with an extra Village pushed toward the center.' },
  martial_law: { name: 'Martial Law', icon: '✊', desc: 'Next combat, your Attacks need 1 less pressure.' },
  sabotage: { name: 'Sabotage', icon: '✂', desc: 'Your opponent starts next combat with one fewer Village.' },
  scout: { name: 'Scout', icon: '⤳', desc: 'Next combat: once, build a Village 2 hexes away from your network.',
    ability: { id: 'scout', name: 'Scout Jump', cost: 0, once: 'combat', target: 'jump', usesAction: true } },
};

// ───────────────────────── TERRAINS ─────────────────────────
const VOLCANO_ORDER = [['1,0', '-1,0'], ['0,1', '0,-1'], ['1,-1', '-1,1'], ['1,1', '-1,-1'], ['2,0', '-2,0']];

export const TERRAINS = {
  normal: { name: 'Heartland', icon: '⬡', desc: 'Three Sites across the middle. Pure strategy.' },
  river: {
    name: 'River', icon: '≈', desc: 'A river splits the world. The three Sites are the only fords.',
    build(C) {
      for (const k of C.order) {
        const [q, r] = k.split(',').map(Number);
        const v = 2 * r + q;
        if (v === 1 || v === -1) C.cells[k].t = 'water';
      }
    },
  },
  volcano: {
    name: 'Volcano', icon: '🜂', desc: 'From round 3, lava devours two hexes around the central Site every 2 rounds. Watch the warnings.',
    on: {
      onRoundEnd(ctx) {
        const C = ctx.C;
        const pair = volcanoPairFor(C.round);
        if (!pair) return false;
        for (const k of pair) {
          const cell = C.cells[k];
          if (!cell) continue;
          if (cell.s) destroy(ctx, k, 'Lava');
          cell.t = 'lava'; delete cell.site; touch(ctx, k);
        }
        C.sites = C.sites.filter((k) => C.cells[k].t !== 'lava');
        log(ctx, `ERUPTION: lava swallows ${pair.map(L).join(' & ')}`, 'danger');
        return true;
      },
    },
    warn(C) { return upcomingVolcano(C); },
  },
  abyss: {
    name: 'Abyss', icon: '◯', desc: 'The center is gone. Only two flank Sites remain. Fight around the void.',
    build(C) {
      for (const k of ['0,0', '1,0', '-1,0', '0,1', '0,-1', '1,-1', '-1,1']) { C.cells[k].t = 'void'; delete C.cells[k].site; }
      C.sites = ['-2,1', '2,-1'];
    },
  },
  fractured: {
    name: 'Fractured World', icon: '⌇', desc: 'Chasms split the world into islands joined by 2 narrow bridges each side.',
    build(C) {
      for (const k of ['-2,2', '-3,3', '-1,2', '1,1', '3,0', '2,-2', '3,-3', '1,-2', '-1,-1', '-3,0']) C.cells[k].t = 'void';
    },
  },
  frozen: {
    name: 'Frozen World', icon: '❄', desc: 'Ice hexes do NOT relay your network on odd rounds. Connections flicker.',
    build(C) {
      for (const k of ['1,1', '-1,-1', '2,0', '-2,0', '-1,2', '1,-2']) C.cells[k].t = 'ice';
    },
  },
  meteor: {
    name: 'Meteor', icon: '☄', desc: 'At the end of round 4 a meteor strikes the center: whatever stands there dies, and it becomes a STAR Site worth 2.',
    on: {
      onRoundEnd(ctx) {
        const C = ctx.C;
        if (C.round !== 4) return false;
        const k = '0,0';
        if (C.cells[k].s) destroy(ctx, k, 'Meteor');
        C.cells[k].star = 1; C.cells[k].site = 1;
        if (!C.sites.includes(k)) C.sites.push(k);
        touch(ctx, k);
        log(ctx, 'METEOR IMPACT: the center becomes a STAR Site (2 Prestige)', 'danger');
        return true;
      },
    },
    warn(C) { return C.round <= 4 ? { round: 4, keys: ['0,0'], text: `Meteor strikes at end of round 4` } : null; },
  },
};
export function volcanoPairFor(round) {
  if (round < 3 || round % 2 === 0) return null;
  return VOLCANO_ORDER[(round - 3) / 2] || null;
}
function upcomingVolcano(C) {
  for (let r = C.round; r < C.round + 3; r++) {
    const p = volcanoPairFor(r);
    if (p) return { round: r, keys: p, text: `Eruption at end of round ${r}` };
  }
  return null;
}

for (const o of [DOCTRINES, BOONS, TERRAINS]) for (const [id, d] of Object.entries(o)) d.id = id;
export const DOCTRINE_IDS = Object.keys(DOCTRINES);
export const BOON_IDS = Object.keys(BOONS);
export const MUTANT_TERRAINS = ['river', 'volcano', 'abyss', 'fractured', 'frozen', 'meteor'];
export { NEUTRAL };
