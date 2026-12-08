// Babel — geography seeds language.
// A tongue's lexicon, phonological conservatism, and starting strength are
// DERIVED from where it was born, never pasted. The "words for snow" principle,
// done properly: the engine generates caused vocabularies from environment.

import { GeoTag } from "./types.js";

/** Lexical fields each geography opens. Derived, not stereotyped. */
const LEXICON_BY_GEO: Record<GeoTag, string[]> = {
  coastal: ["sea", "tide", "harbour", "salt", "net", "reef", "gull", "crossing"],
  mountain: ["stone", "pass", "goat", "crest", "scree", "shade", "spring", "cliff"],
  plain: ["grain", "field", "ox", "furrow", "hay", "dust", "herd", "furrow"],
  forest: ["oak", "resin", "deer", "undergrowth", "kindling", "den", "moss", "path"],
  arctic: ["ice", "frost", "seal", "white", "breath", "drift", "night", "hole"],
  desert: ["sun", "dune", "well", "wind", "salt", "drought", "caravan", "shade"],
  island: ["ring", "ferry", "rock", "gull", "landing", "tender", "foam", "exile"],
  crossroads: ["market", "road", "stranger", "toll", "fair", "coin", "gate", "rumour"],
  river: ["ford", "current", "eel", "bank", "weir", "crossing", "silt", "bend"],
  isolated: ["keep", "old", "held", "close", "hearth", "name", "same", "still"],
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

/** Derive a lexicon from a location's geography: the words it would naturally carry. */
export function deriveLexicon(tags: GeoTag[]): { bias: GeoTag[]; words: string[] } {
  const bias = tags.length ? [...tags] : (["plain"] as GeoTag[]);
  const words: string[] = [];
  for (const t of bias) {
    for (const w of LEXICON_BY_GEO[t]) {
      if (!words.includes(w)) words.push(w);
    }
  }
  // Cap the word list so it reads as a field, not an encyclopedia.
  return { bias, words: words.slice(0, 12) };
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
