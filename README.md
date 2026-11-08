# EMPIRE LOOP

*A deterministic territory roguelite where players progressively rewrite the laws of the board.*

Jeu de stratégie roguelite **compétitif 1v1 en ligne**. Les deux joueurs partagent la même route, les mêmes Lois et la même Corruption, mais se battent pour le même plateau hexagonal. Ça commence comme un petit jeu de territoire, et 30 minutes plus tard les règles sont pétées à cause de vos propres votes.

- Frontend : HTML5 + CSS + JavaScript vanilla (modules ES), **aucune étape de build obligatoire**.
- Backend : **Supabase** (auth anonyme, Postgres, Realtime, Presence, RLS, Edge Function autoritaire).
- Moteur de règles **100 % déterministe**, partagé entre navigateur, tests et serveur.

---

## 1. Jouer tout de suite, sans backend (mode local)

```bash
npm start
```

Ouvre <http://localhost:5173>. Sans configuration Supabase, le jeu passe en **mode local** :

- **Deux onglets du même navigateur** = deux joueurs (chaque onglet a sa propre identité, qui survit au refresh). Crée une partie dans l'onglet A, ouvre le lien d'invitation dans l'onglet B.
- **Hotseat** : bouton « Hotseat · 1 screen » sur l'accueil pour jouer à deux sur le même écran.

Le mode local utilise **exactement le même code d'autorité** que le serveur (validation, versions, déduplication), avec `localStorage` + `BroadcastChannel` + Web Locks.

> Pour jouer avec un ami sur un **autre ordinateur**, il faut Supabase (étapes ci-dessous, environ 10 minutes).

---

## 2. Créer le projet Supabase

1. Va sur <https://supabase.com> → **New project**. Note le *Project ref* (ex. `abcdxyz`), visible dans l'URL du dashboard.
2. **Authentication → Sign In / Providers → Anonymous sign-ins → Enable.** (Obligatoire : chaque navigateur reçoit un joueur anonyme persistant.)
3. Installe le CLI Supabase : <https://supabase.com/docs/guides/cli> (`npm i -g supabase`, `brew install supabase/tap/supabase` ou `scoop install supabase`).
4. Depuis la racine de ce repo :

```bash
supabase login
```

```bash
supabase link --project-ref TON_PROJECT_REF
```

```bash
supabase db push
```

```bash
supabase functions deploy empire
```

`db push` crée les tables `rooms`, `room_actions` et `match_stats`, les politiques RLS et la publication Realtime. `functions deploy` publie le serveur de jeu autoritaire (`supabase/functions/empire`).

