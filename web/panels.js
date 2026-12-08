// Babel — the side panels: status, controls, legend, news.

let prevTurn = -1;

function renderStatus() {
  if (!state) {
    statusEl.innerHTML = `<div class="status-title">No world loaded</div><div class="status-sub">Seed a world above to begin. The engine is deterministic — same seed, same universe.</div>`;
    return;
  }
  const player = state.languages.find((l) => l.id === state.playerLanguage);
  const share = player ? player.speakers / (state.worldSpeakers || 1) : 0;
  const alive = state.languages.filter((l) => l.alive).length;

  let html = `<div class="status-title">${escapeXml(state.name)}</div>`;
  html += `<div class="status-sub">seed ${state.seed} · turn ${state.turn}</div>`;
  html += `<div class="stat-grid">`;
  html += stat("Your tongue", player ? player.name : "—", "accent");
  html += stat("World share", pct(share), share >= 0.45 ? "good" : share <= 0.04 ? "bad" : "");
  html += stat("Speakers", player ? fmt(player.speakers) : "—");
  html += stat("Salience", fmt(state.salience), "accent");
  html += stat("Per turn", player ? "+" + fmt(player.salienceEarned) : "—", "good");
  html += stat("Tongues alive", String(alive));
  html += `</div>`;

  // World composition bar.
  html += `<div class="share-bar" title="world speaker share by tongue">`;
  for (const lang of state.languages) {
    if (!lang.alive) continue;
    const f = lang.speakers / (state.worldSpeakers || 1);
    if (f <= 0) continue;
    html += `<span style="width:${(f * 100).toFixed(2)}%;background:${langColor(lang.id)}" title="${escapeXml(lang.name)} ${pct(f)}"></span>`;
  }
  html += `</div>`;

  // Outcome banner.
  if (state.outcome) {
    const cls = state.outcome.winner === state.playerLanguage ? "win" : state.outcome.winner === "" ? "lose" : "end";
    const label = cls === "win" ? "VICTORY" : cls === "lose" ? "DEFEAT" : "ENDED";
    const w = state.languages.find((l) => l.id === state.outcome.winner);
    html += `<div class="outcome ${cls}">${label} — ${escapeXml(state.outcome.reason)}${w && cls === "end" ? "" : ""}</div>`;
  }
  statusEl.innerHTML = html;

  // Game feel: when the turn advances, the HUD numbers pulse.
  if (state.turn !== prevTurn) {
    prevTurn = state.turn;
    statusEl.querySelectorAll(".stat .v").forEach((el) => {
      el.classList.add("tick");
      setTimeout(() => el.classList.remove("tick"), 600);
    });
  }

  function stat(k, v, cls) {
    return `<div class="stat"><span class="k">${k}</span><span class="v ${cls || ""}">${escapeXml(v)}</span></div>`;
  }
}

