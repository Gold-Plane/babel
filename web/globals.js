// Babel — web front-end, shared globals and helpers.
// Vanilla JS, no framework. The engine is the game; this renders its ledger
// and sends actions back. Colour carries uptake, exactly as the CLI does.

// --- Constants (mirror the engine's tuning) --------------------------------
const MAX_TIER = 5;
const upgradeCost = (tier) => Math.round(20 * Math.pow(1.7, tier));
const PALETTE = [
  "#22d3ee", "#e879f9", "#facc15", "#4ade80", "#60a5fa", "#f87171",
  "#67e8f9", "#f0abfc", "#fde047", "#86efac", "#93c5fd", "#fca5a5",
];

// --- Shared mutable state ---------------------------------------------------
let state = null;          // current GameState (or null)
let shareHistory = [];     // [{turn, shares:{langId:frac}}]
let saves = [];            // list of save names
let watchTimer = null;     // auto-run interval id
let watching = false;

// --- DOM refs ---------------------------------------------------------------
const $ = (id) => document.getElementById(id);
const mapEl = $("map"), chartEl = $("chart"), statusEl = $("status"),
  controlsEl = $("controls"), legendEl = $("legend"), newsEl = $("news"),
  modalEl = $("modal"), modalBody = $("modal-body"), modalWhy = $("modal-why"),
  toastEl = $("toast"), saveListEl = $("save-list");

// --- Helpers ----------------------------------------------------------------
const colorFor = (idx) => PALETTE[((idx % PALETTE.length) + PALETTE.length) % PALETTE.length];
const langIndex = (langId) => (state ? state.languages.findIndex((l) => l.id === langId) : -1);
const langColor = (langId) => colorFor(langIndex(langId));
const langByName = (name) => (state ? state.languages.find((l) => l.name === name) : null);

function fmt(n) {
  n = Math.round(n);
  if (n >= 1000000) return (n / 1000000).toFixed(1) + "M";
  if (n >= 10000) return (n / 1000).toFixed(0) + "k";
  if (n >= 1000) return (n / 1000).toFixed(1) + "k";
  return String(n);
}
function escapeXml(s) {
  return String(s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function pct(f) { return Math.round((f || 0) * 100) + "%"; }

// The tongue dominating a location, or null.
function dominantLang(loc) {
  let best = null, bestN = 0;
  for (const [lid, n] of Object.entries(loc.speakers)) {
    if (n > bestN) { bestN = n; best = state.languages.find((l) => l.id === lid) || null; }
  }
  return best;
}

// --- API --------------------------------------------------------------------
async function api(path, body) {
  const opts = body === undefined
    ? { method: "GET" }
    : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
  const res = await fetch(path, opts);
  const data = await res.json();
  if (!res.ok || data.ok === false) throw new Error(data.error || ("HTTP " + res.status));
  return data;
}

let toastTimer = null;
function toast(msg, isError) {
  toastEl.textContent = msg;
  toastEl.classList.toggle("error", !!isError);
  toastEl.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.add("hidden"), 2600);
}

// Pull the full server state and re-render everything.
async function refresh() {
  try {
    const data = await api("/api/state");
    state = data.state;
    shareHistory = data.shareHistory || [];
    saves = data.saves || saves;
    render();
  } catch (err) {
    toast(String(err.message || err), true);
  }
}

async function loadSaves() {
  try {
    const data = await api("/api/saves");
    saves = data.saves || [];
    const opts = saves.length
      ? saves.map((s) => `<option value="${escapeXml(s)}">${escapeXml(s)}</option>`).join("")
      : `<option value="">(no saves)</option>`;
    saveListEl.innerHTML = opts;
    const titleSave = $("title-save");
    if (titleSave) titleSave.innerHTML = opts;
  } catch { /* ignore */ }
}
