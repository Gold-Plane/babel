// Babel — the turn engine.
// Spread, compete, drift, dialect, overextend, earn, win or lose.
// Deterministic: the per-turn RNG is derived from (seed, turn), so a run replays.

import { Rng, hashString } from "./rng.js";
import { geoFit, geoDriftResistance } from "./geography.js";
import { recomputeAggregates } from "./worldgen.js";
import {
  GameState,
  Language,
  Location,
  Lexicon,
  Grammar,
  WordEntry,
  SemanticField,
  WordOrder,
  Inflection,
  GenderSystem,
  CaseSystem,
  RivalStance,
  UpgradeBranch,
  DOMINANCE_FRACTION,
  WIN_DOMINANCE,
  LOSE_FRACTION,
  ABSORB_THRESHOLD,
  MAX_TIER,
  Upgrades,
  rebuildWords,
} from "./types.js";

// --- Tunables -------------------------------------------------------------
const DIFFUSION_RATE = 0.30; // how much of the incoming pull lands as new speakers
const OUTFLOW_RATE = 0.16; // how much of a location's speakers leave each turn
const CAPACITY_FACTOR = 1.6; // a location holds up to population * this many speakers
const PULL_EXP = 0.7; // pull is sublinear in speakers — dominance has diminishing returns
const PULL_SCALE = 7; // rescales sublinear pull back to a workable magnitude
const DRIFT_BASE = 0.05; // base per-turn drift at full isolation
const DRIFT_ISOLATION_POWER = 2.2; // drift is steeply concentrated in isolation
const DIALECT_DRIFT = 0.3; // drift above this marks a fringe/dialect
const RIVAL_DRIFT = 0.65; // drift above this + isolation births an independent rival
const SPEAKERS_PER_POINT = 0.9; // salience per 1000 speakers, before modifiers
const ABSORB_FLOOR = 400; // a tongue below this many speakers is finished
const MIN_TURN = 15; // no dominance win before the ecology has settled

// --- Upgrade effects -------------------------------------------------------
// The player's tongue stands at the crossroads: it carries a small permanent
// footing (spread and grip) that rivals do not, so an un-upgraded first run is
// not instantly eroded. Upgrades stack on top of this footing.
const PLAYER_SPREAD_EDGE = 1.1;
const PLAYER_GRIP_EDGE = 1.07;

/**
 * The upgrades actually in force for a tongue: the player's bought tiers, or a
 * rival's own investments. Both feed the same modifiers — rivals invest like
 * the player does, they just do it on their own economy.
 */
function upgradesOf(lang: Language, state: GameState): Upgrades {
  return lang.id === state.playerLanguage ? state.upgrades : lang.invested;
}

function spreadMod(up: Upgrades, isPlayer: boolean): number {
  if (isPlayer) return PLAYER_SPREAD_EDGE + up.sound * 0.16 + up.meaning * 0.06;
  // Rival craft is coarser than the player's: same shape, smaller steps.
  return 1 + up.sound * 0.12 + up.meaning * 0.04;
}

function gripMod(up: Upgrades, isPlayer: boolean): number {
  if (isPlayer) return PLAYER_GRIP_EDGE + up.form * 0.14;
  return 1 + up.form * 0.1;
}

function driftMod(up: Upgrades): number {
  // Sound stabilises speech; Form coheses it; Meaning loosens it (borrowing).
  return Math.max(0.3, 1 - up.sound * 0.1 - up.form * 0.08 + up.meaning * 0.05);
}

function prestigeFactor(prestige: number): number {
  return 0.6 + prestige / 120;
}

// --- Deep language: lexicon copying, grammar distance, mutual intelligibility ---
function copyLexicon(lex: Lexicon): Lexicon {
  return {
    bias: [...lex.bias],
    words: [...lex.words],
    entries: lex.entries.map((e) => ({ ...e })),
    fields: { ...lex.fields },
  };
}

/** Normalised structural distance between two grammars, 0..1. */
function grammarDistance(a: Grammar, b: Grammar): number {
  let d = 0;
  if (a.order !== b.order) d += 0.25;
  if (a.inflection !== b.inflection) d += 0.2;
  if (a.gender !== b.gender) d += 0.15;
  if (a.number !== b.number) d += 0.15;
  if (a.case !== b.case) d += 0.15;
  d += Math.abs(a.agglutination - b.agglutination) * 0.1;
  return Math.min(1, d);
}

/**
 * Mutual intelligibility between two tongues, 0..1. Blends cognate overlap
 * (shared words) with structural closeness (grammar distance). High MI means
 * the tongues are easy to speak beside: uptake, borrowing and fusion flow more
 * easily. Low MI means they are alien to one another.
 */
export function mutualIntelligibility(a: Language, b: Language): number {
  const wa = new Set(a.lexicon.words);
  const wb = new Set(b.lexicon.words);
  let shared = 0;
  for (const w of wa) if (wb.has(w)) shared++;
  const cognate = wa.size && wb.size ? shared / Math.min(wa.size, wb.size) : 0;
  const gd = grammarDistance(a.grammar, b.grammar);
  return Math.min(1, 0.5 * cognate + 0.5 * (1 - gd));
}

