// Babel — save/load. Versioned JSON under saves/.

import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, unlinkSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { GameState } from "./types.js";

const SAVE_VERSION = 1;

function savesDir(): string {
  // resolves to <repo>/saves regardless of cwd
  const here = dirname(fileURLToPath(import.meta.url));
  // dist/core/save.js -> repo root is ../../
  return join(here, "..", "..", "saves");
}

export function saveGame(state: GameState, name: string): string {
  const dir = savesDir();
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  const path = join(dir, `${name}.json`);
  const payload = { version: SAVE_VERSION, state };
  writeFileSync(path, JSON.stringify(payload, null, 2), "utf8");
  return path;
}

export function loadGame(name: string): GameState | null {
  const path = join(savesDir(), `${name}.json`);
  if (!existsSync(path)) return null;
  try {
    const raw = readFileSync(path, "utf8");
    const payload = JSON.parse(raw);
    if (payload.version !== SAVE_VERSION) return null;
    return payload.state as GameState;
  } catch {
    return null;
  }
}

export function listSaves(): string[] {
  const dir = savesDir();
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => f.replace(/\.json$/, ""));
}

export function deleteSave(name: string): boolean {
  const path = join(savesDir(), `${name}.json`);
  if (!existsSync(path)) return false;
  unlinkSync(path);
  return true;
}
