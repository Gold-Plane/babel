// Babel — web front-end, orchestrator. Wires the panels together, runs actions
// back to the server, and drives the live "watch" mode.

function render() {
  renderStatus();
  renderControls();
  renderMap();
  renderChart();
  renderLegend();
  renderNews();
  loadSaves();
}

// Run a mutating action, then refresh. Reports errors as a toast.
async function act(path, body) {
  try {
    const data = await api(path, body);
    if (data.state !== undefined) {
      state = data.state;
      shareHistory = data.shareHistory || [];
    }
    if (data.saves) saves = data.saves;
    render();
    if (data.ok === false && data.error) toast(data.error, true);
  } catch (err) {
    toast(String(err.message || err), true);
  }
}

// --- Watch mode: step turn by turn so the ecology moves live. ---------------
function toggleWatch() {
  if (watching) {
    watching = false;
    clearInterval(watchTimer);
    watchTimer = null;
    renderControls();
    return;
  }
  if (!state || state.outcome) return;
  watching = true;
  renderControls();
  watchTimer = setInterval(async () => {
    if (!state || state.outcome) { toggleWatch(); return; }
    try {
      const data = await api("/api/step", { n: 1 });
      state = data.state;
      shareHistory = data.shareHistory || [];
      render();
      if (state.outcome) toggleWatch();
    } catch {
      toggleWatch();
    }
  }, 550);
}

// --- Event wiring -----------------------------------------------------------
function wire() {
  $("btn-new").addEventListener("click", () => {
    const name = $("world-name").value.trim() || "untitled";
    const seedRaw = $("world-seed").value.trim();
    const seed = seedRaw === "" ? undefined : parseInt(seedRaw, 10);
    act("/api/new", seed === undefined || isNaN(seed) ? { name } : { name, seed });
  });
  $("btn-save").addEventListener("click", () => {
    const name = $("world-name").value.trim() || (state ? state.name : "untitled");
    act("/api/save", { name }).then(() => toast("Saved as " + name));
  });
  $("btn-load").addEventListener("click", () => {
    const name = saveListEl.value;
    if (!name) { toast("No save selected.", true); return; }
    act("/api/load", { name }).then(() => toast("Loaded " + name));
  });
  $("btn-delete").addEventListener("click", () => {
    const name = saveListEl.value;
    if (!name) { toast("No save selected.", true); return; }
    act("/api/delete", { name }).then(() => toast("Deleted " + name));
  });

  $("modal-close").addEventListener("click", closeModal);
  modalEl.addEventListener("click", (e) => { if (e.target === modalEl) closeModal(); });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeModal();
    // Power-user shortcuts, ignored while typing in a field.
    const tag = (e.target.tagName || "").toLowerCase();
    if (tag === "input" || tag === "select" || tag === "textarea") return;
    if (e.key === " ") { e.preventDefault(); act("/api/step", { n: 1 }); }
    if (e.key === "r" || e.key === "R") act("/api/run", { n: 10 });
  });

  // Enter in the seed field seeds a world.
  $("world-seed").addEventListener("keydown", (e) => { if (e.key === "Enter") $("btn-new").click(); });
  $("world-name").addEventListener("keydown", (e) => { if (e.key === "Enter") $("btn-new").click(); });
}

// --- Init -------------------------------------------------------------------
async function init() {
  wire();
  await refresh();
  // If the server has no world yet, seed one so there is always something to see.
  if (!state) {
    const seed = Math.floor(Math.random() * 1e9);
    $("world-seed").value = String(seed);
    await act("/api/new", { name: "untitled", seed });
  }
}

init();