/** Blend two grammars into a creole: a seeded compromise, leaning pidgin-simple. */
function blendGrammar(a: Grammar, b: Grammar, rng: Rng): Grammar {
  const pickBoth = <T>(x: T, y: T): T => (rng.chance(0.5) ? x : y);
  const inflection: Inflection = rng.chance(0.4) ? "isolating" : pickBoth(a.inflection, b.inflection);
  const gender: GenderSystem = rng.chance(0.3) ? "none" : pickBoth(a.gender, b.gender);
  const number = rng.chance(0.3) ? "none" : pickBoth(a.number, b.number);
  const caseS: CaseSystem = rng.chance(0.3) ? "none" : pickBoth(a.case, b.case);
  return {
    order: pickBoth(a.order, b.order),
    inflection,
    gender,
    number,
    case: caseS,
    agglutination: Math.min(1, Math.max(0, (a.agglutination + b.agglutination) / 2 - 0.1)),
  };
}

/** Shift one grammar axis by a small seeded step — how speech structurally drifts. */
function driftGrammar(g: Grammar, rng: Rng): Grammar {
  const next = { ...g };
  const which = rng.int(0, 4);
  if (which === 0) {
    const orders: WordOrder[] = ["SOV", "SVO", "VSO", "SVO/SOV", "V/SOV"];
    next.order = rng.pick(orders)!;
  } else if (which === 1) {
    const inflections: Inflection[] = ["isolating", "agglutinative", "fusional"];
    next.inflection = rng.pick(inflections)!;
  } else if (which === 2) {
    const genders: GenderSystem[] = ["none", "natural", "masc-fem", "animacy"];
    next.gender = rng.pick(genders)!;
  } else if (which === 3) {
    const cases: CaseSystem[] = ["none", "accusative", "ergative", "rich"];
    next.case = rng.pick(cases)!;
  } else {
    next.agglutination = Math.min(1, Math.max(0, g.agglutination + rng.range(-0.2, 0.2)));
  }
  return next;
}

// --- Rival AI ---------------------------------------------------------------
// Rivals act on their own economy and their own read of the board. Each turn a
// rival earns salience like the player does, commits to a stance for a few
// turns, spends on its own tiers, and pushes at a chosen frontier. Commitment
// is what makes them read as opponents rather than weather: a rival digs in,
// and you can see it coming.

const RIVAL_COMMIT_TURNS = 4; // a stance holds this long unless a hard trigger fires
const RIVAL_EARN_FRACTION = 0.6; // rivals earn a fraction of the player's salience rate
const RIVAL_INVEST_FROM = 5; // no rival invests before the ecology has settled
const STANCE_SPREAD: Record<RivalStance, number> = { expand: 1.06, consolidate: 0.9, compete: 1, borrow: 0.95 };
const STANCE_GRIP: Record<RivalStance, number> = { expand: 1, consolidate: 1.15, compete: 1, borrow: 1.05 };
const FOCUS_EXPAND = 1.1; // pull bonus into frontier places while expanding
const FOCUS_CONSOLIDATE = 1.12; // pull bonus held at home while consolidating
const STANCE_BRANCH: Record<RivalStance, UpgradeBranch> = {
  expand: "sound",
  consolidate: "form",
  borrow: "meaning",
  compete: "sound",
};

/**
 * Choose a rival's stance from the raw facts: geometry says what is true, and
 * a hard trigger (lost ground, deep overextension) overrides everything else.
 */
export function chooseStance(lang: Language, state: GameState): RivalStance {
  const lostGround = lang.prevStrongholds > lang.strongholds.length;
  if (lostGround || lang.overextension > 0.45) return "consolidate";
  // The young push: a thin tongue expands before it leans on anyone.
  if (lang.strongholds.length < 3) return "expand";
  if (state.turn > 5 && lang.speakers / (state.worldSpeakers || 1) < 0.08) return "expand";
  // The established lean on a stronger, intelligible neighbour: borrow rather than fight.
  for (const other of state.languages) {
    if (other.id === lang.id || !other.alive) continue;
    if (other.speakers < lang.speakers * 1.5) continue;
    if (mutualIntelligibility(lang, other) < 0.5) continue;
    const shared = state.locations.some(
      (l) => (l.speakers[lang.id] ?? 0) > 0 && (l.speakers[other.id] ?? 0) > 0,
    );
    if (shared) return "borrow";
  }
  return "compete";
}

/**
 * The stance a rival actually plays this turn: its committed stance if the
 * commitment clock has not run out, else the freshly chosen one. A rival that
 * just changed stance is recorded by the caller (stance + stanceSince).
 */
export function rivalStance(lang: Language, state: GameState): RivalStance {
  const wanted = chooseStance(lang, state);
  if (lang.stance === wanted) return wanted;
  // A hard trigger (lost ground, deep overextension) overrides the clock; a
  // soft stance change waits out the commitment.
  const hard = lang.prevStrongholds > lang.strongholds.length || lang.overextension > 0.6;
  const committed = !hard && state.turn - lang.stanceSince < RIVAL_COMMIT_TURNS;
  return committed ? lang.stance : wanted;
}

/**
 * Where a rival is pushing this turn: a per-location pull bonus. Expanding
 * rivals lean on the frontier — places adjacent to their strongholds that they
 * do not yet hold; consolidating rivals reinforce what they hold.
 */
