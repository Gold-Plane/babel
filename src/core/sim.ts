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
const PLAYER_SPREAD_EDGE = 1.05;
const PLAYER_GRIP_EDGE = 1.03;

function spreadMod(up: Upgrades, isPlayer: boolean): number {
  if (!isPlayer) return 1;
  return PLAYER_SPREAD_EDGE + up.sound * 0.16 + up.meaning * 0.06;
}

function gripMod(up: Upgrades, isPlayer: boolean): number {
  if (!isPlayer) return 1;
  return PLAYER_GRIP_EDGE + up.form * 0.14;
}

function driftMod(up: Upgrades, isPlayer: boolean): number {
  if (!isPlayer) return 1;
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

/**
 * Rival AI. Rivals do not spend salience, but they act: a tongue that is
 * overextended consolidates (grips its strongholds, spreads less); a tongue
 * that is thin expands (pushes hard); otherwise it competes. This is the light
 * strategic layer that makes the ecology feel inhabited rather than merely
 * diffused. The player is steered by upgrades instead.
 */
function rivalStrategy(lang: Language, state: GameState): { spread: number; grip: number } {
  if (lang.id === state.playerLanguage) return { spread: 1, grip: 1 };
  if (lang.overextension > 0.5) return { spread: 0.78, grip: 1.3 }; // consolidate
  // Expand only once the first generations have passed, and only gently — a
  // thin tongue pushes, but it does not explode out of the gate.
  if (lang.strongholds.length < 3 && state.turn > 2) return { spread: 1.16, grip: 1 };
  return { spread: 1, grip: 1 }; // compete — no inherent edge; the player's edge is upgrades
}

// --- Turn ------------------------------------------------------------------
export function advanceTurn(state: GameState): void {
  if (state.outcome) return;
  state.turn += 1;

  const rng = new Rng((state.seed ^ Math.imul(state.turn + 1, 2654435761)) >>> 0);
  // Events get their own stream. Sharing the main rng meant the fusion burn
  // could leave it landing in a dead band where chance() never fired.
  const eventRng = new Rng((state.seed ^ Math.imul(state.turn + 1, 2246822519) ^ 0x9e3779b9) >>> 0);
  const up = state.upgrades;
  const playerIs = (langId: string) => langId === state.playerLanguage;

  const locById = new Map(state.locations.map((l) => [l.id, l]));
  const langById = new Map(state.languages.map((l) => [l.id, l]));

  // Snapshot for news comparison.
  const before = snapshot(state);

  // Rival AI modifiers, computed once per turn (their state is fixed during it).
  const rivalMod = new Map<string, { spread: number; grip: number }>();
  for (const lang of state.languages) rivalMod.set(lang.id, rivalStrategy(lang, state));

  // 1. Pull: each location draws speakers from neighbours, per language.
  const pull = new Map<string, Record<string, number>>();
  for (const l of state.locations) pull.set(l.id, {});

  for (const e of state.edges) {
    const a = locById.get(e.from)!;
    const b = locById.get(e.to)!;
    for (const lang of state.languages) {
      const sm = spreadMod(up, playerIs(lang.id)) * prestigeFactor(lang.prestige) * rivalMod.get(lang.id)!.spread;
      // a -> b. Sublinear in speakers so a dominant tongue does not snowball,
      // but momentum: every stronghold it holds lifts its pull, so a tongue that
      // is already ahead tends to stay ahead — the arms race.
      const na = a.speakers[lang.id] ?? 0;
      if (na > 0) {
        const fit = geoFit(lang.lexicon.bias, b.geo);
        const momentum = 1 + lang.strongholds.length * 0.022;
        const push = Math.pow(na, PULL_EXP) * e.strength * sm * fit * PULL_SCALE * momentum;
        pull.get(b.id)![lang.id] = (pull.get(b.id)![lang.id] ?? 0) + push;
      }
      // b -> a
      const nb = b.speakers[lang.id] ?? 0;
      if (nb > 0) {
        const fit = geoFit(lang.lexicon.bias, a.geo);
        const momentum = 1 + lang.strongholds.length * 0.022;
        const push = Math.pow(nb, PULL_EXP) * e.strength * sm * fit * PULL_SCALE * momentum;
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
      const gm = gripMod(up, playerIs(lang.id)) * rivalMod.get(lang.id)!.grip;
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
      const dm = driftMod(up, playerIs(lang.id));
      const rate = DRIFT_BASE * Math.pow(isolation, DRIFT_ISOLATION_POWER) / resist * dm;
      loc.drift[lang.id] = Math.min(1, (loc.drift[lang.id] ?? 0) + rate);

      // Overextended + isolated speech can birth an independent rival.
      if (
        (loc.drift[lang.id] ?? 0) >= RIVAL_DRIFT &&
        isolation > 0.55 &&
        !lang.isDialect &&
        rng.chance(0.25)
      ) {
        const child = spawnRival(lang, loc, rng);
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

  // 10. News.
  reportNews(state, before);

  // 11. Win / lose.
  checkOutcome(state);
}

function spawnRival(parent: Language, loc: Location, rng: Rng): Language {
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
  const creole = spawnCreole(a, b, loc, rng);
  state.news.push({
    turn: state.turn,
    text: `${a.name} and ${b.name} fuse at ${loc.name} into a creole — ${creole.name}.`,
  });
  return creole;
}

function spawnCreole(a: Language, b: Language, loc: Location, rng: Rng): Language {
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
  state.playerLanguage = langId;
  state.news.push({ turn: state.turn, text: `You take up ${lang.name} as your own tongue.` });
  return true;
}

void DOMINANCE_FRACTION;
void ABSORB_THRESHOLD;
