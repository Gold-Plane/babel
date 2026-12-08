// Babel — geography seeds language.
// A tongue's lexicon, phonological conservatism, and starting strength are
// DERIVED from where it was born, never pasted. The "words for snow" principle,
// done properly: the engine generates caused vocabularies from environment.

import { Rng } from "./rng.js";
import {
  GeoTag,
  SemanticField,
  SEMANTIC_FIELDS,
  WordEntry,
  Grammar,
  WordOrder,
  Inflection,
  GenderSystem,
  NumberSystem,
  CaseSystem,
} from "./types.js";

/** Which lexical fields each geography opens. Derived, not stereotyped. */
const GEO_FIELD: Record<GeoTag, SemanticField[]> = {
  coastal: ["maritime", "isle"],
  mountain: ["stone"],
  plain: ["field"],
  forest: ["green"],
  arctic: ["cold"],
  desert: ["sun"],
  island: ["isle", "maritime"],
  crossroads: ["road"],
  river: ["water"],
  isolated: ["hold"],
};

/** The words each field holds. A tongue's vocabulary is the union of its fields. */
const FIELD_WORDS: Record<SemanticField, string[]> = {
  maritime: ["sea", "tide", "harbour", "salt", "net", "reef", "gull", "crossing"],
  cold: ["ice", "frost", "seal", "white", "breath", "drift", "night", "hole"],
  stone: ["stone", "pass", "goat", "crest", "scree", "shade", "spring", "cliff"],
  green: ["oak", "resin", "deer", "undergrowth", "kindling", "den", "moss", "path"],
  sun: ["sun", "dune", "well", "wind", "salt", "drought", "caravan", "shade"],
  isle: ["ring", "ferry", "rock", "gull", "landing", "tender", "foam", "exile"],
  road: ["market", "road", "stranger", "toll", "fair", "coin", "gate", "rumour"],
  water: ["ford", "current", "eel", "bank", "weir", "crossing", "silt", "bend"],
  hold: ["keep", "old", "held", "close", "hearth", "name", "same", "still"],
  field: ["grain", "field", "ox", "furrow", "hay", "dust", "herd", "plough"],
};

/** How strongly each geography favours a language's spread and grip. */
const STRENGTH_BY_GEO: Record<GeoTag, number> = {
  coastal: 1.25,
  crossroads: 1.35,
  river: 1.15,
  plain: 1.1,
  forest: 0.95,
  island: 0.9,
  mountain: 0.85,
  desert: 0.8,
  arctic: 0.75,
  isolated: 0.7,
};

/** Phonological conservatism: how slowly a geography's speech drifts. */
const DRIFT_RESISTANCE_BY_GEO: Record<GeoTag, number> = {
  isolated: 1.4,
  mountain: 1.25,
  island: 1.2,
  arctic: 1.1,
  forest: 1.0,
  desert: 0.95,
  plain: 0.9,
  coastal: 0.85,
  river: 0.85,
  crossroads: 0.7,
};

/** Population a geography supports (crossroads and coasts draw people). */
const POP_BY_GEO: Record<GeoTag, number> = {
  crossroads: 1.5,
  coastal: 1.35,
  river: 1.25,
  plain: 1.15,
  forest: 0.95,
  island: 0.85,
  mountain: 0.8,
  desert: 0.7,
  arctic: 0.6,
  isolated: 0.65,
};

export function geoStrength(tags: GeoTag[]): number {
  if (tags.length === 0) return 1;
  return tags.reduce((s, t) => s + STRENGTH_BY_GEO[t], 0) / tags.length;
}

export function geoDriftResistance(tags: GeoTag[]): number {
  if (tags.length === 0) return 1;
  return tags.reduce((s, t) => s + DRIFT_RESISTANCE_BY_GEO[t], 0) / tags.length;
}

export function geoPopFactor(tags: GeoTag[]): number {
  if (tags.length === 0) return 1;
  return tags.reduce((s, t) => s + POP_BY_GEO[t], 0) / tags.length;
}

