#!/usr/bin/env node
// Babel — the CLI. Seed a world, race the ecology, watch the isoglosses move.

import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { generateWorld } from "../core/worldgen.js";
import { advanceTurn, applyUpgrade, upgradeCost, setPlayerLanguage } from "../core/sim.js";
import { whyAt, whyDrift, whyOverextension, whyLanguage, whyContact } from "../core/explain.js";
import { saveGame, loadGame, listSaves } from "../core/save.js";
import { GameState, Upgrades } from "../core/types.js";
import {
  renderMap,
  renderLegend,
  renderStatus,
  renderNews,
  renderLanguage,
  renderLocation,
} from "./views.js";

let state: GameState | null = null;

const HELP = `
Babel — a deterministic language-spread strategy sim.

  world
    new <name> [seed]        seed a new world (seed optional)
    load <name>              load a saved world
    save [name]              save the current world
    saves                    list saved worlds

  look
    map                      the world map, tinted by dominant tongue
    legend                   every tongue and its colour
    status                   turn, salience, upgrades, outcome
    news [n]                 the last n news items (default 12)
    inspect <tongue>         a tongue's detail card
    place <place>            a place's detail card
    why <tongue> <place>     why this tongue has this uptake here
    whydrift <tongue>        which places are pulling away
    whyover <tongue>         which fringes cost value
    whycontact <tongue>      intelligibility and cognates with other tongues

  play
    pick <tongue>            take up a tongue as your own
    upgrade <sound|form|meaning>   spend salience to deepen a branch
    step <n>                 advance n turns (default 1)
    run [n]                  let time flow up to n turns (default 50) or until it ends
    observe [seed] [n]       the observatory: run a seeded world with no player,
                             watching the ecology resolve (default 60 turns)
    quit                     leave

The engine is deterministic: same seed, same universe, same history.
`;

function requireState(): GameState | null {
  if (state) return state;
  console.log("No world loaded. Use `new <name> [seed]` or `load <name>`.");
  return null;
}

function findLang(s: GameState, arg: string | undefined) {
  if (!arg) return null;
  return (
    s.languages.find((l) => l.id === arg) ??
    s.languages.find((l) => l.name.toLowerCase() === arg.toLowerCase()) ??
    s.languages.find((l) => l.name.toLowerCase().startsWith(arg.toLowerCase())) ??
    null
  );
}

function findLoc(s: GameState, arg: string | undefined) {
  if (!arg) return null;
  return (
    s.locations.find((l) => l.id === arg) ??
    s.locations.find((l) => l.name.toLowerCase() === arg.toLowerCase()) ??
    s.locations.find((l) => l.name.toLowerCase().startsWith(arg.toLowerCase())) ??
    null
  );
}

function doStep(s: GameState, n: number): void {
  for (let i = 0; i < n; i++) {
    if (s.outcome) break;
    advanceTurn(s);
  }
}

