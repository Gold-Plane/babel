// Babel — core data structures.
// Every visible number in the game is a projection of this ledger.

export type GeoTag =
  | "coastal"
  | "mountain"
  | "plain"
  | "forest"
  | "arctic"
  | "desert"
  | "island"
  | "crossroads"
  | "river"
  | "isolated";

export type EdgeType = "trade" | "migration" | "marriage" | "conquest" | "religion";

export interface Location {
  id: string;
  name: string;
  x: number;
  y: number;
  geo: GeoTag[];
  population: number;
  /** languageId -> speakers present here */
  speakers: Record<string, number>;
  /** how far this location's local variant has drifted from its language's core, 0..1 */
  drift: Record<string, number>;
  /** total speakers of all languages here (derived, cached each turn) */
  totalSpeakers: number;
}

export interface ContactEdge {
  from: string;
  to: string;
  type: EdgeType;
  /** 0..1 — how strongly this edge carries people and words */
  strength: number;
}

// --- Deep language: semantic fields, etymology, grammar ---------------------
/** The lexical fields a tongue's vocabulary is organised into. Geography opens fields. */
export type SemanticField =
  | "maritime" | "cold" | "stone" | "green" | "sun"
  | "isle" | "road" | "water" | "hold" | "field";

export const SEMANTIC_FIELDS: SemanticField[] = [
  "maritime", "cold", "stone", "green", "sun",
  "isle", "road", "water", "hold", "field",
];

/** A single word in a lexicon, with its field and its etymology. */
export interface WordEntry {
  word: string;
  field: SemanticField;
  /** "native" if it arose in this tongue, else the language id it was borrowed from */
  origin: string;
  /** the turn it was borrowed on; 0 if native */
  turn: number;
}

export interface Lexicon {
  /** geography tags this language is adapted to; drives local fit */
  bias: GeoTag[];
  /** flat projection of entries, kept in sync — the words this tongue carries */
  words: string[];
  /** the rich lexicon: every word with its field and etymology */
  entries: WordEntry[];
  /** field strength 0..1 — how deeply this tongue lives in each lexical field */
  fields: Record<SemanticField, number>;
}

/** Rebuild the flat word projection from the rich entries. Call after any entry change. */
export function rebuildWords(lex: Lexicon): void {
  lex.words = lex.entries.map((e) => e.word);
}

// Grammar: the structural skeleton of a tongue. Two tongues can share a lexicon
// and still be structurally alien; this is what makes rivals feel like other
// minds, not other word-lists.
export type WordOrder = "SOV" | "SVO" | "VSO" | "SVO/SOV" | "V/SOV";
export type Inflection = "isolating" | "agglutinative" | "fusional";
export type GenderSystem = "none" | "natural" | "masc-fem" | "animacy";
export type NumberSystem = "none" | "sg-pl" | "sg-dual-pl";
export type CaseSystem = "none" | "accusative" | "ergative" | "rich";

export interface Grammar {
  order: WordOrder;
  inflection: Inflection;
  gender: GenderSystem;
  number: NumberSystem;
  case: CaseSystem;
  /** 0..1 — how much a word grows tails: affixes, compounding, reduplication */
  agglutination: number;
}

export interface Language {
  id: string;
  name: string;
  origin: string;
  parent: string | null;
  isDialect: boolean;
  /** independent rivals can spread on their own; dialects of the player's tongue are kin */
  isRival: boolean;
  /** born of two tongues fusing at a place of contact — a creole */
  isCreole: boolean;
  lexicon: Lexicon;
  /** the structural skeleton — word order, inflection, gender, number, case */
  grammar: Grammar;
  prestige: number;
  /** total speakers across all locations (derived each turn) */
  speakers: number;
  /** locations where this language is the dominant tongue */
  strongholds: string[];
  /** locations where a dialect of this language has formed */
  dialects: string[];
  /** mean drift distance of its fringe locations, 0..1 */
  driftMean: number;
  /** fraction of its locations that are fringe/dialectal, 0..1 */
  overextension: number;
  /** salience earned last turn (for the player's tongue) */
  salienceEarned: number;
  // --- Rival agency ----------------------------------------------------------
  /** the rival's own salience pool, earned each turn and spent on its own tiers */
  salience: number;
  /** tiers this tongue has bought for itself — rivals invest like the player does */
  invested: Upgrades;
  /** what this rival is doing about it */
  stance: RivalStance;
  /** the turn the current stance was adopted — stance commitment is measured from here */
  stanceSince: number;
  /** stronghold count as of the previous recompute — loss of ground is detected by comparison */
  prevStrongholds: number;
  alive: boolean;
}

export type UpgradeBranch = "sound" | "form" | "meaning";

export interface Upgrades {
  sound: number;
  form: number;
  meaning: number;
}

/**
 * What a rival tongue is doing about it. Rivals commit to a stance for a few
 * turns at a time — commitment reads as character, and it makes the ecology
 * legible: you can watch a rival dig in, watch it push, watch it lean on a
 * stronger neighbour.
 */
export type RivalStance = "expand" | "consolidate" | "compete" | "borrow";

export interface NewsItem {
  turn: number;
  text: string;
}

export interface GameState {
  name: string;
  seed: number;
  turn: number;
  locations: Location[];
  edges: ContactEdge[];
  languages: Language[];
  playerLanguage: string;
  salience: number;
  upgrades: Upgrades;
  news: NewsItem[];
  /** win/lose: null while running, else the deciding language id + reason */
  outcome: { winner: string; reason: string } | null;
  /** world population total, for dominance fractions */
  worldSpeakers: number;
}

export const DOMINANCE_FRACTION = 0.55; // a tongue "holds" a location above this share
export const WIN_DOMINANCE = 0.45; // world-wide speaker share to win by dominance
export const LOSE_FRACTION = 0.04; // below this world share, your tongue is displaced
export const ABSORB_THRESHOLD = 0.85; // a rival below this share of the world is absorbed
export const MAX_TIER = 5;
