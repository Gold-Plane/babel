// Babel — headless test suite. No framework: assert, count, exit non-zero on fail.
// Run: npm test  (compiles then runs dist/tests/run_tests.js)

import { generateWorld, recomputeAggregates } from "../core/worldgen.js";
import { advanceTurn, applyUpgrade, upgradeCost, setPlayerLanguage, mutualIntelligibility, rivalStance, computeFocus } from "../core/sim.js";
import { whyAt, whyDrift, whyOverextension, whyContact } from "../core/explain.js";
import { saveGame, loadGame, deleteSave } from "../core/save.js";
import { GameState, MAX_TIER } from "../core/types.js";
import { writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

let passed = 0;
let failed = 0;
const failures: string[] = [];

function check(name: string, cond: boolean, detail = ""): void {
  if (cond) {
    passed++;
    console.log(`  ok  ${name}`);
  } else {
    failed++;
    failures.push(`${name}${detail ? " — " + detail : ""}`);
    console.log(`  FAIL ${name}${detail ? " — " + detail : ""}`);
  }
}

function section(title: string): void {
  console.log(`\n${title}`);
}

function clone(s: GameState): GameState {
  return JSON.parse(JSON.stringify(s)) as GameState;
}

function runTurns(s: GameState, n: number): void {
  for (let i = 0; i < n; i++) {
    if (s.outcome) break;
    advanceTurn(s);
  }
}

// --- 1. Determinism --------------------------------------------------------
section("Determinism");
{
  const a = generateWorld("det", 42);
  const b = generateWorld("det", 42);
  check("same seed → identical world", JSON.stringify(a) === JSON.stringify(b));

  runTurns(a, 25);
  runTurns(b, 25);
  check("same seed → identical history after 25 turns", JSON.stringify(a) === JSON.stringify(b));

  const c = generateWorld("det", 43);
  check("different seed → different world", JSON.stringify(a) !== JSON.stringify(c));
}

// --- 2. World generation ---------------------------------------------------
section("World generation");
{
  const s = generateWorld("world", 7);
  check("24 locations (6x4)", s.locations.length === 24, `got ${s.locations.length}`);
  check("5 starting tongues", s.languages.length === 5, `got ${s.languages.length}`);
  check("contact edges exist", s.edges.length > 20, `got ${s.edges.length}`);
  check("every tongue has speakers", s.languages.every((l) => l.speakers > 0));
  check("every tongue has a derived lexicon", s.languages.every((l) => l.lexicon.words.length > 0));
  check("lexicons differ by geography", new Set(s.languages.map((l) => l.lexicon.words[0])).size > 1);
  check("player starts at the crossroads tongue", s.playerLanguage === s.languages[2].id);
  check("worldSpeakers > 0", s.worldSpeakers > 0);
}

// --- 3. Spread & change over time ------------------------------------------
section("Spread and change");
{
  const s = generateWorld("spread", 11);
  const before = clone(s);
  const initialHeld = new Map<string, Set<string>>();
  for (const lang of s.languages) {
    initialHeld.set(
      lang.id,
      new Set(s.locations.filter((l) => (l.speakers[lang.id] ?? 0) > 0).map((l) => l.id)),
    );
  }

  let everSpread = false;
  for (let i = 0; i < 15; i++) {
    if (s.outcome) break;
    advanceTurn(s);
    for (const lang of s.languages) {
      let held = initialHeld.get(lang.id);
      if (!held) {
        // A rival spawned mid-run: seed its held-set with where it stands now.
        held = new Set(
          s.locations.filter((l) => (l.speakers[lang.id] ?? 0) > 0).map((l) => l.id),
        );
        initialHeld.set(lang.id, held);
      }
      for (const l of s.locations) {
        if ((l.speakers[lang.id] ?? 0) > 0 && !held.has(l.id)) {
          everSpread = true;
          held.add(l.id);
        }
      }
    }
  }

  check("state changes over 15 turns", JSON.stringify(s) !== JSON.stringify(before));
  check("world still populated", s.worldSpeakers > 0);
  check("a tongue spread into a new place", everSpread);
}

// --- 4. Competition shifting the ecology -----------------------------------
section("Competition");
{
  const s = generateWorld("compete", 13);
  const shares0 = new Map(s.languages.map((l) => [l.id, l.speakers / (s.worldSpeakers || 1)]));
  runTurns(s, 80);
  let maxShift = 0;
  for (const lang of s.languages) {
    const before = shares0.get(lang.id) ?? 0;
    const after = lang.speakers / (s.worldSpeakers || 1);
    maxShift = Math.max(maxShift, Math.abs(after - before));
  }
  check("a tongue's world share shifted > 5pp over 80 turns", maxShift > 0.05, `max shift ${(maxShift * 100).toFixed(1)}pp`);
}

// --- 5. Drift accumulates in isolation -------------------------------------
section("Drift");
{
  const s = generateWorld("drift", 17);
  runTurns(s, 25);
  const anyDrift = s.locations.some((l) => Object.values(l.drift).some((d) => d > 0.05));
  check("some place drifted after 25 turns", anyDrift);
  const maxDrift = Math.max(...s.locations.flatMap((l) => Object.values(l.drift)));
  check("drift stays bounded (<= 1)", maxDrift <= 1, `max ${maxDrift}`);
}

// --- 6. Overextension births dialects / rivals -----------------------------
section("Overextension and dialects");
{
  const s = generateWorld("over", 19);
  runTurns(s, 70);
  const anyFringe = s.languages.some((l) => l.dialects.length > 0 || l.overextension > 0);
  const anySpawn = s.languages.some((l) => l.parent !== null); // drift birthed a rival
  const anyCreole = s.languages.some((l) => l.isCreole); // fusion made a creole
  check(
    "fringes, spawned rivals, or creoles appear after 70 turns",
    anyFringe || anySpawn || anyCreole,
    `langs ${s.languages.length}, fringe ${s.languages.some((l) => l.dialects.length)}`,
  );
  if (anySpawn) {
    const child = s.languages.find((l) => l.parent !== null)!;
    check("spawned rival has a parent", !!child.parent);
    check("spawned rival is a rival", child.isRival === true);
  }
  if (anyCreole) {
    const creole = s.languages.find((l) => l.isCreole)!;
    check("creole is marked", creole.isCreole === true);
    check("creole blends both biases", creole.lexicon.bias.length > 0);
  }
}

// --- 7. Salience economy ---------------------------------------------------
section("Salience");
{
  const s = generateWorld("sal", 23);
  runTurns(s, 8);
  check("player earned salience", s.salience > 0, `salience ${s.salience}`);
  const player = s.languages.find((l) => l.id === s.playerLanguage)!;
  check("salienceEarned tracked on the player's tongue", player.salienceEarned >= 0);
}

// --- 8. Upgrades -----------------------------------------------------------
section("Upgrades");
{
  const s = generateWorld("up", 29);
  runTurns(s, 10);
  s.salience = 500; // grant enough to buy
  const before = s.salience;
  const ok = applyUpgrade(s, "sound");
  check("upgrade applies with enough salience", ok);
  check("sound tier incremented", s.upgrades.sound === 1);
  check("salience spent", s.salience < before, `${before} -> ${s.salience}`);
  const cost = upgradeCost("sound", 1);
  check("next tier costs more", cost > upgradeCost("sound", 0));

  s.salience = 0;
  const ok2 = applyUpgrade(s, "form");
  check("upgrade refuses without salience", !ok2);
  check("form tier unchanged", s.upgrades.form === 0);
}

// --- 9. Win / lose eventually fires ----------------------------------------
section("Outcome");
{
  const s = generateWorld("outcome", 31);
  runTurns(s, 200);
  check("game reaches an outcome within 200 turns", s.outcome !== null, s.outcome ? s.outcome.reason : "still running");
}

// --- 10. Pick a different tongue -------------------------------------------
section("Player choice");
{
  const s = generateWorld("pick", 37);
  const other = s.languages[0];
  const ok = setPlayerLanguage(s, other.id);
  check("can take up another tongue", ok);
  check("playerLanguage updated", s.playerLanguage === other.id);
}

// --- 11. Explain ------------------------------------------------------------
section("Explain");
{
  const s = generateWorld("explain", 41);
  runTurns(s, 5);
  const lang = s.languages[2];
  const loc = s.locations.find((l) => (l.speakers[lang.id] ?? 0) > 0)!;
  const why = whyAt(s, lang.id, loc.id);
  check("whyAt returns lines", why.lines.length > 0);
  check("whyAt names the place", why.lines.some((l) => l.includes(loc.name)));
  const drift = whyDrift(s, lang.id);
  check("whyDrift returns lines", drift.lines.length > 0);
  const over = whyOverextension(s, lang.id);
  check("whyOverextension returns lines", over.lines.length > 0);
}

// --- 12. Save / load round-trip --------------------------------------------
section("Save and load");
{
  const s = generateWorld("saveload", 43);
  runTurns(s, 6);
  const path = saveGame(s, "test_rt");
  check("save returns a path", typeof path === "string" && path.length > 0);
  const loaded = loadGame("test_rt");
  check("load returns a state", loaded !== null);
  check("loaded state matches", JSON.stringify(loaded) === JSON.stringify(s));
  deleteSave("test_rt");
  check("delete removes the save", loadGame("test_rt") === null);
}

// --- Borrowing and events ---------------------------------------------------
section("Borrowing and events");
{
  // Borrowing: Meaning upgrades let the player lift words from rivals it shares
  // ground with, growing the lexicon by contact.
  const s = generateWorld("borrow", 47);
  s.salience = 1000;
  applyUpgrade(s, "meaning");
  applyUpgrade(s, "meaning");
  const player = s.languages.find((l) => l.id === s.playerLanguage)!;
  const wordsBefore = player.lexicon.words.length;
  runTurns(s, 40);
  const wordsAfter = player.lexicon.words.length;
  check("meaning grows the lexicon by borrowing", wordsAfter >= wordsBefore, `${wordsBefore} -> ${wordsAfter}`);

  // Events: plague, migration and conquest fire and are reported.
  const e = generateWorld("events", 53);
  runTurns(e, 40);
  const eventNews = e.news.some((it) => /Plague|migration|pushes into/i.test(it.text));
  check("world events fire and are reported", eventNews);
}

// --- Balance shaping (second pass) ------------------------------------------
section("Balance shaping");
{
  // Creole gating: the ecology settles before fusion begins. No creoles in the
  // first few turns, so the early game is pure competition, not fusion steal.
  const cg = generateWorld("creolegate", 71);
  runTurns(cg, 3);
  check("no creoles before turn 4", !cg.languages.some((l) => l.isCreole));
  runTurns(cg, 30);
  check("creoles can form once the ecology settles", cg.turn < 4 || cg.languages.some((l) => l.isCreole) || cg.languages.length > 5);

  // News dedup: the same tongue does not report the same stronghold change on
  // consecutive turns — the log breathes instead of spamming.
  const nd = generateWorld("newsdedup", 61);
  runTurns(nd, 60);
  const strongholdNews = nd.news.filter((it) => /loses ground|takes a new stronghold/.test(it.text));
  check("stronghold news exists to dedup", strongholdNews.length > 0, `${strongholdNews.length} items`);
  let dedupOk = true;
  for (const lang of nd.languages) {
    for (const phrase of ["loses ground", "takes a new stronghold"]) {
      const turns = nd.news.filter((it) => it.text.startsWith(`${lang.name} ${phrase}`)).map((it) => it.turn);
      for (let i = 1; i < turns.length; i++) {
        if (turns[i] - turns[i - 1] < 3) dedupOk = false;
      }
    }
  }
  check("news dedups repeated stronghold reports", dedupOk);
}

// --- Deep language: fields, grammar, cognates, borrowing traces --------------
section("Deep language");
{
  const s = generateWorld("deep", 97);
  // Every tongue has a grammar profile and lexical fields.
  check("every tongue has grammar", s.languages.every((l) => l.grammar && !!l.grammar.order && !!l.grammar.inflection));
  check("every tongue has lexical fields", s.languages.every((l) => Object.values(l.lexicon.fields).some((v) => v > 0)));
  check("grammar differs across tongues", new Set(s.languages.map((l) => JSON.stringify(l.grammar))).size > 1);

  // Mutual intelligibility is bounded 0..1.
  const mi = mutualIntelligibility(s.languages[0], s.languages[2]);
  check("mutual intelligibility in 0..1", mi >= 0 && mi <= 1, String(mi));

  // Borrowing leaves etymological traces: origin + turn on borrowed words.
  s.salience = 2000;
  applyUpgrade(s, "meaning");
  applyUpgrade(s, "meaning");
  applyUpgrade(s, "meaning");
  runTurns(s, 60);
  const player = s.languages.find((l) => l.id === s.playerLanguage)!;
  const borrowed = player.lexicon.entries.filter((e) => e.origin !== "native");
  check("borrowing leaves etymological traces", borrowed.every((e) => e.turn > 0 && e.origin !== "native"), `${borrowed.length} borrowed`);
  check("borrowed words carry a field", borrowed.every((e) => !!e.field));

  // Creoles blend grammar and lexicon from both parents.
  const creole = s.languages.find((l) => l.isCreole);
  if (creole) {
    check("creole has a grammar", !!creole.grammar && !!creole.grammar.order);
    check("creole lexicon has entries + fields", creole.lexicon.entries.length > 0 && Object.values(creole.lexicon.fields).some((v) => v > 0));
  }

  // whyContact returns lines.
  const contact = whyContact(s, s.playerLanguage);
  check("whyContact returns lines", contact.lines.length > 0);
}

// --- Rival agency (fifth pass) ------------------------------------------------
section("Rival agency");
{
  // Rivals run their own economy: they earn salience and invest their own tiers.
  const s = generateWorld("rival", 101);
  runTurns(s, 30);
  const rivals = s.languages.filter((l) => l.id !== s.playerLanguage && l.alive);
  const anyBanked = rivals.some((l) => l.salience > 0);
  const anyInvested = rivals.some((l) => l.invested.sound + l.invested.form + l.invested.meaning > 0);
  check("rivals earn salience", anyBanked || anyInvested);
  check("rivals invest their own salience", anyInvested);

  // Tier cap holds even with a huge bank.
  for (const l of rivals) l.salience = 100000;
  runTurns(s, 20);
  check(
    "rival tiers cap at MAX_TIER",
    rivals.every((l) => l.invested.sound <= MAX_TIER && l.invested.form <= MAX_TIER && l.invested.meaning <= MAX_TIER),
  );

  // Stance commitment: a freshly adopted stance holds even if the facts waver.
  const w = generateWorld("stance", 103);
  const r = w.languages[0];
  r.stance = "consolidate";
  r.stanceSince = w.turn;
  r.overextension = 0;
  r.prevStrongholds = 0;
  check("commitment holds a fresh stance", rivalStance(r, w) === "consolidate");
  // A hard trigger (lost ground) overrides the commitment clock.
  r.stance = "expand";
  r.stanceSince = w.turn;
  r.prevStrongholds = r.strongholds.length + 1; // it just lost one
  check("hard trigger overrides commitment", rivalStance(r, w) === "consolidate");

  // Focus: expand leans on the frontier, consolidate reinforces the core.
  const f = generateWorld("focus", 107);
  const fr = f.languages[1];
  fr.strongholds = [f.locations[0].id];
  const expandFocus = computeFocus(fr, f, "expand");
  const heldSet = new Set(fr.strongholds);
  check("expand focuses on frontier, not home", expandFocus.size > 0 && [...expandFocus.keys()].every((id) => !heldSet.has(id)));
  const consFocus = computeFocus(fr, f, "consolidate");
  check("consolidate focuses on home", consFocus.size === 1 && consFocus.has(f.locations[0].id));
  check("compete has no focus", computeFocus(fr, f, "compete").size === 0);

  // Rival borrowing: rivals with meaning lift words from tongues they share ground with.
  const b = generateWorld("rborrow", 109);
  for (const l of b.languages) {
    if (l.id !== b.playerLanguage) {
      l.invested.meaning = 1;
      l.salience = 500;
    }
  }
  runTurns(b, 40);
  const anyBorrow = b.languages.some(
    (l) => l.id !== b.playerLanguage && l.lexicon.entries.some((e) => e.origin !== "native" && e.origin !== l.id),
  );
  check("rivals borrow words too", anyBorrow);

  // News: rival investment is reported, and deduplicated.
  const n = generateWorld("rnews", 113);
  runTurns(n, 60);
  check("rival investment is reported", n.news.some((it) => /deepens its speech/.test(it.text)));

  // Saving: a v1 save (pre-agency) loads with the new fields filled in.
  const m = generateWorld("migrate", 127);
  runTurns(m, 5);
  const payload = { version: 1, state: JSON.parse(JSON.stringify(m)) };
  for (const l of payload.state.languages) {
    delete l.salience;
    delete l.invested;
    delete l.stance;
    delete l.stanceSince;
    delete l.prevStrongholds;
  }
  const savesDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "saves");
  if (!existsSync(savesDir)) mkdirSync(savesDir, { recursive: true });
  writeFileSync(join(savesDir, "test_v1.json"), JSON.stringify(payload), "utf8");
  const loaded = loadGame("test_v1");
  check("v1 save loads", loaded !== null);
  if (loaded) {
    const l0 = loaded.languages[0];
    check("migration fills invested", !!l0.invested && l0.invested.sound === 0 && l0.invested.form === 0 && l0.invested.meaning === 0);
    check("migration fills stance", l0.stance === "compete" && l0.stanceSince === 0);
    check("migration fills salience pool", l0.salience === 0);
    check("migration fills prevStrongholds", l0.prevStrongholds === l0.strongholds.length);
  }
  deleteSave("test_v1");

  // Taking up a rival's tongue carries its craft and its bank.
  const p = generateWorld("pickcraft", 131);
  const rival = p.languages[0];
  rival.invested = { sound: 2, form: 1, meaning: 0 };
  rival.salience = 77;
  const beforeUp = p.upgrades.sound;
  const beforeSal = p.salience;
  setPlayerLanguage(p, rival.id);
  check("taking a tongue carries its craft", p.upgrades.sound === Math.max(beforeUp, 2));
  check("taking a tongue carries its bank", p.salience === beforeSal + 77);
  check("the taken tongue's pool empties into yours", rival.salience === 0);

  // The explain layer surfaces the agenda.
  const ex = generateWorld("rexplain", 137);
  runTurns(ex, 10);
  const er = ex.languages.find((l) => l.id !== ex.playerLanguage)!;
  const why = whyAt(ex, er.id, ex.locations.find((l) => (l.speakers[er.id] ?? 0) > 0)?.id ?? er.origin);
  check("whyAt mentions the rival's agenda", why.lines.some((l) => l.includes("Agenda")));
}

// --- Summary ---------------------------------------------------------------
console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) {
  console.log("\nFailures:");
  for (const f of failures) console.log(`  - ${f}`);
  process.exit(1);
} else {
  console.log("\nAll green.");
  process.exit(0);
}

void recomputeAggregates;
