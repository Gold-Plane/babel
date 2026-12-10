# Babel

A deterministic language-spread strategy sim. You seed a tongue into a world of
rival languages and race the ecology: spread, compete, drift, overextend, and
watch isoglosses move across the map. It is Plague Inc.'s loop with language as
the pathogen — except there is no single cure. Several languages are simulated
at once; identical ones force you to change to win, different ones compete for
the same speakers. Geography seeds what each tongue is made of and how strong
it starts. Spread too far and your fringes drift into dialects, then into
rivals of your own.

Same seed, same universe, same history. Every visible number is a projection of
the simulation's ledger, and every "why" has a named answer.

## Quick start

Requires Node.js 18+.

```bash
npm install
npm run build
npm test          # 54-check headless suite: determinism, spread, drift, grammar, outcome
npm start         # play the CLI
npm run web       # or play in the browser — builds, then serves http://localhost:8090
```

### The web interface

`npm run web` builds and serves a full graphical interface over the same engine —
no terminal required. Open **http://localhost:8090** and you get:

- **A title screen** — Begin (with an optional seed), Observe (seed and watch the
  ecology resolve hands-off), Resume a world the server still holds, or Load a
  saved one. The ☰ Menu button returns here at any time.
- **The map** — a pixel-art terrain landmass: biomes interpolated from each
  place's geography (coast, mountain, forest, arctic, river, desert, crossroads,
  isolated reach), drawn pixel by pixel with dithered palettes, an organic
  coastline ringed by ocean, meandering rivers, mountain caps and forest texture,
  settlements sitting on the land, trade routes between them, and linguistic
  regions tinted by dominant tongue. Click any place for its card and the causes
  behind it. The map flashes as each turn resolves.
- **Share over time** — the observatory view: one line per tongue, coloured to
  match the map, plotting world speaker share against turn. Watch the ecology
  rise, fracture, fuse into creoles (dashed lines) and fall, turn by turn.
- **Controls** — Step (the primary action, Space-bound), Run, and a **▶ watch**
  mode that steps turn by turn so the ecology moves live. Three upgrade branches
  with tier pips and costs. The HUD numbers pulse as the turn advances.
- **Legend** — every tongue with its share, strongholds and a *pick* button.
- **News** — the running log, colour-coded by fusion, event, upgrade, absorption.
- **Detail cards** — click a place or a tongue for its ledger: grammar profile,
  lexical fields, borrowing traces with source and turn — and the *why* hooks
  (why here, why drift, why overextension, why this tongue, why contact).

The web interface is a skin over the engine, exactly like the CLI: the server
holds one world in memory and a small JSON API mutates it. Same seed, same
universe, same history — in the browser or the terminal. Set `PORT` to change
the port; `npm run serve` runs an already-built server.

A first session worth having:

```
new myworld 42        # seed a world (seed optional)
map                   # the world, tinted by dominant tongue
legend                # every tongue and its colour
status                # your tongue, salience, upgrades, standing
step 5                # let five generations pass
run 20                # let time flow up to 20 turns, reporting news
why Markmál Isvik32   # why does this tongue hold this place?
whydrift Markmál      # which places are pulling away?
whyover Markmál       # which fringes cost value?
whycontact Markmál    # intelligibility and cognates with every other tongue
upgrade sound         # spend salience to deepen a branch
save myworld          # keep it
```

Any name takes a partial match — `why Mark Isvik` finds Markmál at Isvik.

## How it plays

- **You are one tongue.** By default the crossroads tongue, Markmál, but `pick`
  any living tongue. You earn **salience** each turn from speakers, reach and
  cohesion, and spend it on three upgrade branches.
- **The world is an ecology.** Four or five rival tongues spread, compete and
  drift on their own. They are not a cure bar; they are agents. An identical
  rival means you must keep changing to stay the fitter form; a different rival
  means you fight for prestige and reach, not the same speakers.