export function computeFocus(lang: Language, state: GameState, stance: RivalStance): Map<string, number> {
  const focus = new Map<string, number>();
  if (stance === "expand") {
    const held = new Set(lang.strongholds);
    for (const e of state.edges) {
      if (held.has(e.from) && !held.has(e.to)) focus.set(e.to, FOCUS_EXPAND);
      if (held.has(e.to) && !held.has(e.from)) focus.set(e.from, FOCUS_EXPAND);
    }
  } else if (stance === "consolidate") {
    for (const id of lang.strongholds) focus.set(id, FOCUS_CONSOLIDATE);
  }
  return focus;
}

/**
 * How deep a rival's craft may run at a given turn. Investment is paced by
 * generations, not by wealth alone: a rich tongue cannot buy its whole profile
 * in the first generations, so the dominant-get-richer loop has a brake.
 */
function maxRivalTier(turn: number): number {
  return Math.min(MAX_TIER, 1 + Math.floor((turn - RIVAL_INVEST_FROM) / 8));
}

/**
 * A rival spends its banked salience on the branch its stance calls for.
 * Competing rivals deepen whichever branch is cheapest for them — balanced
 * investment, no specialty. Tiers cap at MAX_TIER like the player's, and at
 * the turn-paced ceiling on top of it.
 */
function spendRivalSalience(lang: Language, state: GameState): void {
  const ceiling = maxRivalTier(state.turn);
  let branch = STANCE_BRANCH[lang.stance];
  if (lang.stance === "compete" || lang.invested[branch] >= ceiling) branch = cheapestBranch(lang);
  while (lang.invested[branch] < ceiling) {
    const cost = upgradeCost(branch, lang.invested[branch]);
    if (lang.salience < cost) break;
    lang.salience -= cost;
    lang.invested[branch] += 1;
    if (!recentlyReported(state, lang.name, "deepens its speech")) {
      state.news.push({
        turn: state.turn,
        text: `${lang.name} deepens its speech — ${branch} to tier ${lang.invested[branch]}.`,
      });
    }
    // After buying the stance branch, a rival turns to its cheapest branch, so
    // a long commitment compounds into a coherent profile rather than one spike.
    branch = cheapestBranch(lang);
  }
}

function cheapestBranch(lang: Language): UpgradeBranch {
  return (Object.keys(lang.invested) as UpgradeBranch[]).reduce((a, b) =>
    lang.invested[a] <= lang.invested[b] ? a : b,
  );
}

