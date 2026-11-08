// RELICS — personal artifacts that let their OWNER cheat the laws of the world.
// Handler signature: (ctx, event, owner) → truthy if it did something.
import { neighbors, structAt } from '../core.js';
import { enemy } from '../rules.js';
import { gainPower, grantActions, grantFreeBuild, destroy, upgrade, neutralize, log, pname, touch } from '../ops.js';

const lost = (ev, owner) => ev.from === owner;

export const RELICS = {
  crown_of_conquest: {
    name: 'Crown of Conquest', rarity: 'epic', icon: '♛',
    desc: 'Take 3 structures (capture or annex) in a single turn → +1 Action. Rejoue.',
    on: {
      onCapture: (ctx, ev, o) => crown(ctx, ev, o),
      onAnnex: (ctx, ev, o) => crown(ctx, ev, o),
    },
  },
  impossible_architect: {
    name: 'Impossible Architect', rarity: 'rare', icon: '⌂',
    desc: 'You may upgrade a Mine into a FORTIFIED MINE: it keeps producing AND protects like a Tower.',
  },
  royal_road: {
    name: 'Royal Road', rarity: 'common', icon: '⤳',
    desc: 'Once per combat: build a Village up to 2 hexes away from your active network.',
    ability: { id: 'royal_road', name: 'Royal Road', cost: 0, once: 'combat', target: 'jump', usesAction: true },
  },
  blood_of_kings: {
    name: 'Blood of Kings', rarity: 'epic', icon: '🩸',
    desc: 'Each structure you lose gives a charge. At 5 charges, your next annexation swallows the ENTIRE isolated sector.',
    on: {
      onCapture: (ctx, ev, o) => charge(ctx, ev, o),
      onAnnex: (ctx, ev, o) => charge(ctx, ev, o),
      onNeutralize: (ctx, ev, o) => charge(ctx, ev, o),
      onDestroy: (ctx, ev, o) => charge(ctx, ev, o),
    },
  },
  titan_heart: {
    name: 'Titan Heart', rarity: 'epic', icon: '♥',
    desc: 'Your Capital spans 3 hexes: the Villages next to it become WARDS (network sources, 3 pressure to attack). Losing a Ward costs 3 Prestige.',
    on: {
      onCombatStart(ctx, ev, o) {
        const C = ctx.C;
        let n = 0;
        for (const k of C.order) {
          const s = C.cells[k].s;
          if (!s || s.o !== o || s.k !== 'capital') continue;
          for (const nb of neighbors(C, k)) {
            const ns = C.cells[nb].s;
            if (ns && ns.o === o && ns.k === 'village') { ns.ward = true; touch(ctx, nb); n++; }
          }
        }
        return n > 0;
      },
      onCapture(ctx, ev, o) {
        if (ev.from !== o || !ev.ward) return false;
        const ps = ctx.C.ps[o];
        ps.prestige = Math.max(0, ps.prestige - 3);
        log(ctx, `TITAN HEART wounded: ${pname(ctx.S, o)} −3 Prestige`, 'danger');
        return true;
      },
    },
  },
  blood_engine: {
    name: 'Blood Engine', rarity: 'rare', icon: '⚙',
    desc: 'During your turn, every structure that becomes Neutral or is destroyed (anyone\'s) gives you 1 Power.',
    on: {
      onNeutralize: (ctx, ev, o) => engine(ctx, o),
      onDestroy: (ctx, ev, o) => engine(ctx, o),
    },
  },
  chain_of_ruin: {
    name: 'Chain of Ruin', rarity: 'legendary', icon: '⛓',
    desc: 'During your turn, every structure that becomes Neutral destroys one adjacent enemy structure.',
    on: {
      onNeutralize(ctx, ev, o) {
        const C = ctx.C;
        if (C.active !== o) return false;
        for (const nb of neighbors(C, ev.k)) {
          const s = C.cells[nb].s;
          if (s && s.o === enemy(o) && s.k !== 'capital') return destroy(ctx, nb, 'Chain of Ruin');
        }
        return false;
      },
    },
  },
  spoils_of_war: {
    name: 'Spoils of War', rarity: 'rare', icon: '⚔',
    desc: 'During your turn, every ENEMY structure destroyed gives you a Free Build.',
    on: {
      onDestroy(ctx, ev, o) {
        if (ctx.C.active !== o || ev.from !== enemy(o)) return false;
        grantFreeBuild(ctx, o, 1, 'Spoils of War'); return true;
      },
    },
  },
  obsidian_towers: {
    name: 'Obsidian Towers', rarity: 'common', icon: '♜',
    desc: 'Your Towers protect 1 hex farther.',
  },
  siege_engines: {
    name: 'Siege Engines', rarity: 'rare', icon: '☄',
    desc: 'Once per turn, one Attack ignores Tower protection.',
  },
  merchants_seal: {
    name: "Merchant's Seal", rarity: 'common', icon: '◈',
    desc: 'Your Mines produce 2 Power instead of 1.',
  },
  hydra: {
    name: 'Hydra', rarity: 'rare', icon: '🐍',
    desc: 'Each of your Villages captured or destroyed grows back as a Free Build for your next turn.',
    on: {
      onCapture: (ctx, ev, o) => hydra(ctx, ev, o),
      onDestroy: (ctx, ev, o) => hydra(ctx, ev, o),
    },
  },
  long_roots: {
    name: 'Long Roots', rarity: 'common', icon: '⸙',
    desc: 'Your isolated structures stay safe 1 extra turn before becoming Exposed.',
  },
  grave_bell: {
    name: 'Grave Bell', rarity: 'common', icon: '🔔',
    desc: 'Each time ANY structure becomes Isolated, gain 1 Power.',
    on: { onIsolation(ctx, ev, o) { gainPower(ctx, o, 1, 'Grave Bell'); return true; } },
  },
  midas_touch: {
    name: 'Midas Touch', rarity: 'rare', icon: '✦',
    desc: 'Villages you annex turn into Mines.',
  },
  wardens_key: {
    name: "Warden's Key", rarity: 'common', icon: '⚿',
    desc: 'Your structures standing on Sites cannot be attacked.',
  },
  twin_spires: {
    name: 'Twin Spires', rarity: 'common', icon: '⩘',
    desc: 'When you raise a Tower, one adjacent Village of yours also becomes a Tower.',
    on: {
      onUpgrade(ctx, ev, o) {
        if (ev.by !== o || ev.to !== 'tower' || ev.cause === 'twin') return false;
        for (const nb of neighbors(ctx.C, ev.k)) {
          const s = ctx.C.cells[nb].s;
          if (s && s.o === o && s.k === 'village') { upgrade(ctx, nb, 'tower', 'twin'); return true; }
        }
        return false;
      },
    },
  },
  plague_cart: {
    name: 'Plague Cart', rarity: 'rare', icon: '☣',
    desc: 'Once per combat (2 Power, free): an enemy Village next to your network becomes Neutral.',
    ability: {
      id: 'plague_cart', name: 'Plague Cart', cost: 2, once: 'combat', target: 'enemy-village-adjacent',
      apply(ctx, p, k) { neutralize(ctx, k, 'Plague Cart'); },
    },
  },
  resonator: {
    name: 'Resonator', rarity: 'epic', icon: '◎',
    desc: 'Every 3rd Law trigger within a single chain on your turn → +1 Action.',
  },
  thiefs_glove: {
    name: "Thief's Glove", rarity: 'common', icon: '✋',
    desc: 'Capturing an enemy Mine steals 2 Power from them.',
    on: {
      onCapture(ctx, ev, o) {
        if (ev.by !== o || ev.kind !== 'mine') return false;
        const e = enemy(o);
        const n = Math.min(2, ctx.C.ps[e].power);
        if (!n) return false;
        gainPower(ctx, e, -n); gainPower(ctx, o, n, "Thief's Glove"); return true;
      },
    },
  },
  iron_crown: {
    name: 'Iron Crown', rarity: 'common', icon: '♔',
    desc: '+1 Action on your first turn of every combat.',
  },
  hearthstone: {
    name: 'Hearthstone', rarity: 'common', icon: '♨',
    desc: 'Your first Village each turn built next to your Capital is free.',
  },
};

