// Babel — the map. A 6x4 grid of places, tinted by dominant tongue, with the
// contact network drawn beneath. Click a place for its card.

function renderMap() {
  if (!state) { mapEl.innerHTML = `<div class="hint" style="padding:40px;text-align:center">No world. Seed one above.</div>`; return; }
  const W = 760, H = 400, margin = 14;
  const pitchX = (W - 2 * margin) / 6, pitchY = (H - 2 * margin) / 4;
  const cellW = pitchX - 8, cellH = pitchY - 8;
  const byId = new Map(state.locations.map((l) => [l.id, l]));
  const center = (l) => ({ x: margin + l.x * pitchX + cellW / 2, y: margin + l.y * pitchY + cellH / 2 });

  let svg = `<svg viewBox="0 0 ${W} ${H}" width="100%" style="max-width:${W}px" role="img" aria-label="world map">`;

  // Contact network beneath the cells.
  for (const e of state.edges) {
    const a = byId.get(e.from), b = byId.get(e.to);
    if (!a || !b) continue;
    const ca = center(a), cb = center(b);
    svg += `<line x1="${ca.x.toFixed(1)}" y1="${ca.y.toFixed(1)}" x2="${cb.x.toFixed(1)}" y2="${cb.y.toFixed(1)}" stroke="#3a4664" stroke-opacity="0.3" stroke-width="${(1 + e.strength * 1.6).toFixed(2)}"/>`;
  }

  // Cells.
  for (const l of state.locations) {
    const dom = dominantLang(l);
    const color = dom ? langColor(dom.id) : "#2a3040";
    const x = margin + l.x * pitchX, y = margin + l.y * pitchY;
    const isPlayerHold = dom && dom.id === state.playerLanguage;
    const ink = dom ? "#0b0e14" : "#8b93a7";

    svg += `<g class="map-cell" data-loc="${l.id}">`;
    svg += `<rect class="cell-bg" x="${x}" y="${y}" width="${cellW}" height="${cellH}" rx="7" fill="${color}" fill-opacity="${dom ? 0.85 : 0.5}" stroke="${color}" stroke-width="${isPlayerHold ? 2.6 : 1.3}" stroke-opacity="${isPlayerHold ? 1 : 0.65}"/>`;
    // Place name (top-left).
    svg += `<text class="map-label" x="${x + 8}" y="${y + 16}" fill="${ink}" fill-opacity="${dom ? 0.85 : 1}" font-size="11" font-weight="700">${escapeXml(l.name.slice(0, 13))}</text>`;
    if (dom) {
      // Dominant tongue abbreviation (centre).
      svg += `<text class="map-label" x="${x + cellW / 2}" y="${y + cellH / 2 + 5}" fill="${ink}" font-size="14" font-weight="800" text-anchor="middle" letter-spacing="0.5">${escapeXml(dom.name.slice(0, 4).toUpperCase())}</text>`;
      // Its speakers here (bottom-right).
      svg += `<text class="map-label" x="${x + cellW - 8}" y="${y + cellH - 9}" fill="${ink}" font-size="11" font-weight="700" text-anchor="end">${fmt(l.speakers[dom.id] ?? 0)}</text>`;
      // Geography tags (bottom-left).
      svg += `<text class="map-label" x="${x + 8}" y="${y + cellH - 9}" fill="${ink}" fill-opacity="0.55" font-size="9">${escapeXml(l.geo.join("·"))}</text>`;
      // Player-hold marker.
      if (isPlayerHold) svg += `<text class="map-label" x="${x + cellW - 9}" y="${y + 16}" fill="${ink}" font-size="11" text-anchor="end">★</text>`;
    } else {
      svg += `<text class="map-label" x="${x + cellW / 2}" y="${y + cellH / 2 + 5}" fill="#5c6478" font-size="12" text-anchor="middle">empty</text>`;
      svg += `<text class="map-label" x="${x + 8}" y="${y + cellH - 9}" fill="#5c6478" fill-opacity="0.7" font-size="9">${escapeXml(l.geo.join("·"))}</text>`;
    }
    svg += `</g>`;
  }
  svg += `</svg>`;
  mapEl.innerHTML = svg;

  mapEl.querySelectorAll(".map-cell").forEach((g) => {
    g.addEventListener("click", () => openPlace(g.dataset.loc));
  });
}
