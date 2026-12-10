# Babel — design document

A deterministic language-spread strategy sim. Plague Inc.'s loop, with language
as the pathogen — but no single cure, and a world of rival tongues all simulated
at once.

## One line

Seed a tongue into a world of rivals, race the ecology across a map of places
and contact routes, and watch isoglosses move — until one tongue covers the
world, absorbs its rivals, or is displaced to silence.

## The differentiator: an ecology, not a cure bar

Plague Inc.'s biggest simplification is the single cure bar racing your spread.
Babel replaces it with **several languages simulated at once**, each an agent
with its own geography, lexicon, strength and drift. Two contact dynamics fall
out, and they are the real ones:

- **Identical rival → Red Queen.** When a competing tongue is identical to
  yours, standing still loses; you must keep changing to stay the fitter form.
  Frequency-dependent, an arms race. The player feels it as "I have to keep
  evolving or it catches me."
- **Different rival → niche competition.** Rivals occupy different registers and
  geographies; they do not fight for the same speakers head-on, they fight for
  prestige and reach. Coexistence by specialization, competition for standing.

So the world is not "you vs a cure." It is an ecology where every tongue is an
agent, and you can watch rivals rise, collide, fuse and fall independently. That
is the observatory pleasure living inside the campaign.

## Geography seeds language

The seed is not arbitrary; it is **caused**. A tongue's lexicon, phonological
conservatism and starting strength are derived from where it was born:

- The north / arctic coast gets ice, frost, seal and sea words.
- The crossroads gets market, road, stranger, toll — borrow-heavy, prestige-soaked.
- The mountain pass gets stone, crest, scree, spring.
- The isolated reach keeps archaic, conservative speech and drifts slowly.

The engine **generates caused vocabularies** from environment, climate, economy
and contact — it never pastes a stereotype. (The "words for snow" example is the
tired version of a true principle; derived lexicons never read as the cliché.)
Geography also sets **competition style**: coast-vs-mountain rivals fight along
different axes than two tongues from the same terrain. And it sets starting
strength — a tongue rooted in a dense, well-connected, resource-rich place starts
with more speakers and more spread capacity.

The payoff is legibility: read a tongue's words and you can tell where it came
from, before you inspect it. That is the "inspect and see why" pleasure, earned.

## Deep language: lexicon, grammar, intelligibility

The third pass made tongues more than word lists. Two structures sit behind
every lexicon, both seeded by geography and both inspectable:

- **The lexicon is rich.** Every word carries a **semantic field** (sea, stone,
  market, kin, sky…) and an **etymology** — native, borrowed from a named tongue
  at a named turn. Fields have strengths: a tongue lives deeply in the fields its
  geography gave it. Borrowing deepens the field a word came from, so contact
  leaves a trace you can read off the ledger, not just a longer list.
- **Grammar is structural.** Every tongue has a grammar profile — word order,
  inflection type, gender, number and case systems, agglutination — derived from
  the same geography as the lexicon (isolated and harsh terrain seeds heavier
  inflection and case; contact seeds lighter structure). Rivals feel genuinely
  alien because their skeleton differs, not just their vocabulary. Isolated
  fringes drift **structurally** as well as lexically: a dialect can end up
  speaking a different grammar from its core.
- **Mutual intelligibility gates the ecology.** Uptake is measured as
  ½ cognate overlap + ½ (1 − grammar distance). A tongue takes root more easily
  where it is intelligible with the local dominant tongue, and is resisted where
  it is alien. Two intelligible tongues fuse into a creole more readily; two
  alien ones struggle. Creoles blend both parents' lexicons, fields **and**
  grammars, leaning pidgin-simple. Branching rivals inherit and drift their
  parent's grammar.

The result is that spread is not only a numbers game — it is a *fit* game. A
tongue built for the crossroads spreads along trade routes into kin; one built
for the ice resists the mountain's grammar even when its speakers arrive.
`whycontact` reports the intelligibility and cognate count against every other
tongue, so the fit is as explainable as the uptake.

## Dialects and overextension: the strategy core

This is the mechanic that makes it a *strategy* game rather than a diffusion
toy. The feedback loop:

1. **Spread wide** → your tongue reaches many places, gaining reach and
   strongholds.
2. **Fringes drift** → places far from your core and weakly connected diverge
   phonologically; they become dialects.
3. **Overextension costs** → the fraction of your places that are fringe cuts
   your salience (the cohesion penalty). Reach and value are in tension.
4. **Overextension births rivals** → given enough isolation and drift, a dialect
   breaks away as an independent tongue. Your own expansion seeds your
   competitors.

The player's real decision every turn: push wide for reach and dominance, or
stay compact and keep value high — knowing every dialectal fringe you gain is a
small bet that it stays yours, or a slow bet that it becomes something else.
Your win condition is in tension with your expansion. That is the deeper Plague
instinct, and it is where the game stops being a clone.

## The engine is the project

