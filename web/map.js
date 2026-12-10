// Babel — the map's dynamic layer: styled trade routes, linguistic isoglosses
// traced as boundary dashes over faint region tints, and settlements marked by
// how deeply each tongue holds them. Drawn on top of the cached terrain. Click
// a place for its card.

let lastWorldKey = "";
let lastMapTurn = -1;

// Isogloss grid resolution (cells across the world viewBox).
const ISO_W = 100, ISO_H = 62;

// Route styling per contact-edge type: stroke, dash pattern, width scale.
const ROUTE_STYLE = {
  trade:     { stroke: "#e8e2d0", dash: "",        width: 1.0, opacity: 0.16 },
  migration: { stroke: "#9fb4c7", dash: "5 4",     width: 0.8, opacity: 0.20 },
  marriage:  { stroke: "#e8a0c0", dash: "1.5 3.5", width: 0.7, opacity: 0.22 },
  conquest:  { stroke: "#d98b8b", dash: "",        width: 1.4, opacity: 0.20 },
  religion:  { stroke: "#e0c060", dash: "7 3 1.5 3", width: 0.8, opacity: 0.20 },
};

// Dominant tongue at a world point, by inverse-distance weighting of the
// speakers present at each place. Returns { id, share } or null.
function dominanceAt(x, y, locations, languages, byId) {
  const acc = new Map();
  let total = 0;
  for (const l of locations) {
    const p = placeWorldPos(l);
    const dx = x - p.x, dy = y - p.y;
    const w = 1 / (dx * dx + dy * dy + 600);
    for (const [lid, n] of Object.entries(l.speakers)) {
      if (n <= 0) continue;
      acc.set(lid, (acc.get(lid) || 0) + n * w);
      total += n * w;
    }
  }
  if (total <= 0) return null;
  let bestId = null, bestN = 0;
  for (const [lid, n] of acc) if (n > bestN) { bestN = n; bestId = lid; }
  return { id: bestId, share: bestN / total };
}