*(Alternative sans CLI pour la base : copie le contenu de `supabase/migrations/20261108000000_empire_loop.sql` dans **SQL Editor → Run**. L'Edge Function, elle, se déploie avec le CLI.)*

---

## 3. Variables à ajouter

Dans le dashboard Supabase : **Project Settings → API**.

| Variable | Où | Valeur |
|---|---|---|
| `SUPABASE_URL` | frontend (`.env` ou variables d'env de l'hébergeur) | `https://TON_PROJECT_REF.supabase.co` |
| `SUPABASE_ANON_KEY` | frontend | la clé **anon / public** |
| `EMPIRE_ALLOW_DEBUG` | Edge Function, optionnel | `true` pour autoriser les cheats debug en ligne |

```bash
cp .env.example .env
```

Remplis `.env`, puis génère `env.js` (le fichier que lit le navigateur) :

```bash
npm run build-env
```

**Aucun secret n'est publié.** La clé anon est publique par conception (protégée par la RLS). La `service_role` n'existe que dans l'Edge Function, injectée automatiquement par Supabase. `build-env` refuse d'écrire une clé `service_role`. Pour le debug en ligne :

```bash
supabase secrets set EMPIRE_ALLOW_DEBUG=true
```

---

## 4. Lancer localement (en mode en ligne)

```bash
npm run build-env
```

```bash
npm start
```

Le badge en bas de l'accueil affiche **● ONLINE** quand Supabase est configuré. `?local=1` dans l'URL force le mode local.

---

## 5. Déployer le frontend

Le frontend est statique. Commande de build : `node scripts/build-env.mjs`. Dossier publié : `.` (la racine).

- **Vercel** : importe le repo. `vercel.json` est fourni. Ajoute `SUPABASE_URL` et `SUPABASE_ANON_KEY` dans *Environment Variables*.
- **Netlify** : importe le repo. `netlify.toml` est fourni. Ajoute les deux variables dans *Site settings → Environment variables*.
- **Cloudflare Pages** : Build command `node scripts/build-env.mjs`, output directory `/`. Ajoute les deux variables.
- **GitHub Pages** : pas de build. Lance `npm run build-env` en local, commit `env.js`, puis active Pages sur la branche.

Supabase reste le backend. Rien d'autre à héberger.

---

## 6. Lancer deux navigateurs et créer une partie

1. **Navigateur A** (ex. Chrome) : ouvre le site, entre un nom, clique **CREATE GAME**.
2. Tu obtiens `ROOM CODE: K7HF2`. Clique **COPY INVITE LINK** (`https://ton-site/?room=K7HF2`) et envoie-le.

> Pour tester seul en ligne : utilise **deux navigateurs différents** (ou une fenêtre privée), car une même session de navigateur = un même joueur anonyme. Autre option : ajoute `&profile=b` à l'URL du 2ᵉ onglet pour lui donner une identité séparée.

## 7. Rejoindre avec le code

3. **Navigateur B** : ouvre le lien (le code est pré-rempli) ou tape `K7HF2` dans **ENTER ROOM CODE** → **JOIN**.
4. Les deux joueurs apparaissent dans le lobby (Connected / Ready). Chacun choisit sa **Doctrine**.
5. Les deux cliquent **READY** → compte à rebours **3 · 2 · 1** → combat.
6. Rafraîchis n'importe quel onglet à n'importe quel moment : tu retrouves ta salle, ton slot, ton run, le plateau, les Lois et les Reliques.

---

## Règles en 90 secondes

1. **Ton empire est un réseau.** Tout ce qui est relié à ta **Capitale** est ACTIF. Ce qui est coupé est ISOLÉ (✕ rouge) : il ne produit plus et ne protège plus.
2. **1 action par tour** : construire un **Village** à côté de ton réseau actif, ou améliorer un Village en **Tour** (protège les cases adjacentes) ou en **Mine** (+1 ⚡ Power par tour).
3. **Attaque** une structure ennemie touchée par **2** de tes structures actives (3 pour une Tour). Elle devient tienne.
4. **Coupe** le réseau adverse. Le secteur isolé devient EXPOSÉ après le tour de son propriétaire. Construis à côté pour l'**annexer**.
5. **Objectifs** : Domination (Sites ★), Siege, Ascendancy. Une Capitale sans voisin allié à la fin du tour de son propriétaire tombe.
6. Après chaque combat : le **gagnant** prend une Relique, le **perdant** un Revenge Boon, et vous **votez une Loi** qui réécrit le monde. En cas de désaccord, c'est le perdant qui tranche.
7. Les Lois puissantes ajoutent de la **Corruption** : terrains mutants, ruines, malédiction de l'usurpateur, Doom Pulse, effondrement. 5 combats (ou 3 en run courte). Le combat final vaut double.

Survole une case pour voir **l'aperçu déterministe** de ton coup : captures, isolations, `CHAIN xN`.

---

## Contenu

| | Nombre | Où |
|---|---|---|
| Lois | 26 normales + 8 interdites | `src/engine/data/laws.js` |
| Reliques | 22 | `src/engine/data/relics.js` |
| Doctrines | 6 (Conquest, Engineering, Commerce, Cult, Nomad, Parasite) | `src/engine/data/world.js` |
| Revenge Boons | 7 | `src/engine/data/world.js` |
| Terrains | Heartland + 6 mutants (River, Volcano, Abyss, Fractured, Frozen, Meteor) | `src/engine/data/world.js` |
| Objectifs | Domination, Siege, Ascendancy (+ Total War) | `src/engine/combat.js` |
| Nœuds de route | Battle, Elite, Shrine, Market, Event, Law, Anomaly, Boss | `src/engine/run.js` |
| Événements | Civil War, The Prophet, Peace Treaty, The Machine, Mercenaries, The Cartographer | `src/engine/run.js` |
| Paliers de Corruption | 5 | `src/engine/data/corruption.js` |

---

## Architecture

```
index.html            page unique
env.js                config publique (générée par npm run build-env)
styles/main.css       direction artistique (dark medieval × premium board game)
src/
  main.js             contrôleur client : écrans, input, lecture des combos, sons, debug
  engine/             MOTEUR DÉTERMINISTE (navigateur + tests + serveur)
    hex.js            coordonnées axiales q,r
    core.js           computeConnectedNetwork(), pression, protection, siège
    effects.js        effectRegistry → triggerEngine → resolveEffectQueue()
    ops.js            opérations primitives (journal + étapes d'animation + événements)
    combat.js         actions, validation, tours, victoire, aperçu
    run.js            carte du run, récompenses, événements, corruption
    authority.js      LE point d'entrée serveur : applyCommand(state, playerId, cmd, now)
    data/             Lois, Reliques, Doctrines, Boons, Terrains, Corruption (data-driven)
  net/local.js        transport local (localStorage + BroadcastChannel + Web Locks)
  net/supabase.js     transport en ligne (auth anonyme, Edge Function, Realtime, Presence)
  ui/                 plateau SVG, écrans, sons WebAudio, analytics locales
supabase/
  migrations/         schéma + RLS + realtime
  functions/empire/   serveur autoritaire (Deno) — optimistic concurrency sur rooms.version
  functions/_shared/engine/   copie du moteur (npm run sync-engine)
tests/                node:test — 103 tests
scripts/              serve, build-env, sync-engine, simulate (fuzz)
```

**Autorité serveur.** Chaque commande passe par `authority.applyCommand`, qui vérifie l'appartenance à la salle, le tour, la légalité de l'action, `stateVersion` et les `actionId` dupliqués, puis incrémente `stateVersion`. L'Edge Function écrit avec `UPDATE … WHERE version = v` et réessaie en cas de conflit. Un clic répété, une double action ou une course entre deux clients ne peuvent pas désynchroniser la partie.

**Événements.** `onTurnStart`, `onTurnEnd`, `onBuild`, `onUpgrade`, `onNetworkCut`, `onIsolation`, `onReconnect`, `onNetworkRestored`, `onAnnex`, `onDestroy`, `onCapture`, `onNeutralize`, `onMineProduce`, `onRoundEnd`, `onCombatStart`, `onCombatEnd`. Les Lois, Reliques, Doctrines, Terrains et la Corruption s'y abonnent. Les réactions passent par une file FIFO déterministe, avec un garde-fou `MAX_CHAIN_DEPTH = 30` et 400 événements maximum par action : l'interruption est propre et journalisée.

**Déterminisme.** Aucun dé sur le plateau. Le hasard (offres de Lois, Reliques, événements, terrains) dérive de `runSeed` (mulberry32 + hash). Même seed + mêmes entrées = état identique, vérifié par test.

---

## Tests

```bash
npm test
```

103 tests : réseau (simple, branche, coupure, reconnexion, sources multiples, Open Borders, Ley Lines, Frozen), actions (valide, mauvaise case, mauvais joueur, mauvais tour, action dupliquée, version obsolète, compte à rebours, timer), isolation (secteur simple ou multiple, Tour, Capitale, exposition, annexion), **chaque Loi**, **chaque Relique**, chaque Doctrine, combos (dont le scénario « Xavier » du cahier des charges), garde anti-boucle, flux en ligne complet (create → join → full → ready → battle → reward → map → node → final → rematch), RNG, déterminisme et synchronisation de la copie du moteur côté serveur.

Fuzz : runs complets joués par deux IA aléatoires via l'autorité.

```bash
node scripts/simulate.mjs 50
```

Après toute modification du moteur :

```bash
npm run sync-engine
```

---

## Mode debug

Ajoute `?debug=1` à l'URL (et `&seed=xyz` pour fixer la seed) **avant de créer la partie**. Le panneau permet de changer de joueur actif, ajouter du Power ou des actions, ajouter une Loi ou une Relique, monter la Corruption, gagner immédiatement, reset le combat (au choix du terrain), sauter le compte à rebours, et afficher les coordonnées hex, le réseau et le state JSON. Il affiche aussi les analytics locales. En ligne, les cheats ne marchent que si `EMPIRE_ALLOW_DEBUG=true`.

## Analytics

Par combat : durée, actions par joueur, captures, territoires isolés, Lois, Reliques, vainqueur, chaîne maximale, Power généré, tours, corruption. Stockées dans `localStorage` (`empireloop.analytics.combats`). Côté serveur, chaque run terminé est inséré dans `match_stats`.