The engine is mode-agnostic: it does not care whether you steer or watch. It
simulates the ecology either way. So "game vs simulation" is a thin layer of
*how much agency you expose*, not two builds. Babel ships as a **game first**,
because the overextension, dialect and rival mechanics only bite when a player
is making tradeoffs — they are design-tested by play. The observatory (a pure
seeded run you watch without knobs) is a free downstream: the engine already
simulates everything, so stripping the knobs gives you the sim almost free.

Build the engine once; the framing is a choice of controls you can make late.

## Two interfaces, one engine

The engine does not know or care how it is played. Two thin skins sit over it,
and neither contains game logic:

- **The CLI** (`src/cli/`) — a REPL that renders the ledger as ANSI text. The map
  is a coloured grid, the legend a list of tongues, detail cards printed on
  demand. It is the command screen and the fastest way to drive the engine.
- **The web interface** (`src/server/` + `web/`) — a zero-dependency HTTP server
  serving a vanilla-JS front-end: a **title screen** (Begin / Observe / Resume /
  Load), a **rendered terrain map** — biomes interpolated from geography, an
  organic coastline, settlements on the land, trade routes between them,
  linguistic regions tinted by dominant tongue — a share-over-time chart, live
  controls with a watch mode, a legend, a news feed, and detail cards with the
  why hooks including grammar, lexical fields and borrowing traces. The map
  flashes and the HUD pulses as each turn resolves. The server holds one world
  in memory and a small JSON API mutates it; the share history the chart draws
  is recorded per turn from the same ledger.

Both read the same `GameState` and call the same `advanceTurn`, `applyUpgrade`,
`setPlayerLanguage` and explain functions. Determinism holds in both: the same
seed produces the same history whether you play it in a terminal or a browser.
Adding a third interface later means writing another skin, not another engine.

## The observatory

The same engine, no hands on the knobs. `observe [seed]` seeds a world and runs
it to a verdict while reporting the ecology each turn — which tongues are rising,
where the isoglosses are, what fused, what was absorbed — with no salience, no
upgrades, no player. It is the pure simulation mode the engine was built to
support, and it is how you watch a seed's history unfold without steering it.
The observatory and the campaign share every line of the engine; the only
difference is whether the controls are exposed.

The web interface gives the observatory its natural face: a **share-over-time
chart** plots one line per tongue against the turn, so the whole ecology — rises,
fractures, creoles (dashed), falls — is visible at a glance as it happens. The
chart is driven by the same per-turn share ledger the engine already keeps; the
browser is just a window onto it.

## Mechanics

### Turn resolution (one generation)

0. **The player's footing.** The player's tongue stands at the crossroads and
   carries a small permanent spread and grip edge that rivals do not, so an
   un-upgraded first run is not instantly eroded. Upgrades stack on top of this
   footing; it is a floor, not a ceiling.
1. **Rival AI.** Rivals act on their own economy and their own read of the
   board. Each rival earns salience like the player does — at a fraction of the
   player's rate, and only from turn 5, so the early game is breathing room —
   and spends it on its own tiers of sound, form and meaning, paced by
   generations so a rich tongue cannot buy its whole profile in the first
   generations. It commits to a **stance** for a few turns at a time: a thin
   tongue **expands** (pushes the frontier, with a pull bonus on places adjacent
   to what it holds); a tongue that has lost ground or grown overextended
   **consolidates** (grips its strongholds, with a pull bonus at home); an
   established tongue sharing ground with a stronger, intelligible neighbour
   **borrows** (leans in, invests in meaning, lifts words from it); otherwise it
   **compete**. Hard triggers — lost ground, deep overextension — override the
   commitment clock; soft changes wait it out. Commitment is what makes them
   read as opponents rather than weather. Their agendas are legible: in the
   news, in `inspect`, in the legend, on the web detail card.
2. **Pull.** Each place draws speakers from its neighbours, per tongue. Pull is
   **sublinear in speakers** (diminishing returns on dominance) but carries
   **momentum** — every stronghold a tongue holds lifts its pull, so a tongue
   already ahead tends to stay ahead. The arms race, made explicit.
3. **Diffuse, compete, drain.** Incoming pull lands even where a tongue is not
   yet present — that is how it takes root in a new place. Uptake is gated by
   **mutual intelligibility**: spread lands more readily where the tongue is
   intelligible with the place's dominant tongue, and is resisted where it is
   alien. Outflow scales with connectivity: well-connected places lose speakers
   fast, isolated ones hold onto them so drift can take root. Locations are
   capacity-capped by population.
4. **Fuse.** Where two tongues both hold ground (each at a quarter or more of
   the place), they can fuse into a **creole** — a new tongue blending both
   lexicons, fields, biases **and grammars**, born from the speakers of both.
   The more intelligible the two tongues are to one another, the more readily
   they fuse. Fusion is gated until the ecology has settled (no creoles before
   turn 4), so the early game is pure competition, not fusion steal. Fusion is a
   path to victory that is not absorption.
