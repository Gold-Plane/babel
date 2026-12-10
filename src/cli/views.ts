// Babel — CLI rendering. The map is the command screen; colour carries uptake.

import { GameState, Language, Location } from "../core/types.js";

const PALETTE = [
  "\x1b[36m", // cyan
  "\x1b[35m", // magenta
  "\x1b[33m", // yellow
  "\x1b[32m", // green
  "\x1b[34m", // blue
  "\x1b[31m", // red
  "\x1b[96m", // bright cyan
  "\x1b[95m", // bright magenta
  "\x1b[93m", // bright yellow
  "\x1b[92m", // bright green
  "\x1b[94m", // bright blue
  "\x1b[91m", // bright red
];
const RESET = "\x1b[0m";
const BOLD = "\x1b[1m";
const DIM = "\x1b[2m";

function colorFor(langIndex: number): string {
  return PALETTE[langIndex % PALETTE.length];
}

function langColor(state: GameState, langId: string): string {
  const idx = state.languages.findIndex((l) => l.id === langId);
  return idx >= 0 ? colorFor(idx) : "";
}

function dominantLang(state: GameState, loc: Location): Language | null {
  let best: Language | null = null;
  let bestN = 0;
  for (const [lid, n] of Object.entries(loc.speakers)) {
    if (n > bestN) {
      bestN = n;
      best = state.languages.find((l) => l.id === lid) ?? null;
    }
  }
  return best;
}

function abbr(name: string): string {
  return name.slice(0, 4);
}

/** The map as a coloured grid: each cell is a place, tinted by its dominant tongue. */
export function renderMap(state: GameState): string {
  const W = 6;
  const lines: string[] = [];
  lines.push(`${BOLD}The known world${RESET} — turn ${state.turn}, ${state.locations.length} places, ${Math.round(state.worldSpeakers)} speakers.`);
  lines.push("");

  const cellW = 16;
  for (let y = 0; y < 4; y++) {
    const row = state.locations.filter((l) => l.y === y).sort((a, b) => a.x - b.x);
    let line = "";
    for (const l of row) {
      const dom = dominantLang(state, l);
      const c = dom ? langColor(state, dom.id) : "";
      const name = l.name.slice(0, 7).padEnd(7);
      const lab = dom ? `${abbr(dom.name)}`.padEnd(4) : "----";
      const n = dom ? `${Math.round(l.speakers[dom.id] ?? 0)}`.padStart(5) : "    0";
      const cell = `${c}${name} ${lab} ${n}${RESET}`;
      line += cell + "  ";
    }
    lines.push(line);
  }

  lines.push("");
  lines.push(`${DIM}Each cell: place · dominant tongue · its speakers here.${RESET}`);
  return lines.join("\n");
}

/** Legend: which colour is which tongue. */
export function renderLegend(state: GameState): string {
  const lines: string[] = [`${BOLD}Tongues${RESET}`];
  state.languages.forEach((lang, i) => {
    const c = colorFor(i);
    const mark = lang.id === state.playerLanguage ? " ★" : "";
    const dead = lang.alive ? "" : `${DIM} (finished)${RESET}`;
    const stance = lang.alive && lang.id !== state.playerLanguage && lang.stance ? ` · ${lang.stance}` : "";
    lines.push(
      `  ${c}■ ${lang.name}${mark}${RESET}${c}${abbr(lang.name)}${RESET} — ${Math.round(lang.speakers)} speakers, ${lang.strongholds.length} strongholds, ${lang.dialects.length} fringes${stance}${dead}`,
    );
  });
  return lines.join("\n");
}