// --- Turn ------------------------------------------------------------------
export function advanceTurn(state: GameState): void {
  if (state.outcome) return;
  state.turn += 1;

  const rng = new Rng((state.seed ^ Math.imul(state.turn + 1, 2654435761)) >>> 0);
  // Events get their own stream. Sharing the main rng meant the fusion burn
  // could leave it landing in a dead band where chance() never fired.
  const eventRng = new Rng((state.seed ^ Math.imul(state.turn + 1, 2246822519) ^ 0x9e3779b9) >>> 0);
  const playerIs = (langId: string) => langId === state.playerLanguage;

  const locById = new Map(state.locations.map((l) => [l.id, l]));
  const langById = new Map(state.languages.map((l) => [l.id, l]));

  // Snapshot for news comparison.
  const before = snapshot(state);

  // Rival AI: stance, modifiers and focus computed once per turn (their state
  // is fixed during it). A stance change is recorded so commitment is visible.
  const rivalMod = new Map<string, { spread: number; grip: number }>();
  const rivalFocus = new Map<string, Map<string, number>>();
  for (const lang of state.languages) {
    if (lang.id === state.playerLanguage || !lang.alive) {
      rivalMod.set(lang.id, { spread: 1, grip: 1 });
      continue;
    }
    const stance = rivalStance(lang, state);
    if (stance !== lang.stance) {
      lang.stance = stance;
      lang.stanceSince = state.turn;
    }
    rivalMod.set(lang.id, { spread: STANCE_SPREAD[stance], grip: STANCE_GRIP[stance] });
    rivalFocus.set(lang.id, computeFocus(lang, state, stance));
  }

  // 1. Pull: each location draws speakers from neighbours, per language.
  const pull = new Map<string, Record<string, number>>();
  for (const l of state.locations) pull.set(l.id, {});

  for (const e of state.edges) {
    const a = locById.get(e.from)!;
    const b = locById.get(e.to)!;
    for (const lang of state.languages) {
      const sm = spreadMod(upgradesOf(lang, state), playerIs(lang.id)) * prestigeFactor(lang.prestige) * rivalMod.get(lang.id)!.spread;
      const focus = rivalFocus.get(lang.id);
      // a -> b. Sublinear in speakers so a dominant tongue does not snowball,
      // but momentum: every stronghold it holds lifts its pull, so a tongue that
      // is already ahead tends to stay ahead — the arms race.
      const na = a.speakers[lang.id] ?? 0;
      if (na > 0) {
        const fit = geoFit(lang.lexicon.bias, b.geo);
        const momentum = 1 + lang.strongholds.length * 0.022;
        const push = Math.pow(na, PULL_EXP) * e.strength * sm * fit * PULL_SCALE * momentum * (focus?.get(b.id) ?? 1);
        pull.get(b.id)![lang.id] = (pull.get(b.id)![lang.id] ?? 0) + push;
      }
      // b -> a
      const nb = b.speakers[lang.id] ?? 0;
      if (nb > 0) {
        const fit = geoFit(lang.lexicon.bias, a.geo);
        const momentum = 1 + lang.strongholds.length * 0.022;
        const push = Math.pow(nb, PULL_EXP) * e.strength * sm * fit * PULL_SCALE * momentum * (focus?.get(a.id) ?? 1);
        pull.get(a.id)![lang.id] = (pull.get(a.id)![lang.id] ?? 0) + push;
      }
    }
  }

  // Precompute per-location connectivity (average edge strength). Isolated
  // places drain slowly, so their speech can drift before it is washed out.
  const strengthSums = new Map<string, number[]>();
  for (const l of state.locations) strengthSums.set(l.id, []);
  for (const e of state.edges) {
    strengthSums.get(e.from)!.push(e.strength);
    strengthSums.get(e.to)!.push(e.strength);
  }
  const avgStrength = new Map<string, number>();
  for (const l of state.locations) {
    const s = strengthSums.get(l.id)!;
    avgStrength.set(l.id, s.length ? s.reduce((a, b) => a + b, 0) / s.length : 0.1);
  }

  // 2. Diffuse + compete + outflow at each location.
  for (const loc of state.locations) {
    const p = pull.get(loc.id)!;
    const capacity = loc.population * CAPACITY_FACTOR;
    const conn = avgStrength.get(loc.id) ?? 0.5;

    // The tongue dominant here now. Mutual intelligibility with it governs how
    // easily another tongue takes root: an intelligible tongue is adopted, an
    // alien one struggles.
    let domId: string | null = null;
    let domN = 0;
    for (const lang of state.languages) {
      const n = loc.speakers[lang.id] ?? 0;
      if (n > domN) { domN = n; domId = lang.id; }
    }
    const domLang = domId ? langById.get(domId) : null;

    // Diffuse in, drain out. Incoming lands even where the tongue is not yet
    // present — that is how it takes root in a new place. Outflow scales with
    // connectivity: well-connected places lose speakers fast, isolated ones hold
    // onto them so drift can take root.
    for (const lang of state.languages) {
      const cur = loc.speakers[lang.id] ?? 0;
      let inc = (p[lang.id] ?? 0) * DIFFUSION_RATE;
      if (cur <= 0 && inc <= 0) continue;
      // Mutual-intelligibility uptake: spread lands more readily where the tongue
      // is intelligible with the dominant one, and is resisted where it is alien.
      if (domLang && domLang.id !== lang.id) {
        inc *= 0.85 + 0.3 * mutualIntelligibility(lang, domLang);
      }
      const share = loc.totalSpeakers > 0 ? cur / loc.totalSpeakers : 0;
      const gm = gripMod(upgradesOf(lang, state), playerIs(lang.id)) * rivalMod.get(lang.id)!.grip;
      const out = cur * OUTFLOW_RATE * (1.4 - share) / gm * (0.4 + conn);
      let next = cur + inc - out;
      if (next < 0) next = 0;
      loc.speakers[lang.id] = next;
    }

    // Renormalise so the location never exceeds capacity.
    let total = 0;
    for (const lang of state.languages) total += loc.speakers[lang.id] ?? 0;
    if (total > capacity && total > 0) {
      const scale = capacity / total;
      for (const lang of state.languages) {
        loc.speakers[lang.id] = (loc.speakers[lang.id] ?? 0) * scale;
      }
    }
    // Drop dust.
    for (const lang of state.languages) {
      if ((loc.speakers[lang.id] ?? 0) < 1) delete loc.speakers[lang.id];
    }
  }

  // 3. Fusion: where two tongues meet and both hold ground, they can fuse into
  // a creole — a new tongue that blends both. A real path to victory, not just
  // absorption.
  const creoles: Language[] = [];
  for (const loc of state.locations) {
    const creole = tryFusion(state, loc, rng);
    if (creole) creoles.push(creole);
  }
  if (creoles.length) state.languages.push(...creoles);

  // 4. Borrowing: a tongue that invests in Meaning lifts words from rivals it
  // shares ground with. The lexicon grows by contact, not by conquest.
  borrowWords(state, rng);
  borrowWordsRivals(state, rng);

  // 5. Events: plague, migration, conquest — shocks that move speakers and
  // rattle the ecology.
  applyEvent(state, eventRng);

  // 6. Drift: isolated, weakly-connected speech diverges from its core.
  const spawned: Language[] = [];
  for (const loc of state.locations) {
    const conn = avgStrength.get(loc.id) ?? 0.1;
    const isolation = Math.max(0, 1 - conn);
    const resist = geoDriftResistance(loc.geo);

    for (const lang of state.languages) {
      const cur = loc.speakers[lang.id] ?? 0;
      if (cur <= 0) continue;
      const dm = driftMod(upgradesOf(lang, state));
      const rate = DRIFT_BASE * Math.pow(isolation, DRIFT_ISOLATION_POWER) / resist * dm;
      loc.drift[lang.id] = Math.min(1, (loc.drift[lang.id] ?? 0) + rate);

      // Overextended + isolated speech can birth an independent rival.
      if (
        (loc.drift[lang.id] ?? 0) >= RIVAL_DRIFT &&
        isolation > 0.55 &&
        !lang.isDialect &&
        rng.chance(0.25)
      ) {
        const child = spawnRival(lang, loc, rng, state.turn);
        spawned.push(child);
        // Move the local speakers to the child.
        loc.speakers[child.id] = cur;
        delete loc.speakers[lang.id];
        loc.drift[child.id] = loc.drift[lang.id];
        delete loc.drift[lang.id];
      }
    }
  }

  if (spawned.length) state.languages.push(...spawned);

  // 7. Absorb finished tongues: fold their speakers into the local dominant tongue.
  for (const lang of state.languages) {
    if (!lang.alive || lang.id === state.playerLanguage) continue;
    if (lang.speakers > 0 && lang.speakers < ABSORB_FLOOR) {
      absorbLanguage(state, lang, rng);
    }
  }

  // 8. Recompute derived state.
  recomputeAggregates(state);

  // 9. Salience for the player's tongue.
  const player = langById.get(state.playerLanguage)!;
  player.salienceEarned = computeSalience(player, state);
  state.salience += player.salienceEarned;

  // 9b. Rival economy: rivals earn salience on the same formula — at a fraction
  // of the player's rate, and only from turn 5, so the early game stays pure
  // competition — and spend it on their own tiers, stance-driven. A rival that
  // cannot afford anything banks its salience; the arms race compounds.
  for (const lang of state.languages) {
    if (!lang.alive || lang.id === state.playerLanguage) continue;
    lang.salience += computeSalience(lang, state) * RIVAL_EARN_FRACTION;
    if (state.turn >= RIVAL_INVEST_FROM) spendRivalSalience(lang, state);
  }

  // 10. News.
  reportNews(state, before);

  // 11. Win / lose.
  checkOutcome(state);
}

