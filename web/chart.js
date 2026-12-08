// Babel — the share-over-time chart. One line per tongue, coloured to match the
// map, plotting world speaker share against turn. This is the observatory view:
// the ecology rising, fracturing, fusing and falling, turn by turn.

function renderChart() {
  const W = 760, H = 250, m = { l: 36, r: 14, t: 12, b: 24 };
  const iw = W - m.l - m.r, ih = H - m.t - m.b;
  const maxTurn = Math.max(1, state ? state.turn : 0, shareHistory.length ? shareHistory[shareHistory.length - 1].turn : 0);
  const x = (t) => m.l + (t / maxTurn) * iw;
  const y = (v) => m.t + (1 - v) * ih;

  let svg = `<svg viewBox="0 0 ${W} ${H}" width="100%" style="max-width:${W}px" role="img" aria-label="share over time">`;

  // Horizontal gridlines + y labels.
  for (const gv of [0, 0.25, 0.5, 0.75, 1]) {
    svg += `<line x1="${m.l}" y1="${y(gv).toFixed(1)}" x2="${W - m.r}" y2="${y(gv).toFixed(1)}" stroke="#232a3a" stroke-width="1"/>`;
    svg += `<text x="${m.l - 6}" y="${(y(gv) + 3).toFixed(1)}" fill="#5c6478" font-size="9" text-anchor="end">${gv * 100}%</text>`;
  }
  // X labels (turns).
  const step = Math.max(1, Math.round(maxTurn / 8));
  for (let t = 0; t <= maxTurn; t += step) {
    svg += `<text x="${x(t).toFixed(1)}" y="${H - 6}" fill="#5c6478" font-size="9" text-anchor="middle">t${t}</text>`;
  }
  // Current-turn marker.
  if (state && state.turn > 0) {
    svg += `<line x1="${x(state.turn).toFixed(1)}" y1="${m.t}" x2="${x(state.turn).toFixed(1)}" y2="${m.t + ih}" stroke="#22d3ee" stroke-opacity="0.35" stroke-width="1" stroke-dasharray="3 3"/>`;
  }

  // One polyline per tongue.
  if (state) {
    state.languages.forEach((lang, idx) => {
      const color = colorFor(idx);
      const pts = [];
      for (const hp of shareHistory) {
        const v = hp.shares[lang.id];
        if (v !== undefined) pts.push(`${x(hp.turn).toFixed(1)},${y(v).toFixed(1)}`);
      }
      if (pts.length === 0) return;
      const isPlayer = lang.id === state.playerLanguage;
      const cls = "chart-line" + (isPlayer ? " player" : "");
      const dash = lang.isCreole ? ` stroke-dasharray="5 3"` : "";
      if (pts.length === 1) {
        const [cx, cy] = pts[0].split(",");
        svg += `<circle cx="${cx}" cy="${cy}" r="2.5" fill="${color}"><title>${escapeXml(lang.name)}</title></circle>`;
      } else {
        svg += `<polyline class="${cls}" points="${pts.join(" ")}" stroke="${color}"${dash} stroke-linejoin="round"><title>${escapeXml(lang.name)}${lang.isCreole ? " (creole)" : ""}</title></polyline>`;
      }
    });
  }
  svg += `</svg>`;
  chartEl.innerHTML = svg;
}
