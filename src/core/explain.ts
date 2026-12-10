// Babel — explain. Every visible number is a projection; this names the causes.

import { GameState } from "./types.js";
import { geoFit } from "./geography.js";
import { mutualIntelligibility, computeFocus } from "./sim.js";

export interface WhyResult {
  lines: string[];
}

/** Why does this tongue have this uptake at this place? */
export function whyAt(state: GameState, langId: string, locId: string): WhyResult {
  const lang = state.languages.find((l) => l.id === langId);
  const loc = state.locations.find((l) => l.id === locId);
  if (!lang || !loc) return { lines: ["No such tongue or place."] };

  const lines: string[] = [];
  const n = loc.speakers[lang.id] ?? 0;
  const share = loc.totalSpeakers > 0 ? n / loc.totalSpeakers : 0;
  lines.push(`${lang.name} at ${loc.name}: ${Math.round(n)} speakers (${Math.round(share * 100)}% of the ${Math.round(loc.totalSpeakers)} here).`);

  // Incoming pull from neighbours.
  const neighbours = state.edges.filter((e) => e.from === locId || e.to === locId);
  lines.push("Contact:");
  for (const e of neighbours) {
    const otherId = e.from === locId ? e.to : e.from;
    const other = state.locations.find((l) => l.id === otherId)!;
    const otherN = other.speakers[lang.id] ?? 0;
    if (otherN <= 0) continue;
    const fit = geoFit(lang.lexicon.bias, loc.geo);
    lines.push(
      `  from ${other.name} (${e.type}, strength ${e.strength.toFixed(2)}): ${Math.round(otherN)} speakers nearby, geography fit ${(fit * 100).toFixed(0)}%.`,
    );
  }

  // Geography fit summary.
  const fit = geoFit(lang.lexicon.bias, loc.geo);
  lines.push(`Geography: ${loc.geo.join(", ") || "open"} — fit ${(fit * 100).toFixed(0)}% for this tongue's bias (${lang.lexicon.bias.join(", ")}).`);

  // Drift.
  const d = loc.drift[lang.id] ?? 0;
  if (d > 0) {
    lines.push(`Drift: this place's variant of ${lang.name} has drifted ${(d * 100).toFixed(0)}% from the core.`);
  }

  // Prestige.
  lines.push(`Prestige of ${lang.name}: ${lang.prestige}.`);

  // Rival agenda — and whether this place is where it is pushing.
  if (lang.id !== state.playerLanguage && lang.alive) {
    const focus = computeFocus(lang, state, lang.stance);
    const here = focus.get(locId);
    lines.push(
      `Agenda: ${lang.name} is in ${lang.stance} stance (since t${lang.stanceSince})` +
        (here ? ` — and it is pushing here this turn (focus ×${here.toFixed(2)}).` : "."),
    );
  }

  return { lines };
}

/** Why is this tongue drifting? Which places are pulling away? */
export function whyDrift(state: GameState, langId: string): WhyResult {
  const lang = state.languages.find((l) => l.id === langId);
  if (!lang) return { lines: ["No such tongue."] };
  const lines: string[] = [];
  lines.push(`${lang.name} drift — mean ${(lang.driftMean * 100).toFixed(0)}%, overextension ${(lang.overextension * 100).toFixed(0)}%.`);

  const drifting = state.locations
    .filter((l) => (l.drift[lang.id] ?? 0) > 0.1)
    .sort((a, b) => (b.drift[lang.id] ?? 0) - (a.drift[lang.id] ?? 0));

  if (drifting.length === 0) {
    lines.push("No place has drifted yet — speech is cohesive.");
    return { lines };
  }

  lines.push("Places pulling away:");
  for (const l of drifting.slice(0, 8)) {
    const d = l.drift[lang.id] ?? 0;
    const iso = isolationOf(state, l.id);
    lines.push(
      `  ${l.name} (${l.geo.join(", ")}): drift ${(d * 100).toFixed(0)}%, isolation ${(iso * 100).toFixed(0)}%.`,
    );
  }
  return { lines };
}

/** Why is this tongue overextended? Which fringes cost value? */
export function whyOverextension(state: GameState, langId: string): WhyResult {
  const lang = state.languages.find((l) => l.id === langId);
  if (!lang) return { lines: ["No such tongue."] };
  const lines: string[] = [];
  lines.push(
    `${lang.name} overextension: ${(lang.overextension * 100).toFixed(0)}% of its ${lang.strongholds.length + lang.dialects.length} places are fringe. Cohesion penalty cuts salience by ~${Math.round(lang.overextension * 50)}%.`,
  );
  if (lang.dialects.length === 0) {
    lines.push("No dialectal fringes yet — reach is still cohesive.");
    return { lines };
  }
  lines.push("Dialectal fringes:");
  for (const id of lang.dialects.slice(0, 8)) {
    const l = state.locations.find((x) => x.id === id)!;
    lines.push(`  ${l.name} (${l.geo.join(", ")}) — drift ${((l.drift[lang.id] ?? 0) * 100).toFixed(0)}%.`);
  }
  return { lines };
}

