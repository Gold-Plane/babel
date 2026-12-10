// Babel — world generation.
// A seeded map of locations, a contact network over them, and several tongues
// whose lexicons and strength are DERIVED from where they were born.

import { Rng, hashString } from "./rng.js";
import { GeoTag, Location, ContactEdge, Language, EdgeType, GameState } from "./types.js";
import { deriveLexicon, deriveGrammar, geoStrength, geoPopFactor } from "./geography.js";

const GRID_W = 6;
const GRID_H = 4;

const NAME_A = [
  "Bjarn", "Eld", "Skal", "Thrym", "Vind", "Frost", "Stein", "Gim", "Alf", "Rok",
  "Hlaer", "Sund", "Mirk", "Dverg", "Jot", "Ulf", "Val", "Fen", "Is", "Sol",
];
const NAME_B = [
  "heim", "fjord", "gard", "vik", "land", "stad", "fjell", "nes", " Sund", "mark",
  "dal", "foss", "berg", "hamn", "sjø", "eng", "mo", "tid", "lid", "rum",
];

const ALL_GEO: GeoTag[] = [
  "coastal", "mountain", "plain", "forest", "arctic",
  "desert", "island", "crossroads", "river", "isolated",
];

/** Position-biased geography with seeded noise, so regions cluster but aren't rigid. */
function geoFor(x: number, y: number, rng: Rng): GeoTag[] {
  const tags: GeoTag[] = [];
  const nx = x / (GRID_W - 1);
  const ny = y / (GRID_H - 1);

  // Distinctive places are pushed first so they survive the two-tag cap: the
  // isolated reach at a far corner, the crossroads at the centre.
  const isIsolated = (x === 0 && y === GRID_H - 1) || (x === GRID_W - 1 && y === 0);
  const isCrossroads = nx > 0.34 && nx < 0.66 && ny > 0.3 && ny < 0.7;
  if (isIsolated) tags.push("isolated");
  if (isCrossroads) tags.push("crossroads");

  // North edge -> arctic/coastal; south -> coastal/desert; west -> mountain; east -> forest/island.
  if (tags.length < 2 && ny < 0.34) tags.push(rng.chance(0.6) ? "arctic" : "coastal");
  if (tags.length < 2 && ny > 0.66) tags.push(rng.chance(0.55) ? "coastal" : "desert");
  if (tags.length < 2 && nx < 0.34) tags.push(rng.chance(0.6) ? "mountain" : "forest");
  if (tags.length < 2 && nx > 0.66) tags.push(rng.chance(0.5) ? "forest" : "island");

  // A river band through the middle.
  if (tags.length < 2 && Math.abs(ny - 0.5) < 0.2 && rng.chance(0.5)) tags.push("river");

  // Plain filler where nothing else landed.
  if (tags.length === 0) tags.push(rng.chance(0.5) ? "plain" : "forest");

  // Noise: sometimes add a second tag so regions feel mixed.
  if (tags.length < 2 && rng.chance(0.3)) {
    const extra = rng.pick(ALL_GEO);
    if (extra && !tags.includes(extra)) tags.push(extra);
  }

  // De-duplicate, cap at 2 tags so geography stays legible.
  const uniq = [...new Set(tags)];
  return uniq.slice(0, 2);
}

function placeName(x: number, y: number, rng: Rng): string {
  const a = rng.pick(NAME_A) ?? "Bar";
  const b = rng.pick(NAME_B) ?? "heim";
  return `${a}${b}${x}${y}`.replace(/\s+/g, "");
}

function makeLocation(x: number, y: number, rng: Rng): Location {
  const geo = geoFor(x, y, rng);
  const pop = Math.round((4000 + rng.int(0, 6000)) * geoPopFactor(geo));
  return {
    id: `L${x}_${y}`,
    name: placeName(x, y, rng),
    x,
    y,
    geo,
    population: pop,
    speakers: {},
    drift: {},
    totalSpeakers: 0,
  };
}