5. **Borrow.** A tongue that invests in Meaning lifts words from rivals it shares
   ground with, more readily the more intelligible they are. Each borrowed word
   keeps its field and records its etymology — the source tongue and the turn —
   and deepens the field it came from. The lexicon grows by contact, and the
   contact is inspectable.
6. **Event.** Plague, migration or conquest — a seeded shock that silences,
   carries or seizes speakers at a place. Events run on their own random stream
   so the fusion burn cannot starve them.
7. **Drift.** Isolated, weakly-connected speech diverges from its core. Drift is
   steeply concentrated in isolation, so it gathers at fringes, not everywhere.
   Fringes also drift **structurally**: word order, inflection and case can
   shift away from the core's grammar, so a distant dialect can end up speaking
   a genuinely different skeleton.
8. **Dialect → rival.** A fringe past the dialect threshold is marked; past the
   rival threshold, with enough isolation, it breaks away as an independent
   tongue that spreads on its own.
9. **Absorb.** A tongue that falls below the absorb floor is finished; its last
   speakers take the local dominant tongue.
10. **Salience.** The player's tongue earns salience from speakers, reach
    (strongholds) and cohesion (penalised by overextension), scaled by prestige.
11. **Outcome.** Win by dominance, by covering the map, or by absorption. Lose by
    displacement. A stalemate breaker lets the leading tongue decide it after 50
    turns.

### Upgrades (three branches, Plague Inc. style)

- **Sound** (phonology): faster, wider spread; more stable speech. The
  "airborne" branch — cheap, fast.
- **Form** (grammar/morphology): stronger grip against displacement, more
  cohesion (slower dialect formation), more prestige. The "grip" branch.
- **Meaning** (lexicon/semantics): more borrowing, wider geographic range, more
  prestige. The "stickiness" branch — expensive, prestige-driven.

Each branch has five tiers; cost escalates per tier. The player's tongue is
steered by bought upgrades; rivals invest on their own economy — same branches,
same cost curve, coarser steps, paced by generations — and rival-to-rival
borrowing converges the lexicon by contact, which makes creoles more plausible
as the world ages.

### Win and loss

- **Win by dominance:** most of the world speaks your tongue.
- **Win by coverage:** your isogloss holds half the map's strongholds.
- **Win by absorption:** every rival tongue is finished.
- **Lose by displacement:** your tongue is down to a handful of speakers.
- **Stalemate breaker:** after 50 turns the leading tongue takes it.

A tongue that is widespread but dominant nowhere is a lingua franca, not a
defeat — the loss condition is speaker share, not strongholds alone.

## Determinism

Same seed, same universe, same history. World generation runs off the master
seed; the per-turn RNG is derived from `(seed, turn)`; sub-streams are forked
per purpose. Two runs of a seed are byte-identical. The test suite checks it, and
it is the contract the whole project rests on — the same doctrine as the
civilisation simulator Babel's author already maintains, pointed at language.

## What is deliberately not here yet

- **Creole naming and polish.** Creoles are born with a blunt portmanteau name;
  a proper creole naming scheme and richer creole behaviour are deferred.
- **Cartography motion.** The terrain is now a full cartographic render —
  hillshade relief from an elevation field, smooth splined rivers with
  estuaries, noise-carved lakes, a fractal coastline with foam and offshore
  islands, elevation-banded mountains with contour lines, groved forests,
  directional dunes, pressure ridges and melt ponds, ocean currents, and worn
  roads baked along the static contact network. Isoglosses are traced as
  oriented boundary dashes over faint region tints, and routes are curved and
  styled per contact type (trade, migration, marriage, conquest, religion).
  Still pending: animation beyond the turn flash — drifting cloud, moving
  water, isoglosses that breathe as they shift — and hand-drawn rather than
  purely procedural relief.
- **Larger worlds.** 24 places and five tongues is the tuning bed; bigger maps
  and more tongues are a constants change once balance holds.
- **Prestige as a live lever.** Prestige feeds pull and salience, but the player
  cannot yet spend directly to raise or weaponise it.
- **Multiworld / sessions.** The web server holds one world in memory; several
  concurrent worlds or saved sessions per browser is a later phase.

## The dials

Balance lives in the constants at the top of `src/core/sim.ts`: diffusion,
outflow, capacity, the sublinear pull exponent and scale, momentum per
stronghold, drift base and isolation power, the dialect and rival thresholds,
the absorb floor, the minimum turn before a dominance win, the stalemate breaker,
the player's permanent spread and grip footing, the rival stance multipliers and
focus bonuses, the rival earn fraction, the turn it starts investing from, the
stance commitment length and the generation-paced tier ceiling, the creole
fusion rate and turn gate, and the mutual-intelligibility uptake and fusion
ranges. They are the tuning bed; `src/tests/balance_probe.ts` reports no-play
vs scripted-play outcomes across a dozen seeds so a change can be felt before
it is shipped. The MVP is deliberately playable, not final.