function crown(ctx, ev, o) {
  const C = ctx.C;
  if (ev.by !== o || C.active !== o) return false;
  const ps = C.ps[o];
  if (ps.flags.crown) return false;
  if (ps.takenThisTurn < 3) { log(ctx, `Crown of Conquest: ${ps.takenThisTurn}/3`, 'relic'); return false; }
  ps.flags.crown = true;
  log(ctx, 'Crown of Conquest: 3/3', 'relic');
  grantActions(ctx, o, 1, 'Crown of Conquest');
  return true;
}
function charge(ctx, ev, o) {
  if (!lost(ev, o)) return false;
  const rp = ctx.S.run.players[o];
  if (rp.bloodCharges >= 5) return false;
  rp.bloodCharges++;
  log(ctx, `Blood of Kings: ${rp.bloodCharges}/5`, 'relic');
  return rp.bloodCharges === 5;
}
function engine(ctx, o) {
  if (ctx.C.active !== o) return false;
  gainPower(ctx, o, 1, 'Blood Engine'); return true;
}
function hydra(ctx, ev, o) {
  if (ev.from !== o || ev.kind !== 'village') return false;
  grantFreeBuild(ctx, o, 1, 'Hydra'); return true;
}

for (const [id, d] of Object.entries(RELICS)) d.id = id;
export const RELIC_IDS = Object.keys(RELICS);