function isolationOf(state: GameState, locId: string): number {
  const strengths = state.edges
    .filter((e) => e.from === locId || e.to === locId)
    .map((e) => e.strength);
  if (strengths.length === 0) return 1;
  const avg = strengths.reduce((s, n) => s + n, 0) / strengths.length;
  return Math.max(0, 1 - avg);
}

export function whyLanguage(state: GameState, langId: string): WhyResult {
  const lang = state.languages.find((l) => l.id === langId);
  if (!lang) return { lines: ["No such tongue."] };
  const lines: string[] = [];
  lines.push(`${lang.name}${lang.isDialect ? " (dialect)" : ""}${lang.isCreole ? " (creole)" : ""}${lang.parent ? ` — branched from ${state.languages.find((l) => l.id === lang.parent)?.name}` : ""}`);
  lines.push(`  Origin: ${state.locations.find((l) => l.id === lang.origin)?.name}`);
  lines.push(`  Speakers: ${Math.round(lang.speakers)} (${Math.round((lang.speakers / (state.worldSpeakers || 1)) * 100)}% of the world)`);
  lines.push(`  Strongholds: ${lang.strongholds.length}  Fringes: ${lang.dialects.length}  Overextension: ${(lang.overextension * 100).toFixed(0)}%`);
  lines.push(`  Prestige: ${lang.prestige}  Drift mean: ${(lang.driftMean * 100).toFixed(0)}%`);
  // Rival agency — what this tongue is doing about it.
  if (lang.id !== state.playerLanguage) {
    const inv = lang.invested;
    const flavor: Record<string, string> = {
      expand: "pushing at the frontier",
      consolidate: "digging in at home",
      borrow: "leaning on an intelligible neighbour",
      compete: "holding its ground",
    };
    lines.push(
      `  Agenda: ${lang.stance} since t${lang.stanceSince} — ${flavor[lang.stance] ?? lang.stance}. ` +
        `Invested: sound ${inv.sound}, form ${inv.form}, meaning ${inv.meaning}. Banks ${Math.round(lang.salience)} salience.`,
    );
  }
  // Grammar — the structural skeleton.
  const g = lang.grammar;
  lines.push(
    `  Grammar: ${g.order} order, ${g.inflection}, ${g.gender === "none" ? "no gender" : g.gender + " gender"}, ` +
      `${g.number === "none" ? "no number" : g.number}, ${g.case === "none" ? "no case" : g.case + " case"}, agglutination ${(g.agglutination * 100).toFixed(0)}%.`,
  );
  // Lexical fields — where this tongue lives deeply.
  const strongFields = Object.entries(lang.lexicon.fields)
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([f, v]) => `${f} ${(v * 100).toFixed(0)}%`);
  lines.push(`  Lexical fields: ${strongFields.join(", ") || "none"}.`);
  lines.push(`  Bias: ${lang.lexicon.bias.join(", ")}`);
  // Borrowing traces — words lifted from other tongues, with source and turn.
  const borrowed = lang.lexicon.entries.filter((e) => e.origin !== "native");
  if (borrowed.length) {
    const traces = borrowed
      .slice(0, 6)
      .map((e) => `"${e.word}" from ${state.languages.find((l) => l.id === e.origin)?.name ?? e.origin} (t${e.turn})`);
    lines.push(`  Borrowed: ${traces.join(", ")}${borrowed.length > 6 ? ` +${borrowed.length - 6} more` : ""}.`);
  }
  lines.push(`  Words: ${lang.lexicon.words.slice(0, 8).join(", ")}…`);
  return { lines };
}

/** Why is this tongue intelligible (or alien) to the others? Cognates and structure. */
export function whyContact(state: GameState, langId: string): WhyResult {
  const lang = state.languages.find((l) => l.id === langId);
  if (!lang) return { lines: ["No such tongue."] };
  const lines: string[] = [];
  lines.push(`${lang.name} in contact — mutual intelligibility with other tongues:`);
  const wa = new Set(lang.lexicon.words);
  const others = state.languages.filter((l) => l.id !== lang.id && l.alive);
  const withMI = others
    .map((o) => ({ o, mi: mutualIntelligibility(lang, o) }))
    .sort((a, b) => b.mi - a.mi);
  if (withMI.length === 0) {
    lines.push("  No other tongue lives — it stands alone.");
    return { lines };
  }
  for (const { o, mi } of withMI.slice(0, 6)) {
    const shared = o.lexicon.words.filter((w) => wa.has(w)).length;
    lines.push(`  ${o.name}: intelligibility ${(mi * 100).toFixed(0)}%, ${shared} cognate words.`);
  }
  return { lines };
}
