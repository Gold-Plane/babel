// Balance probe: run seeds with no play and with a scripted play, report outcomes.
import { generateWorld } from "../core/worldgen.js";
import { advanceTurn, applyUpgrade, upgradeCost } from "../core/sim.js";
import { GameState } from "../core/types.js";

function runNoPlay(seed: number, maxTurns = 60): { turn: number; reason: string; share: number; winner: string; playerId: string } {
  const s = generateWorld("probe", seed);
  while (!s.outcome && s.turn < maxTurns) advanceTurn(s);
  const player = s.languages.find((l) => l.id === s.playerLanguage)!;
  return {
    turn: s.turn,
    reason: s.outcome?.reason ?? "stalemate",
    share: player.speakers / (s.worldSpeakers || 1),
    winner: s.outcome?.winner ?? "",
    playerId: s.playerLanguage,
  };
}

function runScripted(seed: number, maxTurns = 60): { turn: number; reason: string; share: number; winner: string; playerId: string } {
  const s = generateWorld("probe", seed);
  // Scripted play: buy sound first, then form, then meaning, whenever affordable.
  const order = ["sound", "sound", "form", "sound", "meaning", "form", "sound", "meaning", "form", "meaning"] as const;
  let oi = 0;
  while (!s.outcome && s.turn < maxTurns) {
    // Try to spend before advancing.
    while (oi < order.length) {
      const branch = order[oi];
      const cost = upgradeCost(branch, s.upgrades[branch]);
      if (s.salience >= cost) {
        applyUpgrade(s, branch);
        oi++;
      } else break;
    }
    advanceTurn(s);
  }
  const player = s.languages.find((l) => l.id === s.playerLanguage)!;
  return {
    turn: s.turn,
    reason: s.outcome?.reason ?? "stalemate",
    share: player.speakers / (s.worldSpeakers || 1),
    winner: s.outcome?.winner ?? "",
    playerId: s.playerLanguage,
  };
}

const seeds = [69, 7, 42, 1207, 2026, 53, 19, 47, 5, 31, 88, 271];
console.log("seed | NO-PLAY turn/share/result | SCRIPTED turn/share/result");
let npWin = 0, scWin = 0, scTurnSum = 0, scShareSum = 0;
for (const seed of seeds) {
  const np = runNoPlay(seed);
  const sc = runScripted(seed);
  const npRes = np.winner === np.playerId ? "WIN " : np.winner === "" ? "LOSS" : "brkr";
  const scRes = sc.winner === sc.playerId ? "WIN " : sc.winner === "" ? "LOSS" : "brkr";
  if (np.winner === np.playerId) npWin++;
  if (sc.winner === sc.playerId) { scWin++; scTurnSum += sc.turn; scShareSum += sc.share; }
  console.log(
    `${String(seed).padStart(4)} | t${String(np.turn).padStart(2)} ${(np.share * 100).toFixed(0).padStart(2)}% ${npRes} ${np.reason.slice(0, 26).padEnd(26)} | t${String(sc.turn).padStart(2)} ${(sc.share * 100).toFixed(0).padStart(2)}% ${scRes}`,
  );
}
console.log(`\nNo-play: ${npWin}/${seeds.length} player wins (rest: displaced or creole wins breaker)`);
console.log(`Scripted: ${scWin}/${seeds.length} win, avg win turn ${(scTurnSum / Math.max(1, scWin)).toFixed(1)}, avg share ${(scShareSum / Math.max(1, scWin) * 100).toFixed(0)}%`);