/** 8-neighbour contact network; diagonals carry weaker. */
function makeEdges(locations: Location[], rng: Rng, seed: number): ContactEdge[] {
  const byPos = new Map<string, Location>();
  for (const l of locations) byPos.set(`${l.x}_${l.y}`, l);
  const edges: ContactEdge[] = [];
  const seen = new Set<string>();

  const add = (a: Location, b: Location, type: EdgeType, strength: number) => {
    const key = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`;
    if (seen.has(key)) return;
    seen.add(key);
    edges.push({ from: a.id, to: b.id, type, strength });
  };

  for (const l of locations) {
    for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]] as const) {
      const nb = byPos.get(`${l.x + dx}_${l.y + dy}`);
      if (!nb) continue;
      const diagonal = dx !== 0 && dy !== 0;
      // Crossroads and coasts pull strong trade; isolation keeps weak edges.
      let base = diagonal ? 0.35 : 0.6;
      if (l.geo.includes("crossroads") || nb.geo.includes("crossroads")) base += 0.2;
      if (l.geo.includes("coastal") && nb.geo.includes("coastal")) base += 0.15;
      if (l.geo.includes("isolated") || nb.geo.includes("isolated")) base -= 0.2;
      const strength = Math.max(0.1, Math.min(1, base + rng.range(-0.08, 0.08)));
      // The type is cosmetic — the sim reads only strength — so a hash of the
      // endpoints decides it, enriching the network with conquest and religion
      // routes. The old code drew one or two rng chances per edge to pick the
      // type; keep that draw count exactly so the world, and its balance, are
      // untouched.
      const drawA = rng.chance(0.5);
      if (!drawA) rng.chance(0.5);
      const roll = hashString(`${l.id}|${nb.id}|${seed}`) % 100;
      const type: EdgeType = roll < 42 ? "trade" : roll < 71 ? "migration" : roll < 88 ? "marriage" : roll < 94 ? "conquest" : "religion";
      add(l, nb, type, strength);
    }
  }

  // A few long-range trade routes so the map isn't purely local.
  for (let i = 0; i < 4; i++) {
    const a = rng.pick(locations);
    const b = rng.pick(locations);
    if (a && b && a.id !== b.id) add(a, b, "trade", rng.range(0.25, 0.5));
  }

  return edges;
}

interface LanguageSeed {
  name: string;
  originX: number;
  originY: number;
  spread: number; // how many nearby locations it seeds
}

const LANGUAGE_SEEDS: LanguageSeed[] = [
  { name: "Hrímthursmål", originX: 1, originY: 0, spread: 2 }, // north, arctic
  { name: "Steinþungt", originX: 0, originY: 2, spread: 2 }, // west, mountain
  { name: "Markmál", originX: 3, originY: 2, spread: 2 }, // centre, crossroads
  { name: "Sjúmål", originX: 5, originY: 1, spread: 2 }, // east, coast/island
  { name: "Aldrmál", originX: 0, originY: 3, spread: 2 }, // far corner, isolated
];

function seedLanguage(
  seed: LanguageSeed,
  locations: Location[],
  rng: Rng,
): Language {
  const origin =
    locations.find((l) => l.x === seed.originX && l.y === seed.originY) ?? locations[0];
  const lexicon = deriveLexicon(origin.geo);
  const strength = geoStrength(origin.geo);

  // Seed speakers around the origin, nearest-first, weighted by geography strength.
  const near = locations
    .filter((l) => l.id !== origin.id)
    .map((l) => ({ l, d: Math.abs(l.x - origin.x) + Math.abs(l.y - origin.y) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, seed.spread);

  const id = `lang_${hashString(seed.name) % 100000}`;
  const lang: Language = {
    id,
    name: seed.name,
    origin: origin.id,
    parent: null,
    isDialect: false,
    isRival: true,
    isCreole: false,
    lexicon,
    grammar: deriveGrammar(origin.geo, rng.fork(hashString(seed.name + ":grammar"))),
    prestige: 40 + Math.round(strength * 30) + rng.int(0, 15),
    speakers: 0,
    strongholds: [],
    dialects: [],
    driftMean: 0,
    overextension: 0,
    salienceEarned: 0,
    salience: 0,
    invested: { sound: 0, form: 0, meaning: 0 },
    stance: "compete",
    stanceSince: 0,
    prevStrongholds: 0,
    alive: true,
  };

  // Origin gets a big block; neighbours get decaying blocks.
  origin.speakers[id] = Math.round(origin.population * 0.5 * strength);
  let ring = 0.35;
  for (const { l } of near) {
    l.speakers[id] = Math.round(l.population * ring * strength * rng.range(0.6, 1.0));
    ring *= 0.6;
  }

  return lang;
}

export function generateWorld(name: string, seed: number): GameState {
  const rng = new Rng(seed);
  const locations: Location[] = [];
  for (let y = 0; y < GRID_H; y++) {
    for (let x = 0; x < GRID_W; x++) {
      locations.push(makeLocation(x, y, rng));
    }
  }

  const edges = makeEdges(locations, rng, seed);
  const languages = LANGUAGE_SEEDS.map((s) => seedLanguage(s, locations, rng.fork(hashString(s.name))));

  // Recompute per-location totals and per-language aggregates.
  for (const l of locations) {
    l.totalSpeakers = Object.values(l.speakers).reduce((s, n) => s + n, 0);
  }

  const state: GameState = {
    name,
    seed,
    turn: 0,
    locations,
    edges,
    languages,
    playerLanguage: languages[2].id, // the crossroads tongue is the natural player start
    salience: 0,
    upgrades: { sound: 0, form: 0, meaning: 0 },
    news: [],
    outcome: null,
    worldSpeakers: locations.reduce((s, l) => s + l.totalSpeakers, 0),
  };

  recomputeAggregates(state);
  state.news.push({
    turn: 0,
    text: `The world wakes. ${languages.length} tongues hold ${locations.length} places. ${languages[2].name} stands at the crossroads.`,
  });
  return state;
}

/** Refresh derived speaker counts, strongholds, drift, overextension, world total. */
export function recomputeAggregates(state: GameState): void {
  const byId = new Map(state.locations.map((l) => [l.id, l]));
  for (const l of state.locations) {
    l.totalSpeakers = Object.values(l.speakers).reduce((s, n) => s + n, 0);
  }

  for (const lang of state.languages) {
    // Remember the pre-rebuild stronghold count: the rival stance machine
    // detects "lost ground last turn" by comparing this against the current count.
    lang.prevStrongholds = lang.strongholds.length;
    lang.speakers = 0;
    lang.strongholds = [];
    lang.dialects = [];
    let driftSum = 0;
    let driftCount = 0;
    let held = 0;
    let fringe = 0;

    for (const l of state.locations) {
      const n = l.speakers[lang.id] ?? 0;
      if (n <= 0) continue;
      lang.speakers += n;
      held++;
      const share = l.totalSpeakers > 0 ? n / l.totalSpeakers : 0;
      if (share >= 0.55) lang.strongholds.push(l.id);
      const d = l.drift[lang.id] ?? 0;
      if (d > 0.3) {
        fringe++;
        lang.dialects.push(l.id);
      }
      if (d > 0) {
        driftSum += d;
        driftCount++;
      }
    }

    lang.driftMean = driftCount > 0 ? driftSum / driftCount : 0;
    lang.overextension = held > 0 ? fringe / held : 0;
    lang.alive = lang.speakers > 0;
  }

  state.worldSpeakers = state.locations.reduce((s, l) => s + l.totalSpeakers, 0);
  void byId;
}
