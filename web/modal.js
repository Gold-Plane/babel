// Babel — the detail modal. Click a place or a tongue to see its card and the
// causes behind it (why-at, why-drift, why-overextension, why-language).

function openModal() {
  modalEl.classList.remove("hidden");
  modalWhy.innerHTML = "";
}
function closeModal() {
  modalEl.classList.add("hidden");
}

function openPlace(locId) {
  if (!state) return;
  const loc = state.locations.find((l) => l.id === locId);
  if (!loc) return;
  const dom = dominantLang(loc);

  let html = `<h3>${escapeXml(loc.name)}</h3>`;
  html += `<div class="sub">${escapeXml(loc.geo.join(" · "))} — pop ${fmt(loc.population)}, ${fmt(loc.totalSpeakers)} speakers here</div>`;

  // Who speaks here.
  html += `<div class="lang-list">`;
  const rows = Object.entries(loc.speakers).sort((a, b) => b[1] - a[1]);
  for (const [lid, n] of rows) {
    const lang = state.languages.find((l) => l.id === lid);
    if (!lang) continue;
    const d = loc.drift[lid] ?? 0;
    const share = loc.totalSpeakers > 0 ? n / loc.totalSpeakers : 0;
    html += `<div class="row" data-lang="${lid}">`;
    html += `<span class="legend-swatch" style="background:${langColor(lid)}"></span>`;
    html += `<span class="legend-name">${escapeXml(lang.name)}</span>`;
    html += `<span class="legend-meta">${fmt(n)} · ${pct(share)}${d > 0.1 ? ` · drift ${pct(d)}` : ""}</span>`;
    html += `</div>`;
  }
  if (rows.length === 0) html += `<div class="hint">No speakers here.</div>`;
  html += `</div>`;

  // Why actions.
  html += `<div class="why-actions">`;
  if (dom) {
    html += `<button class="btn" id="why-here">why ${escapeXml(dom.name.slice(0, 8))} here</button>`;
    html += `<button class="btn btn-ghost" id="why-drift-here">why drift</button>`;
  }
  html += `</div>`;

  modalBody.innerHTML = html;
  modalBody.querySelectorAll(".lang-list .row").forEach((r) => {
    r.addEventListener("click", () => openLang(r.dataset.lang));
  });
  if (dom) {
    $("why-here").addEventListener("click", () => showWhy("/api/why?lang=" + encodeURIComponent(dom.id) + "&place=" + encodeURIComponent(loc.id)));
    $("why-drift-here").addEventListener("click", () => showWhy("/api/whydrift?lang=" + encodeURIComponent(dom.id)));
  }
  openModal();
}

function openLang(langId) {
  if (!state) return;
  const lang = state.languages.find((l) => l.id === langId);
  if (!lang) return;
  const origin = state.locations.find((l) => l.id === lang.origin);
  const parent = lang.parent ? state.languages.find((l) => l.id === lang.parent) : null;
  const share = lang.speakers / (state.worldSpeakers || 1);

  let html = `<h3 style="color:${langColor(lang.id)}">${escapeXml(lang.name)}${lang.isCreole ? ` <span class="creole-tag">creole</span>` : ""}${lang.isDialect ? ` <span class="creole-tag">dialect</span>` : ""}</h3>`;
  html += `<div class="sub">${lang.alive ? "alive" : "finished"}${origin ? ` · born at ${escapeXml(origin.name)}` : ""}${parent ? ` · branched from ${escapeXml(parent.name)}` : ""}</div>`;
  const g = lang.grammar;
  const grammarStr = `${g.order} · ${g.inflection} · ${g.gender === "none" ? "no gender" : g.gender} · ${g.number === "none" ? "no number" : g.number} · ${g.case === "none" ? "no case" : g.case} · agg ${(g.agglutination * 100).toFixed(0)}%`;
  const fields = Object.entries(lang.lexicon.fields)
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([f, v]) => `${f} ${Math.round(v * 100)}%`);
  const borrowed = lang.lexicon.entries.filter((e) => e.origin !== "native");

  html += `<div class="kv">`;
  html += kv("Speakers", `${fmt(lang.speakers)} (${pct(share)} of the world)`);
  html += kv("Strongholds", String(lang.strongholds.length));
  html += kv("Fringes", String(lang.dialects.length));
  html += kv("Overextension", pct(lang.overextension));
  html += kv("Prestige", String(lang.prestige));
  html += kv("Drift mean", pct(lang.driftMean));
  if (lang.alive && lang.id !== state.playerLanguage && lang.stance) {
    const inv = lang.invested;
    html += kv(
      "Agenda",
      `${lang.stance} since t${lang.stanceSince} · invested sound ${inv.sound} / form ${inv.form} / meaning ${inv.meaning} · banks ${Math.round(lang.salience)}`,
    );
  }
  html += kv("Grammar", grammarStr);
  html += kv("Lexical fields", fields.join(", ") || "none");
  html += kv("Bias", lang.lexicon.bias.join(", "));
  if (borrowed.length) {
    const traces = borrowed
      .slice(0, 5)
      .map((e) => `"${e.word}" ← ${state.languages.find((l) => l.id === e.origin)?.name ?? e.origin} (t${e.turn})`);
    html += kv("Borrowed", traces.join(", ") + (borrowed.length > 5 ? ` +${borrowed.length - 5}` : ""));
  }
  html += kv("Words", lang.lexicon.words.slice(0, 12).join(", "));
  html += `</div>`;

  html += `<div class="why-actions">`;
  html += `<button class="btn" id="why-lang">why this tongue</button>`;
  html += `<button class="btn btn-ghost" id="why-contact">why contact</button>`;
  html += `<button class="btn btn-ghost" id="why-drift">why drift</button>`;
  html += `<button class="btn btn-ghost" id="why-over">why overextension</button>`;
  if (lang.alive && lang.id !== state.playerLanguage) html += `<button class="btn btn-ghost" id="why-pick">pick as yours</button>`;
  html += `</div>`;

  modalBody.innerHTML = html;
  $("why-lang").addEventListener("click", () => showWhy("/api/whylang?lang=" + encodeURIComponent(lang.id)));
  $("why-contact").addEventListener("click", () => showWhy("/api/whycontact?lang=" + encodeURIComponent(lang.id)));
  $("why-drift").addEventListener("click", () => showWhy("/api/whydrift?lang=" + encodeURIComponent(lang.id)));
  $("why-over").addEventListener("click", () => showWhy("/api/whyover?lang=" + encodeURIComponent(lang.id)));
  const pickBtn = $("why-pick");
  if (pickBtn) pickBtn.addEventListener("click", () => { closeModal(); act("/api/pick", { langId: lang.id }); });
  openModal();

  function kv(k, v) { return `<span class="k">${k}</span><span class="v">${escapeXml(v)}</span>`; }
}

async function showWhy(path) {
  try {
    const data = await api(path);
    modalWhy.innerHTML = data.lines
      .map((l, i) => `<div class="why-line ${i === 0 ? "head" : ""}">${escapeXml(l)}</div>`)
      .join("");
  } catch (err) {
    modalWhy.innerHTML = `<div class="why-line">${escapeXml(String(err.message || err))}</div>`;
  }
}
