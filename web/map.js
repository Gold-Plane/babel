// Babel — the map's dynamic layer: trade routes, linguistic regions and
// settlements, drawn on top of the cached terrain. Click a place for its card.

let lastWorldKey = "";
let lastMapTurn = -1;

function renderMap() {
  if (!state) { mapEl.innerHTML = `<div class="hint" style="padding:40px;text-align:center">No world. Seed one above.</div>`; return; }
  const { W, H, pos } = mapGeom();
  const byId = new Map(state.locations.map((l) => [l.id, l]));

  let svg = `<svg viewBox="0 0 ${W} ${H}" width="100%" style="max-width:${W}px" role="img" aria-label="world map">`;

  // Static terrain (cached per world).
  svg += getTerrainSvg();

  // Trade routes beneath the settlements.
  for (const e of state.edges) {
    const a = byId.get(e.from), b = byId.get(e.to);
    if (!a || !b) continue;
    const pa = pos(a), pb = pos(b);
    svg += `<line x1="${pa.x.toFixed(1)}" y1="${pa.y.toFixed(1)}" x2="${pb.x.toFixed(1)}" y2="${pb.y.toFixed(1)}" stroke="#e8e2d0" stroke-opacity="0.16" stroke-width="${(1 + e.strength * 1.6).toFixed(2)}"/>`;
  }

  // Linguistic regions: a soft tint around each place by its dominant tongue,
  // sized and strengthened by how deeply that tongue holds the place.
  for (const l of state.locations) {
    const dom = dominantLang(l);
    if (!dom) continue;
    const p = pos(l);
    const share = l.totalSpeakers > 0 ? (l.speakers[dom.id] ?? 0) / l.totalSpeakers : 0;
    const color = langColor(dom.id);
    const r = 42 + share * 42;
    svg += `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${r.toFixed(1)}" fill="${color}" fill-opacity="${(0.10 + share * 0.24).toFixed(2)}"/>`;
  }

  // Settlements.
  for (const l of state.locations) {
    const dom = dominantLang(l);
    const p = pos(l);
    const color = dom ? langColor(dom.id) : "#5c6478";
    const isPlayerHold = dom && dom.id === state.playerLanguage;
    svg += `<g class="map-cell" data-loc="${l.id}">`;
    svg += `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${isPlayerHold ? 9 : 7}" fill="${color}" stroke="${isPlayerHold ? "#ffffff" : "#0b0e14"}" stroke-width="${isPlayerHold ? 2.5 : 1.5}"/>`;
    const labelStyle = `paint-order:stroke;stroke:#0b0e14;stroke-width:3px;stroke-linejoin:round`;
    svg += `<text class="map-label" x="${p.x.toFixed(1)}" y="${(p.y - 13).toFixed(1)}" fill="#f0ead8" font-size="11" font-weight="700" text-anchor="middle" style="${labelStyle}">${escapeXml(l.name.slice(0, 13))}</text>`;
    if (dom) {
      svg += `<text class="map-label" x="${p.x.toFixed(1)}" y="${(p.y + 23).toFixed(1)}" fill="#f0ead8" font-size="10" font-weight="700" text-anchor="middle" style="${labelStyle}">${fmt(l.speakers[dom.id] ?? 0)}</text>`;
    }
    svg += `</g>`;
  }

  svg += `</svg>`;
  mapEl.innerHTML = svg;

  // Game feel: a fresh world settles in; each turn the map flashes briefly.
  const worldKey = state.seed + ":" + state.name;
  const svgEl = mapEl.querySelector("svg");
  if (svgEl) {
    if (worldKey !== lastWorldKey) {
      lastWorldKey = worldKey;
      lastMapTurn = state.turn;
      svgEl.classList.add("fresh");
    } else if (state.turn !== lastMapTurn) {
      lastMapTurn = state.turn;
      svgEl.classList.add("pulse");
      setTimeout(() => svgEl.classList.remove("pulse"), 500);
    }
  }

  mapEl.querySelectorAll(".map-cell").forEach((g) => {
    g.addEventListener("click", () => openPlace(g.dataset.loc));
  });
}