function spawnRival(parent: Language, loc: Location, rng: Rng, turn: number): Language {
  const id = `lang_${hashString(parent.name + loc.id + state_turn_salt(rng)) % 100000}`;
  // A branching tongue inherits its parent's lexicon and grammar, adapts its bias
  // to the new place, and its speech structurally drifts a little.
  const lexicon = copyLexicon(parent.lexicon);
  for (const g of loc.geo) if (!lexicon.bias.includes(g)) lexicon.bias.push(g);
  const grammar = rng.chance(0.5) ? driftGrammar(parent.grammar, rng) : { ...parent.grammar };
  return {
    id,
    name: `${parent.name}-${loc.name.slice(0, 3)}`,
    origin: loc.id,
    parent: parent.id,
    isDialect: false,
    isRival: true,
    isCreole: false,
    lexicon,
    grammar,
    prestige: Math.max(20, parent.prestige - 15),
    speakers: loc.speakers[parent.id] ?? 0,
    strongholds: [],
    dialects: [],
    driftMean: 0,
    overextension: 0,
    salienceEarned: 0,
    // A branching tongue carries a weakened slice of its parent's craft, and
    // starts out pushing.
    salience: 0,
    invested: {
      sound: Math.max(0, parent.invested.sound - 1),
      form: Math.max(0, parent.invested.form - 1),
      meaning: Math.max(0, parent.invested.meaning - 1),
    },
    stance: "expand",
    stanceSince: turn,
    prevStrongholds: 0,
    alive: true,
  };
}

function state_turn_salt(rng: Rng): number {
  return rng.int(0, 100000);
}

function absorbLanguage(state: GameState, lang: Language, rng: Rng): void {
  // Find the dominant tongue at each location where `lang` still speaks, fold speakers in.
  for (const loc of state.locations) {
    const n = loc.speakers[lang.id] ?? 0;
    if (n <= 0) continue;
    let dominant: string | null = null;
    let best = 0;
    for (const [lid, count] of Object.entries(loc.speakers)) {
      if (lid === lang.id) continue;
      if (count > best) {
        best = count;
        dominant = lid;
      }
    }
    if (dominant) {
      loc.speakers[dominant] = (loc.speakers[dominant] ?? 0) + n;
    } else {
      // No other tongue here: the speakers simply fall silent.
      rng.chance(0.5);
    }
    delete loc.speakers[lang.id];
    delete loc.drift[lang.id];
  }
  lang.alive = false;
  lang.speakers = 0;
  state.news.push({ turn: state.turn, text: `${lang.name} is absorbed — its last speakers take another tongue.` });
}

// --- Fusion / creole -------------------------------------------------------
/**
 * Where two tongues both hold ground at a place, they can fuse into a creole —
 * a new tongue blending both. This is the absorption-and-beyond path: not one
 * tongue swallowing another, but two making something neither was.
 */