/** Derive a lexicon from a location's geography: the words and fields it would naturally carry. */
export function deriveLexicon(tags: GeoTag[]): {
  bias: GeoTag[];
  words: string[];
  entries: WordEntry[];
  fields: Record<SemanticField, number>;
} {
  const bias = tags.length ? [...tags] : (["plain"] as GeoTag[]);
  const fields = {} as Record<SemanticField, number>;
  for (const f of SEMANTIC_FIELDS) fields[f] = 0;

  // Count how many bias tags open each field, so a mixed geography lives more
  // deeply in the fields its tags share.
  const openers = {} as Record<SemanticField, number>;
  for (const f of SEMANTIC_FIELDS) openers[f] = 0;
  for (const t of bias) for (const f of GEO_FIELD[t]) openers[f]++;

  const entries: WordEntry[] = [];
  const seen = new Set<string>();
  for (const t of bias) {
    for (const f of GEO_FIELD[t]) {
      // Field strength: a field one tag opens is a lean register; one several
      // tags open is a deep one.
      const strength = Math.min(1, 0.55 + 0.3 * (openers[f] - 1));
      if (strength > fields[f]) fields[f] = strength;
      for (const w of FIELD_WORDS[f]) {
        if (!seen.has(w)) {
          seen.add(w);
          entries.push({ word: w, field: f, origin: "native", turn: 0 });
        }
      }
    }
  }
  // Cap the lexicon so it reads as a field, not an encyclopedia.
  const capped = entries.slice(0, 16);
  return { bias, words: capped.map((e) => e.word), entries: capped, fields };
}

/** Derive a tongue's grammar from where it was born, with seeded variation. */
export function deriveGrammar(tags: GeoTag[], rng: Rng): Grammar {
  const has = (t: GeoTag) => tags.includes(t);
  const conservative = has("isolated") || has("mountain");
  const contact = has("crossroads") || has("coastal") || has("river");

  // Word order: seeded; conservative geographies lean SOV, contact geographies lean SVO.
  const orderPool: WordOrder[] = conservative
    ? ["SOV", "SOV", "SVO", "V/SOV"]
    : contact
      ? ["SVO", "SVO", "SOV", "VSO", "SVO/SOV"]
      : ["SOV", "SVO", "VSO", "SVO/SOV", "V/SOV"];
  const order = rng.pick(orderPool)!;

  // Inflection: isolated speech stays isolating; contact tongues grow affixes.
  const inflectionPool: Inflection[] = conservative
    ? ["isolating", "isolating", "agglutinative"]
    : contact
      ? ["agglutinative", "agglutinative", "fusional", "isolating"]
      : ["isolating", "agglutinative", "fusional"];
  const inflection = rng.pick(inflectionPool)!;

  // Gender, number, case: seeded, with a geographic lean.
  const genderPool: GenderSystem[] = ["none", "natural", "masc-fem", "animacy", "none"];
  const gender = rng.pick(genderPool)!;
  const numberPool: NumberSystem[] = ["none", "sg-pl", "sg-pl", "sg-dual-pl"];
  const number = rng.pick(numberPool)!;
  const casePool: CaseSystem[] =
    has("mountain") || has("arctic")
      ? ["ergative", "rich", "accusative", "none"]
      : contact
        ? ["accusative", "none", "none", "rich"]
        : ["none", "accusative", "ergative", "rich"];
  const caseSystem = rng.pick(casePool)!;

  // Agglutination scales with inflection type and seeded variation.
  const baseAgg = inflection === "agglutinative" ? 0.6 : inflection === "fusional" ? 0.45 : 0.2;
  const agglutination = Math.min(1, Math.max(0, baseAgg + rng.range(-0.15, 0.15)));

  return { order, inflection, gender, number, case: caseSystem, agglutination };
}

/** How well a language's bias fits a location's geography, 0..1. */
export function geoFit(langBias: GeoTag[], locTags: GeoTag[]): number {
  if (locTags.length === 0) return 0.5;
  let hits = 0;
  for (const t of locTags) {
    if (langBias.includes(t)) hits++;
  }
  // Base fit from overlap, plus a floor so a tongue can always take root somewhere.
  return Math.min(1, 0.35 + (hits / locTags.length) * 0.65);
}
