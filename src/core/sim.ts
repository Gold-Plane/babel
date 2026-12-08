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
  DOMINANCE_FRACTION,
  WIN_DOMINANCE,
  LOSE_FRACTION,
  ABSORB_THRESHOLD,
  MAX_TIER,
  Upgrades,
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
const PLAYER_SPREAD_EDGE = 1.07;
const PLAYER_GRIP_EDGE = 1.05;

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
    let incomingTotal = 0;
    for (const lang of state.languages) incomingTotal += p[lang.id] ?? 0;

    // Diffuse in, drain out. Incoming lands even where the tongue is not yet
    // present — that is how a tongue takes root in a new place. Outflow scales
    // with connectivity: well-connected places lose speakers fast, isolated
    // ones hold onto them so drift can take root.
    for (const lang of state.languages) {
      const cur = loc.speakers[lang.id] ?? 0;
      const inc = (p[lang.id] ?? 0) * DIFFUSION_RATE;
      if (cur <= 0 && inc <= 0) continue;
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
    void incomingTotal;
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
  return {
    id,
    name: `${parent.name}-${loc.name.slice(0, 3)}`,
    origin: loc.id,
    parent: parent.id,
    isDialect: false,
    isRival: true,
    isCreole: false,
    lexicon: { bias: [...parent.lexicon.bias, ...loc.geo.filter((g) => !parent.lexicon.bias.includes(g))], words: [...parent.lexicon.words] },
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
  if (!rng.chance(0.05)) return null;
  const creole = spawnCreole(a, b, loc, rng);
  state.news.push({
    turn: state.turn,
    text: `${a.name} and ${b.name} fuse at ${loc.name} into a creole — ${creole.name}.`,
  });
  return creole;
}

function spawnCreole(a: Language, b: Language, loc: Location, rng: Rng): Language {
  const id = `lang_${hashString(a.name + b.name + loc.id + state_turn_salt(rng)) % 100000}`;
  const bias = [...new Set([...a.lexicon.bias, ...b.lexicon.bias])];
  const words = [...new Set([...a.lexicon.words, ...b.lexicon.words])].slice(0, 14);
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
    lexicon: { bias, words },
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
      if (!rng.chance(0.15 * tier)) continue;
      const candidates = lang.lexicon.words.filter((w) => !player.lexicon.words.includes(w));
      if (candidates.length === 0) continue;
      const word = rng.pick(candidates);
      if (word) {
        player.lexicon.words.push(word);
        borrowed++;
        state.news.push({ turn: state.turn, text: `${player.name} borrows "${word}" from ${lang.name}.` });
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