function tryFusion(state: GameState, loc: Location, rng: Rng): Language | null {
  // The ecology settles first: no creoles until a few generations have passed,
  // so the early game is pure competition, not fusion steal.
  if (state.turn < 4) return null;
  if (loc.totalSpeakers <= 0) return null;
  const present: { lang: Language; n: number }[] = [];
  for (const lang of state.languages) {
    if (!lang.alive) continue;
    const n = loc.speakers[lang.id] ?? 0;
    if (n > 0 && n / loc.totalSpeakers >= 0.25) present.push({ lang, n });
  }
  if (present.length < 2) return null;
  present.sort((x, y) => y.n - x.n);
  const a = present[0].lang;
  const b = present[1].lang;
  // Two tongues fuse more readily the more intelligible they are to one another.
  const mi = mutualIntelligibility(a, b);
  if (!rng.chance(0.05 * (0.7 + 0.6 * mi))) return null;
  const creole = spawnCreole(a, b, loc, rng, state.turn);
  state.news.push({
    turn: state.turn,
    text: `${a.name} and ${b.name} fuse at ${loc.name} into a creole — ${creole.name}.`,
  });
  return creole;
}

function spawnCreole(a: Language, b: Language, loc: Location, rng: Rng, turn: number): Language {
  const id = `lang_${hashString(a.name + b.name + loc.id + state_turn_salt(rng)) % 100000}`;
  // The creole's lexicon is the union of both parents' words, deduplicated by
  // word; its fields are the stronger of each parent's; its grammar is a seeded
  // compromise leaning pidgin-simple.
  const bias = [...new Set([...a.lexicon.bias, ...b.lexicon.bias])];
  const entries: WordEntry[] = [];
  const seen = new Set<string>();
  for (const e of [...a.lexicon.entries, ...b.lexicon.entries]) {
    if (!seen.has(e.word)) { seen.add(e.word); entries.push({ ...e }); }
  }
  const capped = entries.slice(0, 16);
  const words = capped.map((e) => e.word);
  const fields = { ...a.lexicon.fields };
  for (const f of Object.keys(fields) as SemanticField[]) {
    fields[f] = Math.max(fields[f], b.lexicon.fields[f]);
  }
  const prestige = Math.round((a.prestige + b.prestige) / 2);
  const name = `${a.name.slice(0, 3)}${b.name.slice(0, 3)}`;
  const lang: Language = {
    id,
    name,
    origin: loc.id,
    parent: null,
    isDialect: false,
    isRival: true,
    isCreole: true,
    lexicon: { bias, words, entries: capped, fields },
    grammar: blendGrammar(a.grammar, b.grammar, rng),
    prestige,
    speakers: 0,
    strongholds: [],
    dialects: [],
    driftMean: 0,
    overextension: 0,
    salienceEarned: 0,
    // A creole inherits the stronger parent's investment in each branch —
    // fusion carries the best of both tongues' craft.
    salience: 0,
    invested: {
      sound: Math.max(a.invested.sound, b.invested.sound),
      form: Math.max(a.invested.form, b.invested.form),
      meaning: Math.max(a.invested.meaning, b.invested.meaning),
    },
    stance: "compete",
    stanceSince: turn,
    prevStrongholds: 0,
    alive: true,
  };
  // The creole is born from the speakers of both tongues at this place.
  const na = loc.speakers[a.id] ?? 0;
  const nb = loc.speakers[b.id] ?? 0;
  loc.speakers[lang.id] = na + nb;
  delete loc.speakers[a.id];
  delete loc.speakers[b.id];
  delete loc.drift[a.id];
  delete loc.drift[b.id];
  return lang;
}

// --- Borrowing --------------------------------------------------------------
/**
 * Meaning pays for contact: a tongue that invests in it lifts words from rivals
 * it shares ground with. The lexicon grows by borrowing, not by conquest.
 */
function borrowWords(state: GameState, rng: Rng): void {
  const player = state.languages.find((l) => l.id === state.playerLanguage);
  if (!player) return;
  const tier = state.upgrades.meaning;
  if (tier <= 0) return;
  let borrowed = 0;
  const maxBorrow = tier;
  for (const loc of state.locations) {
    if (borrowed >= maxBorrow) break;
    const playerN = loc.speakers[player.id] ?? 0;
    if (playerN <= 0) continue;
    for (const lang of state.languages) {
      if (borrowed >= maxBorrow) break;
      if (lang.id === player.id || !lang.alive) continue;
      const rivalN = loc.speakers[lang.id] ?? 0;
      if (rivalN <= 0) continue;
      // Mutual intelligibility makes borrowing flow more easily.
      const mi = mutualIntelligibility(player, lang);
      if (!rng.chance(0.15 * tier * (0.5 + mi))) continue;
      // Borrow a word the player does not yet have, with its field and etymology.
      const candidates = lang.lexicon.entries.filter((e) => !player.lexicon.entries.some((pe) => pe.word === e.word));
      if (candidates.length === 0) continue;
      const entry = rng.pick(candidates);
      if (entry) {
        player.lexicon.entries.push({ word: entry.word, field: entry.field, origin: lang.id, turn: state.turn });
        rebuildWords(player.lexicon);
        // The borrowed word deepens the field it came from.
        player.lexicon.fields[entry.field] = Math.min(1, player.lexicon.fields[entry.field] + 0.05);
        borrowed++;
        state.news.push({ turn: state.turn, text: `${player.name} borrows "${entry.word}" from ${lang.name}.` });
      }
    }
  }
}

