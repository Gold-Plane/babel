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

export interface Lexicon {
  /** geography tags this language is adapted to; drives local fit */
  bias: GeoTag[];
  /** the flavour words this language carries — derived from geography, never pasted */
  words: string[];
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
  alive: boolean;
}

export type UpgradeBranch = "sound" | "form" | "meaning";

export interface Upgrades {
  sound: number;
  form: number;
  meaning: number;
}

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