function handle(line: string): boolean {
  const parts = line.trim().split(/\s+/);
  const cmd = (parts[0] ?? "").toLowerCase();
  const args = parts.slice(1);
  if (cmd === "" ) return true;

  switch (cmd) {
    case "quit":
    case "exit":
    case "q":
      return false;

    case "help":
    case "?":
      console.log(HELP);
      return true;

    case "new": {
      const name = args[0] ?? "untitled";
      const seed = args[1] ? parseInt(args[1], 10) : Math.floor(Math.random() * 1e9);
      state = generateWorld(name, seed);
      console.log(`Seeded "${name}" (seed ${seed}). ${state.languages.length} tongues, ${state.locations.length} places.`);
      console.log(renderStatus(state));
      return true;
    }

    case "load": {
      const name = args[0];
      if (!name) {
        console.log("Saves: " + (listSaves().join(", ") || "(none)"));
        return true;
      }
      const loaded = loadGame(name);
      if (!loaded) {
        console.log(`No save "${name}".`);
        return true;
      }
      state = loaded;
      console.log(`Loaded "${name}".`);
      console.log(renderStatus(state));
      return true;
    }

    case "save": {
      const s = requireState();
      if (!s) return true;
      const name = args[0] ?? s.name;
      const path = saveGame(s, name);
      console.log(`Saved to ${path}`);
      return true;
    }

    case "saves": {
      const list = listSaves();
      console.log(list.length ? "Saves: " + list.join(", ") : "(no saves)");
      return true;
    }

    case "map": {
      const s = requireState();
      if (!s) return true;
      console.log(renderMap(s));
      return true;
    }

    case "legend":
    case "languages": {
      const s = requireState();
      if (!s) return true;
      console.log(renderLegend(s));
      return true;
    }

    case "status": {
      const s = requireState();
      if (!s) return true;
      console.log(renderStatus(s));
      return true;
    }

    case "news": {
      const s = requireState();
      if (!s) return true;
      const n = args[0] ? parseInt(args[0], 10) : 12;
      console.log(renderNews(s, n));
      return true;
    }

    case "inspect": {
      const s = requireState();
      if (!s) return true;
      const lang = findLang(s, args[0]);
      if (!lang) {
        console.log("No such tongue. Try `legend`.");
        return true;
      }
      console.log(renderLanguage(s, lang.id));
      return true;
    }

    case "place": {
      const s = requireState();
      if (!s) return true;
      const loc = findLoc(s, args[0]);
      if (!loc) {
        console.log("No such place. Try `map`.");
        return true;
      }
      console.log(renderLocation(s, loc.id));
      return true;
    }

    case "why": {
      const s = requireState();
      if (!s) return true;
      const lang = findLang(s, args[0]);
      const loc = findLoc(s, args[1]);
      if (!lang || !loc) {
        console.log("Usage: why <tongue> <place>");
        return true;
      }
      for (const l of whyAt(s, lang.id, loc.id).lines) console.log(l);
      return true;
    }

    case "whydrift": {
      const s = requireState();
      if (!s) return true;
      const lang = findLang(s, args[0]);
      if (!lang) {
        console.log("Usage: whydrift <tongue>");
        return true;
      }
      for (const l of whyDrift(s, lang.id).lines) console.log(l);
      return true;
    }

    case "whyover": {
      const s = requireState();
      if (!s) return true;
      const lang = findLang(s, args[0]);
      if (!lang) {
        console.log("Usage: whyover <tongue>");
        return true;
      }
      for (const l of whyOverextension(s, lang.id).lines) console.log(l);
      return true;
    }

    case "whycontact": {
      const s = requireState();
      if (!s) return true;
      const lang = findLang(s, args[0]);
      if (!lang) {
        console.log("Usage: whycontact <tongue>");
        return true;
      }
      for (const l of whyContact(s, lang.id).lines) console.log(l);
      return true;
    }

    case "pick": {
      const s = requireState();
      if (!s) return true;
      const lang = findLang(s, args[0]);
      if (!lang) {
        console.log("No such tongue. Try `legend`.");
        return true;
      }
      setPlayerLanguage(s, lang.id);
      console.log(`You take up ${lang.name}.`);
      return true;
    }

    case "upgrade": {
      const s = requireState();
      if (!s) return true;
      const branch = (args[0] ?? "").toLowerCase() as keyof Upgrades;
      if (!["sound", "form", "meaning"].includes(branch)) {
        console.log("Usage: upgrade <sound|form|meaning>");
        return true;
      }
      const tier = s.upgrades[branch];
      const cost = upgradeCost(branch, tier);
      if (applyUpgrade(s, branch)) {
        console.log(`${branch} deepened to tier ${tier + 1}. Salience now ${Math.round(s.salience)}.`);
      } else {
        console.log(`Cannot deepen ${branch} (tier ${tier}, cost ${cost}, you have ${Math.round(s.salience)}).`);
      }
      return true;
    }

    case "step": {
      const s = requireState();
      if (!s) return true;
      const n = args[0] ? parseInt(args[0], 10) : 1;
      doStep(s, n);
      console.log(renderStatus(s));
      const news = renderNews(s, n);
      if (news !== "Nothing reported yet.") console.log(news);
      return true;
    }

    case "run": {
      const s = requireState();
      if (!s) return true;
      const n = args[0] ? parseInt(args[0], 10) : 50;
      let ran = 0;
      while (ran < n && !s.outcome) {
        advanceTurn(s);
        ran++;
        const player = s.languages.find((l) => l.id === s.playerLanguage)!;
        const share = Math.round((player.speakers / (s.worldSpeakers || 1)) * 100);
        console.log(`t${s.turn}: you ${Math.round(player.speakers)} (${share}%) · salience +${Math.round(player.salienceEarned)} · ${s.languages.filter((l) => l.alive).length} tongues alive`);
        for (const it of s.news.slice(-3)) console.log(`  ${it.text}`);
      }
      console.log(renderStatus(s));
      return true;
    }

    case "observe": {
      // The observatory: the same engine, no hands on the knobs. Seed a world
      // and watch the ecology resolve on its own — the pure simulation mode.
      const seed = args[0] ? parseInt(args[0], 10) : Math.floor(Math.random() * 1e9);
      const maxTurns = args[1] ? parseInt(args[1], 10) : 60;
      const s = generateWorld("observe", seed);
      console.log(`Observing seed ${seed} — no player, no upgrades, just the ecology running its course.`);
      let ran = 0;
      while (ran < maxTurns && !s.outcome) {
        advanceTurn(s);
        ran++;
        const alive = s.languages.filter((l) => l.alive);
        const shares = alive
          .map((l) => `${l.name.slice(0, 7)} ${Math.round((l.speakers / (s.worldSpeakers || 1)) * 100)}%`)
          .join("  ");
        console.log(`t${s.turn}: ${shares} · ${alive.length} tongues`);
        for (const it of s.news.slice(-2)) console.log(`  ${it.text}`);
      }
      console.log(renderStatus(s));
      return true;
    }

    default: {
      console.log(`Unknown command "${cmd}". Try \`help\`.`);
      return true;
    }
  }
}

async function main(): Promise<void> {
  console.log("Babel — a deterministic language-spread strategy sim. Type `help`.");
  const rl = createInterface({ input, output });
  let running = true;
  while (running) {
    let line: string;
    try {
      line = await rl.question(state ? `babel[t${state?.turn}]> ` : "babel> ");
    } catch {
      break;
    }
    try {
      running = handle(line);
    } catch (err) {
      console.log(`Error: ${(err as Error).message}`);
    }
  }
  rl.close();
  console.log("Farewell.");
}

main();