/**
 * Rivals with meaning invest borrow too: a rival lifts words from tongues it
 * shares ground with, most readily the most intelligible. Rival-to-rival
 * contact converges the lexicon — and makes creoles more plausible over time.
 * Only borrowing from the player's tongue is reported; rival-to-rival contact
 * stays silent but visible in the lexicon.
 */
function borrowWordsRivals(state: GameState, rng: Rng): void {
  const player = state.languages.find((l) => l.id === state.playerLanguage);
  for (const lang of state.languages) {
    if (!lang.alive || lang.id === state.playerLanguage) continue;
    const tier = lang.invested.meaning;
    if (tier <= 0) continue;
    let borrowed = 0;
    for (const loc of state.locations) {
      if (borrowed >= tier) break;
      const ownN = loc.speakers[lang.id] ?? 0;
      if (ownN <= 0) continue;
      for (const other of state.languages) {
        if (borrowed >= tier) break;
        if (other.id === lang.id || !other.alive) continue;
        const otherN = loc.speakers[other.id] ?? 0;
        if (otherN <= 0) continue;
        // Mutual intelligibility makes the lift easier, as it does for the player.
        const mi = mutualIntelligibility(lang, other);
        if (!rng.chance(0.15 * tier * (0.5 + mi))) continue;
        const candidates = other.lexicon.entries.filter(
          (e) => !lang.lexicon.entries.some((le) => le.word === e.word),
        );
        if (candidates.length === 0) continue;
        const entry = rng.pick(candidates);
        if (!entry) continue;
        lang.lexicon.entries.push({ word: entry.word, field: entry.field, origin: other.id, turn: state.turn });
        rebuildWords(lang.lexicon);
        lang.lexicon.fields[entry.field] = Math.min(1, lang.lexicon.fields[entry.field] + 0.05);
        borrowed++;
        if (player && other.id === player.id) {
          state.news.push({
            turn: state.turn,
            text: `${lang.name} borrows "${entry.word}" from ${player.name}.`,
          });
        }
      }
    }
  }
}

// --- Events -----------------------------------------------------------------
/**
 * Shocks that move speakers: plague silences, migration carries, conquest
 * seizes. They rattle the ecology and give the player something to react to.
 */
function applyEvent(state: GameState, rng: Rng): void {
  if (!rng.chance(0.15)) return;
  const loc = rng.pick(state.locations);
  if (!loc) return;
  const kind = rng.pick(["plague", "migration", "conquest"]);

  if (kind === "plague") {
    for (const lang of state.languages) {
      const n = loc.speakers[lang.id] ?? 0;
      if (n > 0) loc.speakers[lang.id] = n * 0.7;
    }
    state.news.push({ turn: state.turn, text: `Plague strikes ${loc.name} — speakers fall silent across the board.` });
    return;
  }

  const neighbours = state.edges.filter((e) => e.from === loc.id || e.to === loc.id);
  if (neighbours.length === 0) return;
  const nb = rng.pick(neighbours)!;
  const otherId = nb.from === loc.id ? nb.to : nb.from;
  const other = state.locations.find((l) => l.id === otherId);
  if (!other) return;

  if (kind === "migration") {
    let biggest: string | null = null;
    let bestN = 0;
    for (const [lid, n] of Object.entries(loc.speakers)) {
      if (n > bestN) {
        bestN = n;
        biggest = lid;
      }
    }
    if (biggest) {
      const move = Math.round(bestN * 0.3);
      loc.speakers[biggest] = bestN - move;
      other.speakers[biggest] = (other.speakers[biggest] ?? 0) + move;
      const name = state.languages.find((l) => l.id === biggest)?.name;
      state.news.push({ turn: state.turn, text: `A migration leaves ${loc.name} for ${other.name}, carrying ${name} with it.` });
    }
    return;
  }

  // conquest: the strongest tongue at a neighbour pushes into this place.
  let conqueror: string | null = null;
  let gain = 0;
  for (const e of neighbours) {
    const oid = e.from === loc.id ? e.to : e.from;
    const o = state.locations.find((l) => l.id === oid);
    if (!o) continue;
    for (const [lid, n] of Object.entries(o.speakers)) {
      if (n > gain) {
        gain = n;
        conqueror = lid;
      }
    }
  }
  if (conqueror) {
    const add = Math.round(gain * 0.25);
    loc.speakers[conqueror] = (loc.speakers[conqueror] ?? 0) + add;
    const name = state.languages.find((l) => l.id === conqueror)?.name;
    state.news.push({ turn: state.turn, text: `${name} pushes into ${loc.name}, seizing ground.` });
  }
}

function computeSalience(lang: Language, state: GameState): number {
  const reach = 1 + lang.strongholds.length * 0.1;
  const cohesion = Math.max(0.2, 1 - lang.overextension * 0.5);
  const prestige = 1 + lang.prestige / 200;
  const base = (lang.speakers / 1000) * SPEAKERS_PER_POINT;
  return Math.round(base * reach * cohesion * prestige);
}