/** Detailed status: turn, salience, upgrades, outcome. */
export function renderStatus(state: GameState): string {
  const player = state.languages.find((l) => l.id === state.playerLanguage)!;
  const lines: string[] = [];
  lines.push(`${BOLD}${state.name}${RESET} — seed ${state.seed}, turn ${state.turn}`);
  lines.push(`Your tongue: ${BOLD}${player.name}${RESET} — ${Math.round(player.speakers)} speakers (${Math.round((player.speakers / (state.worldSpeakers || 1)) * 100)}% of the world)`);
  lines.push(`Salience: ${BOLD}${Math.round(state.salience)}${RESET} (+${Math.round(player.salienceEarned)}/turn)`);
  lines.push(`Upgrades: sound ${state.upgrades.sound} · form ${state.upgrades.form} · meaning ${state.upgrades.meaning}`);
  lines.push(`World: ${Math.round(state.worldSpeakers)} speakers across ${state.locations.length} places, ${state.languages.filter((l) => l.alive).length} tongues alive`);
  if (state.outcome) {
    lines.push("");
    if (state.outcome.winner === state.playerLanguage) {
      lines.push(`${BOLD}\x1b[32mVICTORY${RESET} — ${state.outcome.reason}`);
    } else if (state.outcome.winner === "") {
      lines.push(`${BOLD}\x1b[31mDEFEAT${RESET} — ${state.outcome.reason}`);
    } else {
      const w = state.languages.find((l) => l.id === state.outcome!.winner);
      lines.push(`${BOLD}\x1b[33mENDED${RESET} — ${w?.name ?? "someone"} wins. ${state.outcome.reason}`);
    }
  }
  return lines.join("\n");
}

/** Recent news. */
export function renderNews(state: GameState, n: number): string {
  const items = state.news.slice(-n);
  if (items.length === 0) return "Nothing reported yet.";
  return items.map((it) => `${DIM}t${it.turn}${RESET} ${it.text}`).join("\n");
}

/** A language's detail card. */
export function renderLanguage(state: GameState, langId: string): string {
  const lang = state.languages.find((l) => l.id === langId);
  if (!lang) return "No such tongue.";
  const idx = state.languages.findIndex((l) => l.id === langId);
  const c = colorFor(idx);
  const lines: string[] = [];
  lines.push(`${c}${BOLD}${lang.name}${RESET}${lang.isDialect ? " (dialect)" : ""}`);
  lines.push(`  Origin: ${state.locations.find((l) => l.id === lang.origin)?.name}`);
  if (lang.parent) lines.push(`  Branched from: ${state.languages.find((l) => l.id === lang.parent)?.name}`);
  lines.push(`  Speakers: ${Math.round(lang.speakers)} (${Math.round((lang.speakers / (state.worldSpeakers || 1)) * 100)}% of world)`);
  lines.push(`  Strongholds: ${lang.strongholds.length} · Fringes: ${lang.dialects.length} · Overextension: ${(lang.overextension * 100).toFixed(0)}%`);
  lines.push(`  Prestige: ${lang.prestige} · Drift mean: ${(lang.driftMean * 100).toFixed(0)}%`);
  if (lang.id !== state.playerLanguage && lang.alive && lang.stance) {
    const inv = lang.invested;
    lines.push(
      `  Agenda: ${lang.stance} since t${lang.stanceSince} · invested sound ${inv.sound} / form ${inv.form} / meaning ${inv.meaning} · banks ${Math.round(lang.salience)} salience`,
    );
  }
  lines.push(`  Bias: ${lang.lexicon.bias.join(", ")}`);
  lines.push(`  Words: ${lang.lexicon.words.slice(0, 10).join(", ")}`);
  return lines.join("\n");
}

/** A place's detail card. */
export function renderLocation(state: GameState, locId: string): string {
  const loc = state.locations.find((l) => l.id === locId);
  if (!loc) return "No such place.";
  const lines: string[] = [];
  lines.push(`${BOLD}${loc.name}${RESET} (${loc.geo.join(", ")}) — pop ${loc.population}, ${Math.round(loc.totalSpeakers)} speakers here`);
  for (const [lid, n] of Object.entries(loc.speakers).sort((a, b) => b[1] - a[1])) {
    const lang = state.languages.find((l) => l.id === lid);
    if (!lang) continue;
    const c = langColor(state, lid);
    const d = loc.drift[lid] ?? 0;
    lines.push(`  ${c}■ ${lang.name}${RESET}: ${Math.round(n)} speakers${d > 0.1 ? ` ${DIM}(drift ${(d * 100).toFixed(0)}%)${RESET}` : ""}`);
  }
  return lines.join("\n");
}
