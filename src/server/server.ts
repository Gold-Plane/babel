// Babel — the web server. A thin skin over the same engine the CLI drives.
// Zero dependencies: node:http serves the static front-end in web/ and a small
// JSON API mutates one in-memory world. The engine is the game; this is a window.

import { createServer, IncomingMessage, ServerResponse } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { join, dirname, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { generateWorld } from "../core/worldgen.js";
import { advanceTurn, applyUpgrade, upgradeCost, setPlayerLanguage } from "../core/sim.js";
import { whyAt, whyDrift, whyOverextension, whyLanguage, whyContact } from "../core/explain.js";
import { saveGame, loadGame, listSaves, deleteSave } from "../core/save.js";
import { GameState, Upgrades } from "../core/types.js";

// --- Session ----------------------------------------------------------------
// One world at a time, plus the share-over-time history the chart renders.
interface SharePoint {
  turn: number;
  shares: Record<string, number>;
}
interface Session {
  state: GameState | null;
  shareHistory: SharePoint[];
}
const session: Session = { state: null, shareHistory: [] };

const MAX_HISTORY = 400;

function recordShares(): void {
  const s = session.state;
  if (!s) return;
  const world = s.worldSpeakers || 1;
  const shares: Record<string, number> = {};
  for (const lang of s.languages) {
    if (lang.alive) shares[lang.id] = lang.speakers / world;
  }
  session.shareHistory.push({ turn: s.turn, shares });
  if (session.shareHistory.length > MAX_HISTORY) session.shareHistory.shift();
}

function stepOnce(n: number): void {
  const s = session.state;
  if (!s) return;
  for (let i = 0; i < n; i++) {
    if (s.outcome) break;
    advanceTurn(s);
    recordShares();
  }
}

// --- Static files -----------------------------------------------------------
const here = dirname(fileURLToPath(import.meta.url));
// dist/server/server.js -> repo root is ../../ ; web/ sits at the repo root.
const webCandidates = [join(here, "..", "..", "web"), join(process.cwd(), "web")];
const webDir = webCandidates.find((d) => existsSync(d)) ?? webCandidates[0];

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

function serveStatic(req: IncomingMessage, res: ServerResponse): boolean {
  const url = (req.url ?? "/").split("?")[0];
  let rel = url === "/" ? "index.html" : url.slice(1);
  // Prevent path traversal.
  if (rel.includes("..")) {
    res.writeHead(400).end("bad path");
    return true;
  }
  const path = join(webDir, rel);
  if (!path.startsWith(webDir) || !existsSync(path)) {
    res.writeHead(404).end("not found");
    return true;
  }
  try {
    const body = readFileSync(path);
    const type = MIME[extname(path)] ?? "application/octet-stream";
    res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-store" });
    res.end(body);
  } catch {
    res.writeHead(500).end("read error");
  }
  return true;
}

// --- API helpers ------------------------------------------------------------
function sendJson(res: ServerResponse, code: number, obj: unknown): void {
  res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(obj));
}

function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve) => {
    let data = "";
    req.on("data", (chunk) => (data += chunk));
    req.on("end", () => {
      if (!data) return resolve({});
      try {
        resolve(JSON.parse(data));
      } catch {
        resolve({});
      }
    });
  });
}

function requireState(res: ServerResponse): GameState | null {
  if (session.state) return session.state;
  sendJson(res, 400, { ok: false, error: "No world loaded. Seed one first." });
  return null;
}

function statePayload() {
  return { ok: true, state: session.state, shareHistory: session.shareHistory };
}