function checkOutcome(state: GameState): void {
  const player = state.languages.find((l) => l.id === state.playerLanguage)!;
  const world = state.worldSpeakers || 1;
  const playerShare = player.speakers / world;

  // Win by dominance (only once the ecology has settled).
  if (state.turn >= MIN_TURN && playerShare >= WIN_DOMINANCE) {
    state.outcome = { winner: player.id, reason: `${player.name} is spoken by ${Math.round(playerShare * 100)}% of the world — it has become the lingua franca.` };
    return;
  }

  // Win by stronghold dominance: the isogloss covers the map.
  if (state.turn >= MIN_TURN && player.strongholds.length >= Math.ceil(state.locations.length * 0.5)) {
    state.outcome = { winner: player.id, reason: `${player.name} holds ${player.strongholds.length} of ${state.locations.length} places — its isogloss covers the world.` };
    return;
  }

  // Win by absorption: every rival finished.
  const rivalsAlive = state.languages.filter((l) => l.isRival && l.alive && l.id !== player.id);
  if (rivalsAlive.length === 0) {
    state.outcome = { winner: player.id, reason: `Every rival tongue is absorbed or silenced. ${player.name} stands alone.` };
    return;
  }

  // Lose by displacement: the tongue is all but gone. A tongue that is
  // widespread but dominant nowhere is a lingua franca, not a defeat.
  if (playerShare <= LOSE_FRACTION) {
    state.outcome = { winner: "", reason: `${player.name} is displaced — its last speakers fall silent or take another tongue.` };
    return;
  }

  // Stalemate breaker: after 50 turns the leading tongue decides it.
  if (state.turn >= 50) {
    let leader = state.languages[0];
    for (const lang of state.languages) if (lang.speakers > leader.speakers) leader = lang;
    if (leader.id === state.playerLanguage) {
      state.outcome = { winner: leader.id, reason: `Time runs out; ${leader.name} stands greatest of the tongues.` };
    } else {
      state.outcome = { winner: leader.id, reason: `Time runs out; ${leader.name} outruns ${player.name}.` };
    }
    return;
  }
}

// --- News ------------------------------------------------------------------
function snapshot(state: GameState) {
  const strongholds = new Map<string, number>();
  const speakers = new Map<string, number>();
  const overext = new Map<string, number>();
  for (const lang of state.languages) {
    strongholds.set(lang.id, lang.strongholds.length);
    speakers.set(lang.id, lang.speakers);
    overext.set(lang.id, lang.overextension);
  }
  return { strongholds, speakers, overext, turn: state.turn };
}

function reportNews(state: GameState, before: ReturnType<typeof snapshot>): void {
  for (const lang of state.languages) {
    const beforeSh = before.strongholds.get(lang.id) ?? 0;
    const afterSh = lang.strongholds.length;
    if (afterSh > beforeSh) {
      if (!recentlyReported(state, lang.name, "takes a new stronghold")) {
        state.news.push({ turn: state.turn, text: `${lang.name} takes a new stronghold — its isogloss advances.` });
      }
    } else if (afterSh < beforeSh) {
      if (!recentlyReported(state, lang.name, "loses ground")) {
        state.news.push({ turn: state.turn, text: `${lang.name} loses ground; a stronghold falls to a rival.` });
      }
    }
    // Overextension is reported once, as it crosses the threshold — not every turn.
    const beforeOver = before.overext.get(lang.id) ?? 0;
    if (beforeOver < 0.4 && lang.overextension >= 0.4 && lang.dialects.length > 0) {
      state.news.push({ turn: state.turn, text: `${lang.name} is overextended — ${lang.dialects.length} fringe places drift toward dialect.` });
    }
  }
}

/** True if this tongue already reported the same phrase within the last few turns. */
function recentlyReported(state: GameState, langName: string, phrase: string, withinTurns = 2): boolean {
  for (let i = state.news.length - 1; i >= 0; i--) {
    const it = state.news[i];
    if (it.turn < state.turn - withinTurns) break;
    if (it.text.startsWith(`${langName} ${phrase}`)) return true;
  }
  return false;
}

// --- Player actions --------------------------------------------------------
export function upgradeCost(branch: keyof Upgrades, currentTier: number): number {
  return Math.round(20 * Math.pow(1.7, currentTier));
}

export function applyUpgrade(state: GameState, branch: keyof Upgrades): boolean {
  const tier = state.upgrades[branch];
  if (tier >= MAX_TIER) return false;
  const cost = upgradeCost(branch, tier);
  if (state.salience < cost) return false;
  state.salience -= cost;
  state.upgrades[branch] = tier + 1;
  state.news.push({ turn: state.turn, text: `You deepen ${branch} to tier ${tier + 1}.` });
  return true;
}

export function setPlayerLanguage(state: GameState, langId: string): boolean {
  const lang = state.languages.find((l) => l.id === langId);
  if (!lang || !lang.alive) return false;
  // Taking up another tongue carries its craft: its invested tiers fold into
  // the player's upgrades (strongest per branch wins) and its banked salience
  // joins the pool. No craft is lost to the switch.
  for (const branch of Object.keys(lang.invested) as UpgradeBranch[]) {
    state.upgrades[branch] = Math.max(state.upgrades[branch], lang.invested[branch]);
  }
  state.salience += lang.salience;
  lang.invested = { sound: 0, form: 0, meaning: 0 };
  lang.salience = 0;
  state.playerLanguage = langId;
  state.news.push({ turn: state.turn, text: `You take up ${lang.name} as your own tongue.` });
  return true;
}

void DOMINANCE_FRACTION;
void ABSORB_THRESHOLD;