function renderControls() {
  if (!state) { controlsEl.innerHTML = `<div class="hint">Seed a world to take the reins.</div>`; return; }
  const ended = !!state.outcome;
  let html = "";

  // Time. Step is the game's primary action — it gets the primary button and
  // the Space keycap hint.
  html += `<div class="ctrl-row"><span class="ctrl-label">Time</span></div>`;
  html += `<div class="ctrl-row">`;
  html += `<button class="btn btn-primary" id="c-step" ${ended ? "disabled" : ""}>Step +1<span class="key">Space</span></button>`;
  html += `<button class="btn" id="c-run10" ${ended ? "disabled" : ""}>Run 10</button>`;
  html += `<button class="btn" id="c-run50" ${ended ? "disabled" : ""}>Run 50</button>`;
  html += `<button class="btn ${watching ? "watching" : ""}" id="c-watch">${watching ? "⏸ pause" : "▶ watch"}</button>`;
  html += `</div>`;

  // Upgrades.
  html += `<div class="ctrl-row"><span class="ctrl-label">Deepen a branch — spend salience</span></div>`;
  html += `<div class="ctrl-row">`;
  for (const branch of ["sound", "form", "meaning"]) {
    const tier = state.upgrades[branch];
    const cost = upgradeCost(tier);
    const maxed = tier >= MAX_TIER;
    const afford = state.salience >= cost;
    const disabled = maxed || !afford || ended;
    let pips = "";
    for (let i = 0; i < MAX_TIER; i++) pips += `<span class="pip ${i < tier ? "on" : ""}"></span>`;
    html += `<button class="btn upgrade-btn ${maxed ? "maxed" : ""}" data-branch="${branch}" ${disabled ? "disabled" : ""}>`;
    html += `<span class="u-name">${branch}</span>`;
    html += `<span class="u-tier">tier ${tier}/${MAX_TIER}</span>`;
    html += `<span class="pips">${pips}</span>`;
    html += `<span class="u-cost">${maxed ? "maxed" : "◆ " + cost}</span>`;
    html += `</button>`;
  }
  html += `</div>`;
  html += `<div class="ctrl-row"><span class="hint">sound = spread &amp; stability · form = grip &amp; cohesion · meaning = borrowing &amp; prestige. Pick another tongue from the legend.</span></div>`;

  controlsEl.innerHTML = html;

  $("c-step").addEventListener("click", () => act("/api/step", { n: 1 }));
  $("c-run10").addEventListener("click", () => act("/api/run", { n: 10 }));
  $("c-run50").addEventListener("click", () => act("/api/run", { n: 50 }));
  $("c-watch").addEventListener("click", toggleWatch);
  controlsEl.querySelectorAll(".upgrade-btn").forEach((b) => {
    b.addEventListener("click", () => act("/api/upgrade", { branch: b.dataset.branch }));
  });
}

function renderLegend() {
  if (!state) { legendEl.innerHTML = `<div class="hint">—</div>`; return; }
  const world = state.worldSpeakers || 1;
  let html = "";
  state.languages.forEach((lang, idx) => {
    const color = colorFor(idx);
    const isPlayer = lang.id === state.playerLanguage;
    const share = lang.speakers / world;
    const dead = !lang.alive;
    html += `<div class="legend-row ${isPlayer ? "is-player" : ""} ${dead ? "dead" : ""}" data-lang="${lang.id}">`;
    html += `<span class="legend-swatch" style="background:${color}"></span>`;
    html += `<span class="legend-name">${escapeXml(lang.name)}${isPlayer ? ` <span class="star">★</span>` : ""}${lang.isCreole ? ` <span class="creole-tag">creole</span>` : ""}</span>`;
    html += `<span class="legend-meta">${dead ? "finished" : `${fmt(lang.speakers)} · ${pct(share)} · ${lang.strongholds.length}sh`}</span>`;
    if (!isPlayer && !dead) html += `<button class="legend-pick" data-pick="${lang.id}" title="take up this tongue">pick</button>`;
    html += `</div>`;
  });
  legendEl.innerHTML = html;

  legendEl.querySelectorAll(".legend-row").forEach((row) => {
    row.addEventListener("click", (e) => {
      if (e.target.dataset.pick) return; // handled below
      openLang(row.dataset.lang);
    });
  });
  legendEl.querySelectorAll(".legend-pick").forEach((b) => {
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      act("/api/pick", { langId: b.dataset.pick });
    });
  });
}

function newsClass(text, playerName) {
  if (/fuse|creole/i.test(text)) return "fusion";
  if (/Plague|migration|pushes into/i.test(text)) return "event";
  if (/deepen/i.test(text)) return "upgrade";
  if (/absorbed/i.test(text)) return "absorb";
  if (playerName && text.includes(playerName)) return "player";
  return "";
}

function renderNews() {
  if (!state || !state.news.length) { newsEl.innerHTML = `<div class="hint">Nothing reported yet.</div>`; return; }
  const player = state.languages.find((l) => l.id === state.playerLanguage);
  const playerName = player ? player.name : "";
  const items = state.news.slice(-40).reverse();
  newsEl.innerHTML = items
    .map((it) => `<div class="news-item ${newsClass(it.text, playerName)}"><span class="t">t${it.turn}</span>${escapeXml(it.text)}</div>`)
    .join("");
}