// --- Router -----------------------------------------------------------------
async function handleApi(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
  const route = url.pathname;
  const method = req.method ?? "GET";

  if (route === "/api/state" && method === "GET") {
    sendJson(res, 200, statePayload());
    return true;
  }

  if (route === "/api/new" && method === "POST") {
    const body = await readBody(req);
    const name = typeof body.name === "string" && body.name ? body.name : "untitled";
    const seed = typeof body.seed === "number" ? body.seed : Math.floor(Math.random() * 1e9);
    session.state = generateWorld(name, seed);
    session.shareHistory = [];
    recordShares();
    sendJson(res, 200, statePayload());
    return true;
  }

  if ((route === "/api/step" || route === "/api/run") && method === "POST") {
    if (!requireState(res)) return true;
    const body = await readBody(req);
    const n = typeof body.n === "number" ? Math.max(1, Math.min(200, Math.floor(body.n))) : route === "/api/run" ? 10 : 1;
    stepOnce(n);
    sendJson(res, 200, statePayload());
    return true;
  }

  if (route === "/api/upgrade" && method === "POST") {
    const s = requireState(res);
    if (!s) return true;
    const body = await readBody(req);
    const branch = String(body.branch ?? "") as keyof Upgrades;
    if (!["sound", "form", "meaning"].includes(branch)) {
      sendJson(res, 400, { ok: false, error: "branch must be sound|form|meaning" });
      return true;
    }
    const tier = s.upgrades[branch];
    const cost = upgradeCost(branch, tier);
    const done = applyUpgrade(s, branch);
    sendJson(res, 200, { ...statePayload(), ok: done, error: done ? undefined : `Cannot deepen ${branch} (tier ${tier}, cost ${cost}, you have ${Math.round(s.salience)}).` });
    return true;
  }

  if (route === "/api/pick" && method === "POST") {
    const s = requireState(res);
    if (!s) return true;
    const body = await readBody(req);
    const langId = String(body.langId ?? "");
    const done = setPlayerLanguage(s, langId);
    sendJson(res, 200, { ...statePayload(), ok: done, error: done ? undefined : "No such tongue." });
    return true;
  }

  if (route === "/api/save" && method === "POST") {
    const s = requireState(res);
    if (!s) return true;
    const body = await readBody(req);
    const name = typeof body.name === "string" && body.name ? body.name : s.name;
    const path = saveGame(s, name);
    sendJson(res, 200, { ok: true, path, saves: listSaves() });
    return true;
  }

  if (route === "/api/saves" && method === "GET") {
    sendJson(res, 200, { ok: true, saves: listSaves() });
    return true;
  }

  if (route === "/api/load" && method === "POST") {
    const body = await readBody(req);
    const name = String(body.name ?? "");
    const loaded = loadGame(name);
    if (!loaded) {
      sendJson(res, 404, { ok: false, error: `No save "${name}".` });
      return true;
    }
    session.state = loaded;
    session.shareHistory = [];
    recordShares();
    sendJson(res, 200, statePayload());
    return true;
  }

  if (route === "/api/delete" && method === "POST") {
    const body = await readBody(req);
    const name = String(body.name ?? "");
    const done = deleteSave(name);
    sendJson(res, 200, { ok: done, saves: listSaves() });
    return true;
  }

  if (route === "/api/why" && method === "GET") {
    const s = requireState(res);
    if (!s) return true;
    const lang = url.searchParams.get("lang") ?? "";
    const place = url.searchParams.get("place") ?? "";
    sendJson(res, 200, { ok: true, lines: whyAt(s, lang, place).lines });
    return true;
  }

  if (route === "/api/whydrift" && method === "GET") {
    const s = requireState(res);
    if (!s) return true;
    sendJson(res, 200, { ok: true, lines: whyDrift(s, url.searchParams.get("lang") ?? "").lines });
    return true;
  }

  if (route === "/api/whyover" && method === "GET") {
    const s = requireState(res);
    if (!s) return true;
    sendJson(res, 200, { ok: true, lines: whyOverextension(s, url.searchParams.get("lang") ?? "").lines });
    return true;
  }

  if (route === "/api/whylang" && method === "GET") {
    const s = requireState(res);
    if (!s) return true;
    sendJson(res, 200, { ok: true, lines: whyLanguage(s, url.searchParams.get("lang") ?? "").lines });
    return true;
  }

  if (route === "/api/whycontact" && method === "GET") {
    const s = requireState(res);
    if (!s) return true;
    sendJson(res, 200, { ok: true, lines: whyContact(s, url.searchParams.get("lang") ?? "").lines });
    return true;
  }

  sendJson(res, 404, { ok: false, error: `No route ${method} ${route}` });
  return true;
}

// --- Server -----------------------------------------------------------------
const PORT = Number(process.env.PORT ?? 8090);

const server = createServer((req, res) => {
  const url = new URL(req.url ?? "/", `http://localhost:${PORT}`);
  if (url.pathname.startsWith("/api/")) {
    handleApi(req, res, url).catch((err) => sendJson(res, 500, { ok: false, error: String(err) }));
  } else {
    serveStatic(req, res);
  }
});

server.listen(PORT, () => {
  console.log(`Babel web interface — http://localhost:${PORT}`);
  console.log(`Serving ${webDir}`);
  console.log("The engine is the game; this is a window onto it. Ctrl+C to stop.");
});