- **Geography is fate.** A tongue's lexicon and strength are derived from where
  it was born — the north gets ice and sea words, the crossroads gets borrowings,
  the isolated reach keeps archaic speech. Read a tongue's words and you can tell
  where it came from. Its **grammar** is seeded the same way: word order,
  inflection, gender, number and case systems that make rivals feel genuinely
  alien, and that drift structurally on isolated fringes.
- **Words carry etymology.** Every word in a lexicon has a semantic field and an
  origin. Borrowed words remember who lent them and when — the lexicon is an
  inspectable trace of contact, not a flat list.
- **Intelligibility gates uptake.** A tongue takes root more easily where it is
  mutually intelligible with the local dominant tongue — measured as cognate
  overlap plus grammatical kinship. Alien speech is resisted; near kin spread.
  Two intelligible tongues fuse into a creole more readily than alien ones.
- **Spread has a cost.** Reach grows your strongholds, but fringes drift. Push
  too wide and **overextension** cuts your salience and births dialects — and,
  given enough isolation and drift, dialects become independent rivals. Your
  expansion seeds your competitors.
- **Rivals act — and invest.** Every rival runs its own economy: it earns
  salience, commits to a stance (expand / consolidate / compete / borrow), and
  spends on its own tiers of sound, form and meaning. A tongue that loses ground
  digs in; a thin one pushes the frontier; an established one leans on a
  stronger, intelligible neighbour and borrows its words. Their agendas are
  legible — in the news, in `inspect`, in the legend — so you can read the board
  and plan around them. The ecology is inhabited, not merely diffused.
- **Tongues fuse.** Where two tongues both hold ground, they can fuse into a
  **creole** — a new tongue blending both. Fusion is a path to victory that is
  not absorption: two making something neither was.
- **Meaning borrows.** Invest in the meaning branch and your tongue lifts words
  from rivals it shares ground with. The lexicon grows by contact.
- **The world shocks.** Plague silences, migration carries, conquest seizes.
  Events rattle the ecology and give you something to react to.
- **It ends.** Win by dominance (most of the world speaks you), by covering the
  map with strongholds, or by absorbing every rival. Lose when you are displaced
  to a handful of speakers. If the ecology stalemaches, the leading tongue takes
  it after 50 turns.
- **Or just watch.** `observe` runs the same engine with no hands on the knobs —
  the pure simulation mode, the observatory the engine was built to support.

## Commands

```
world
  new <name> [seed]        seed a new world
  load <name>              load a saved world
  save [name]              save the current world
  saves                    list saved worlds

look
  map                      the world map, tinted by dominant tongue
  legend                   every tongue and its colour
  status                   turn, salience, upgrades, outcome
  news [n]                 the last n news items
  inspect <tongue>         a tongue's detail card
  place <place>            a place's detail card
  why <tongue> <place>     why this tongue has this uptake here
  whydrift <tongue>        which places are pulling away
  whyover <tongue>         which fringes cost value
  whycontact <tongue>      intelligibility and cognates with other tongues

play
  pick <tongue>            take up a tongue as your own
  upgrade <sound|form|meaning>   spend salience to deepen a branch
  step <n>                 advance n turns
  run [n]                  let time flow up to n turns or until it ends
  observe [seed] [n]       the observatory: run a seeded world with no player,
                           watching the ecology resolve on its own
  quit                     leave
```

## Architecture

The engine is the project; the CLI and the web interface are thin skins over it.