function renderMap() {
  if (!state) { mapEl.innerHTML = `<div class="hint" style="padding:40px;text-align:center">No world. Seed one above.</div>`; return; }
  const { W, H, pos } = mapGeom();
  const byId = new Map(state.locations.map((l) => [l.id, l]));
  const languages = state.languages;

  let svg = `<svg viewBox="0 0 ${W} ${H}" width="100%" style="max-width:${W}px" role="img" aria-label="world map">`;

  // Static terrain (cached per world).
  svg += getTerrainSvg();

  // Faint linguistic region tints beneath the isoglosses: a soft wash around
  // each place by its dominant tongue, sized and strengthened by how deeply
  // that tongue holds the place.
  for (const l of state.locations) {
    const dom = dominantLang(l);
    if (!dom) continue;
    const p = pos(l);
    const share = l.totalSpeakers > 0 ? (l.speakers[dom.id] ?? 0) / l.totalSpeakers : 0;
    const color = langColor(dom.id);
    const r = 42 + share * 42;
    svg += `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${r.toFixed(1)}" fill="${color}" fill-opacity="${(0.05 + share * 0.13).toFixed(2)}"/>`;
  }

  // Isoglosses: trace where the dominant tongue changes, as oriented boundary
  // dashes over a distance-weighted dominance field.
  {
    const cellW = W / ISO_W, cellH = H / ISO_H;
    const dom = new Array(ISO_W * ISO_H);
    for (let gy = 0; gy < ISO_H; gy++) {
      for (let gx = 0; gx < ISO_W; gx++) {
        const x = (gx + 0.5) * cellW, y = (gy + 0.5) * cellH;
        dom[gy * ISO_W + gx] = dominanceAt(x, y, state.locations, languages, byId);
      }
    }
    let dashes = "";
    for (let gy = 0; gy < ISO_H; gy++) {
      for (let gx = 0; gx < ISO_W; gx++) {
        const c = dom[gy * ISO_W + gx];
        if (!c || !c.id) continue;
        const x = (gx + 0.5) * cellW, y = (gy + 0.5) * cellH;
        // Horizontal boundary (between this cell and the one below): dash runs east-west.
        if (gy + 1 < ISO_H) {
          const d = dom[(gy + 1) * ISO_W + gx];
          if (d && d.id && d.id !== c.id) {
            const col = langColor(c.share >= d.share ? c.id : d.id);
            const op = (0.35 + 0.4 * Math.max(c.share, d.share)).toFixed(2);
            dashes += `<line x1="${(x - 3).toFixed(1)}" y1="${(y + cellH / 2).toFixed(1)}" x2="${(x + 3).toFixed(1)}" y2="${(y + cellH / 2).toFixed(1)}" stroke="${col}" stroke-opacity="${op}" stroke-width="1.4"/>`;
          }
        }
        // Vertical boundary (between this cell and the one to the right): dash runs north-south.
        if (gx + 1 < ISO_W) {
          const d = dom[gy * ISO_W + gx + 1];
          if (d && d.id && d.id !== c.id) {
            const col = langColor(c.share >= d.share ? c.id : d.id);
            const op = (0.35 + 0.4 * Math.max(c.share, d.share)).toFixed(2);
            dashes += `<line x1="${(x + cellW / 2).toFixed(1)}" y1="${(y - 3).toFixed(1)}" x2="${(x + cellW / 2).toFixed(1)}" y2="${(y + 3).toFixed(1)}" stroke="${col}" stroke-opacity="${op}" stroke-width="1.4"/>`;
          }
        }
      }
    }
    svg += dashes;
  }

  // Trade routes: curved, styled by contact type, beneath the settlements.
  for (let ei = 0; ei < state.edges.length; ei++) {
    const e = state.edges[ei];
    const a = byId.get(e.from), b = byId.get(e.to);
    if (!a || !b) continue;
    const pa = pos(a), pb = pos(b);
    const dx = pb.x - pa.x, dy = pb.y - pa.y;
    const len = Math.hypot(dx, dy) || 1;
    const off = (((ei * 2654435761) % 1000) / 1000 - 0.5) * Math.min(46, len * 0.28);
    const cx = (pa.x + pb.x) / 2 - (dy / len) * off;
    const cy = (pa.y + pb.y) / 2 + (dx / len) * off;
    const st = ROUTE_STYLE[e.type] || ROUTE_STYLE.trade;
    const width = st.width + e.strength * 1.4;
    const dashAttr = st.dash ? ` stroke-dasharray="${st.dash}"` : "";
    svg += `<path d="M ${pa.x.toFixed(1)} ${pa.y.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${pb.x.toFixed(1)} ${pb.y.toFixed(1)}" fill="none" stroke="${st.stroke}" stroke-opacity="${st.opacity}" stroke-width="${width.toFixed(2)}"${dashAttr} stroke-linecap="round"/>`;
  }

  // Settlements.
  for (const l of state.locations) {
    const dom = dominantLang(l);
    const p = pos(l);
    const color = dom ? langColor(dom.id) : "#5c6478";
    const isPlayerHold = dom && dom.id === state.playerLanguage;
    const share = l.totalSpeakers > 0 && dom ? (l.speakers[dom.id] ?? 0) / l.totalSpeakers : 0;
    const isStronghold = share >= 0.55;
    const isFringe = dom && (l.drift[dom.id] ?? 0) > 0.3;
    svg += `<g class="map-cell" data-loc="${l.id}">`;
    // Stronghold crown: a thin outer ring in the tongue's colour.
    if (isStronghold && !isPlayerHold) {
      svg += `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="11" fill="none" stroke="${color}" stroke-opacity="0.55" stroke-width="1.2"/>`;
    }
    // Fringe marker: a dashed outer ring where the dominant tongue has drifted.
    if (isFringe && !isStronghold) {
      svg += `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="10.5" fill="none" stroke="${color}" stroke-opacity="0.4" stroke-width="1" stroke-dasharray="2 2.5"/>`;
    }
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