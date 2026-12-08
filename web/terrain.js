// Babel — the terrain. A rendered landmass: biomes interpolated from each place's
// geography, an organic coastline, ocean beyond. The terrain is static per world
// (it depends only on geography, which never changes), so it is built once and
// cached; the dynamic layer in map.js re-renders each turn on top of it.

const BIOME_COLOR = {
  coastal: "#c9b98a", mountain: "#8a7f72", plain: "#a9b061", forest: "#3f6b3f",
  arctic: "#dde9f1", desert: "#d6b584", island: "#c9b98a", crossroads: "#b39d70",
  river: "#4a7fa5", isolated: "#7a8a6a",
};
const OCEAN = "#0d3b56";

let terrainCache = { key: "", svg: "" };

function hashNoise(x, y) {
  let h = (x | 0) * 374761393 + (y | 0) * 668265263;
  h = (h ^ (h >> 13)) * 1274126177;
  h = h ^ (h >> 16);
  return (h >>> 0) / 4294967295;
}

function shade(hex, factor) {
  const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16);
  const cl = (v) => Math.max(0, Math.min(255, Math.round(v * factor)));
  return `rgb(${cl(r)},${cl(g)},${cl(b)})`;
}

function mapGeom() {
  const W = 900, H = 560, marginX = 100, marginY = 80;
  const gridW = W - 2 * marginX, gridH = H - 2 * marginY;
  const pitchX = gridW / 5, pitchY = gridH / 3;
  const pos = (l) => ({ x: marginX + l.x * pitchX, y: marginY + l.y * pitchY });
  return { W, H, pos };
}

// Biome at a point: inverse-distance blend of nearby places' geography tags.
function biomeAt(px, py, pos) {
  const tagWeight = {};
  for (const l of state.locations) {
    const p = pos(l);
    const d2 = (px - p.x) ** 2 + (py - p.y) ** 2;
    const w = 1 / (d2 + 500);
    for (const t of l.geo) tagWeight[t] = (tagWeight[t] || 0) + w;
  }
  let best = null, bestW = 0;
  for (const t in tagWeight) if (tagWeight[t] > bestW) { bestW = tagWeight[t]; best = t; }
  return best;
}

function buildTerrain() {
  const { W, H, pos } = mapGeom();
  const tw = 45, th = 28;
  const cw = W / tw, ch = H / th;
  let svg = "";
  for (let ty = 0; ty < th; ty++) {
    for (let tx = 0; tx < tw; tx++) {
      const px = (tx + 0.5) * cw, py = (ty + 0.5) * ch;
      let minD2 = Infinity;
      for (const l of state.locations) {
        const p = pos(l);
        const d2 = (px - p.x) ** 2 + (py - p.y) ** 2;
        if (d2 < minD2) minD2 = d2;
      }
      const minD = Math.sqrt(minD2);
      const radius = 118 + hashNoise(tx * 7, ty * 7) * 34;
      let fill;
      if (minD > radius) {
        fill = shade(OCEAN, 0.88 + hashNoise(tx, ty) * 0.24);
      } else {
        const biome = biomeAt(px, py, pos);
        const base = BIOME_COLOR[biome] || BIOME_COLOR.plain;
        fill = shade(base, 0.86 + hashNoise(tx * 3, ty * 3) * 0.28);
      }
      svg += `<rect x="${(tx * cw).toFixed(1)}" y="${(ty * ch).toFixed(1)}" width="${(cw + 0.6).toFixed(1)}" height="${(ch + 0.6).toFixed(1)}" fill="${fill}"/>`;
    }
  }
  return svg;
}

function getTerrainSvg() {
  const key = state.seed + ":" + state.locations.length + ":" + state.locations.map((l) => l.geo.join("")).join("");
  if (terrainCache.key !== key) {
    terrainCache.svg = buildTerrain();
    terrainCache.key = key;
  }
  return terrainCache.svg;
}