```
src/core/
  types.ts       — the ledger: locations, edges, languages, upgrades, state;
                   rich lexicons (words + entries + semantic fields) and grammar
  rng.ts         — seeded LCG; deterministic sub-streams per purpose
  geography.ts   — geography seeds lexicon, fields, grammar, strength, fit
  worldgen.ts    — map, contact network, geography-derived starting tongues
  sim.ts         — the turn: spread, compete, fuse, borrow, event, drift,
                   dialect, overextend, rival AI, win/lose; mutual
                   intelligibility gates uptake and fusion
  explain.ts     — why-at, why-drift, why-overextension, why-language, why-contact
  save.ts        — versioned JSON under saves/
src/cli/
  views.ts       — map, legend, status, news, detail cards (ANSI colour)
  main.ts        — the REPL, including the observatory mode
src/server/
  server.ts      — zero-dependency HTTP server: static web/ + JSON API over
                   one in-memory world, plus the share-over-time history
web/
  index.html     — the page, including the title screen
  globals.js     — shared state, helpers, API client
  terrain.js     — the rendered terrain landmass (cached per world)
  map.js         — settlements, trade routes, linguistic regions over terrain
  chart.js       — the share-over-time chart
  panels.js      — status, controls, legend, news
  modal.js       — place/tongue detail cards and the why hooks
  app.js         — orchestration, title screen, watch mode, event wiring
  style.css      — dark, terminal-rooted theme
src/tests/
  run_tests.ts   — 54-check headless suite
  balance_probe.ts — tuning tool: no-play vs scripted-play across seeds
```

Determinism is a contract, not a feature: the per-turn RNG is derived from
`(seed, turn)`, world generation from the master seed, and two runs of the same
seed are byte-identical. The test suite checks it.

## Status

MVP, sixth pass. The full loop plays in **two interfaces** — a CLI and a web
graphical interface over the same engine: seeded worlds, a living ecology of
rival tongues that act on their own, geography-derived lexicons **and grammar**,
mutual intelligibility gating uptake and fusion, borrowing that leaves
inspectable etymological traces, spread and competition, fusion into creoles,
world events, drift and dialects, overextension that births rivals, salience and
three upgrade branches, win and loss, explainable causes, save/load,
determinism, and a knob-free observatory (the CLI's `observe`, and the web
share-over-time chart).

The third pass deepened the languages — rich lexicons with semantic fields and
etymologies, per-tongue grammar profiles that drift structurally on fringes —
and gave the web interface a rendered terrain map and a designed game shell:
title screen, animated turn resolution, a HUD that pulses as the turn advances.
The fourth pass repainted that terrain as pixel art — a dithered, biome-true
landmass with rivers, snow-caps and forest texture — and fixed the worldgen
geography so the crossroads reads as a crossroads.

The fifth pass gave the rivals minds of their own. Every rival now earns and
spends its own salience, commits to a stance for a few turns at a time, pushes
at a chosen frontier, leans on stronger neighbours, borrows their words, and
shows its agenda in the news, the detail cards and the legend. The player's
crossroads footing was strengthened to match, and rival investment is paced by
generations so the arms race compounds without running away.

The sixth pass redrew the map. The terrain went from flat dithered biomes to a
full cartographic render — hillshade relief from an elevation field, smooth
splined rivers with estuaries, noise-carved inland lakes, a fractal coastline
with foam and offshore islands, elevation-banded mountains with contour lines,
groved forests, directional dunes, pressure ridges, melt ponds, ocean currents,
and worn roads baked along the contact network. It also fixed a long-standing
bug: the pixel hash returned only half its range, so every texture threshold
had been silently dead — tree dots, snow caps, dunes and ice cracks never drew
at all. The dynamic layer now traces isoglosses as oriented boundary dashes
over faint region tints, curves and styles each route by contact type, and
marks settlements with stronghold crowns and fringe rings.

Balance is deliberate but tunable — the constants at the top of `src/core/sim.ts`
are the dials, and `src/tests/balance_probe.ts` reports no-play vs scripted-play
outcomes across seeds. The second pass gave the player a small permanent footing
so an un-upgraded first run is not instantly eroded, calmed early rival
expansion, gated creoles until the ecology settles, and deduplicated the news
log; the third pass softened mutual-intelligibility uptake so the depth cost
only a few points of scripted share; the fifth pass re-balanced around rival
agency — scripted play still wins decisively (~t15, 50–90% share), no-play is
still punished, and the wins are bigger than before.

See `design.md` for the vision and the mechanics behind it.
