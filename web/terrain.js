// Babel — the terrain. A pixel-art landmass with real cartographic depth:
// biomes interpolated from each place's geography and blended at ecotones,
// an elevation field shaded from the north-west light (hillshade relief),
// smooth splined rivers with estuaries, noise-carved lakes, fractal coastline
// with foam and offshore islands, elevation-banded mountains with contour
// lines, groved forests, directional dunes, pressure ridges and melt ponds,
// ocean currents — and worn roads baked along the static contact edges.
// Everything is deterministic in the world seed, so the terrain is static per
// world: built once, cached as a data-URL image, and the dynamic layer in
// map.js re-renders on top of it.

const TW = 320, TH = 200;             // pixel-art resolution
const WORLD_W = 900, WORLD_H = 560;   // the SVG viewBox the image fills

let terrainCache = { key: "", dataUrl: "" };

// --- deterministic noise ----------------------------------------------------
// int32 hash finalised with the MurmurHash3 avalanche. The shifts are LOGICAL
// (>>>): an arithmetic shift would XOR the sign bit with itself and cancel it,
// trapping the output in [0, 0.5] and starving every texture threshold. This
// returns a uniform [0, 1].
function hash2(x, y, seed) {
  let h = (x | 0) * 374761393 + (y | 0) * 668265263 + (seed | 0) * 974711;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967295;
}
function smoothstep(t) { return t * t * (3 - 2 * t); }
function valueNoise(x, y, seed) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const a = hash2(xi, yi, seed), b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed), d = hash2(xi + 1, yi + 1, seed);
  const u = smoothstep(xf), v = smoothstep(yf);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y, seed) {
  return valueNoise(x, y, seed) * 0.6
       + valueNoise(x * 2.13, y * 2.13, seed + 7) * 0.28
       + valueNoise(x * 4.7, y * 4.7, seed + 13) * 0.12;
}
// Ridged noise: sharp crests, for ridgelines and pressure ridges.
function ridge(x, y, seed) {
  return 1 - Math.abs(2 * valueNoise(x, y, seed) - 1);
}

// Ordered 4x4 Bayer matrix — the classic dithering grid.
const BAYER = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

// --- palettes ----------------------------------------------------------------
// Each biome: dark / base / light shades, dithered together by noise + Bayer.
const PAL = {
  coastal:    { dark: [179, 162, 113], base: [201, 185, 138], light: [221, 208, 164] },
  island:     { dark: [179, 162, 113], base: [201, 185, 138], light: [221, 208, 164] },
  plain:      { dark: [111, 140, 62],  base: [138, 168, 79],  light: [163, 189, 99] },
  forest:     { dark: [44, 80, 44],    base: [63, 107, 63],   light: [82, 125, 74] },
  mountain:   { dark: [107, 97, 86],   base: [138, 127, 114], light: [168, 156, 140] },
  arctic:     { dark: [194, 217, 228], base: [223, 238, 245], light: [244, 251, 253] },
  desert:     { dark: [196, 160, 106], base: [214, 181, 132], light: [230, 205, 159] },
  crossroads: { dark: [154, 133, 92],  base: [179, 157, 112], light: [201, 181, 133] },
  isolated:   { dark: [94, 108, 80],   base: [116, 133, 98],  light: [140, 158, 118] },
  river:      { dark: [58, 106, 143],  base: [74, 127, 165],  light: [96, 150, 188] },
};
const OCEAN_DEEP = [10, 46, 68], OCEAN_MID = [13, 59, 86], OCEAN_SHALLOW = [21, 90, 122], OCEAN_GLOW = [29, 112, 145];
const SAND = [232, 220, 184], ICE_SHORE = [240, 249, 252], ROCK_SHORE = [150, 138, 122];
const TREE = [29, 58, 29], TREE_DARK = [21, 44, 21], PEAK = [232, 228, 218], RIPPLE = [184, 146, 90], CRACK = [159, 192, 208];
const FOAM = [236, 245, 247];
const LAKE_DEEP = [34, 78, 104], LAKE_SHALLOW = [62, 112, 138], MARSH = [128, 132, 88];
const ROAD = [96, 78, 56], ROAD_LIGHT = [134, 112, 82];
const WADI = [228, 208, 162], OASIS = [70, 118, 62], POND = [56, 102, 126];
const PRESSURE = [250, 253, 255];

// Pick a dithered shade from a palette given a noise field n (0..1) and the
// pixel's Bayer cell. Returns [r,g,b].
function dither(pal, n, px, py) {
  const b = BAYER[py & 3][px & 3] / 16 - 0.5;   // -0.5..0.4375
  const t = n + b * 0.55;                        // dithered coordinate
  if (t < 0.34) return pal.dark;
  if (t < 0.72) return pal.base;
  return pal.light;
}
// Per-channel lerp of two colours (floats; quantised on write).
function mix(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}
// --- the landmass --------------------------------------------------------------
// Where each place sits in world space (matches mapGeom in map.js).
function placeWorldPos(l) {
  const marginX = 100, marginY = 80;
  const pitchX = (WORLD_W - 2 * marginX) / 5, pitchY = (WORLD_H - 2 * marginY) / 3;
  return { x: marginX + l.x * pitchX, y: marginY + l.y * pitchY };
}

// The map's coordinate frame: world size and a place -> world-point projection.
// map.js's renderMap draws settlements, routes and regions through this.
function mapGeom() {
  return { W: WORLD_W, H: WORLD_H, pos: (l) => placeWorldPos(l) };
}

// Biome names in a fixed order, so the headless preview can histogram them.
const BIOME_NAMES = ["coastal", "island", "plain", "forest", "mountain", "arctic", "desert", "crossroads", "isolated", "river"];
const BIOME_INDEX = Object.fromEntries(BIOME_NAMES.map((n, i) => [n, i]));

// Per-tag weight multiplier: distinctive biomes (crossroads, isolated, plain,
// river) are boosted so they win ground around their few places, while the
// ubiquitous coastal tag is damped so it stops blanketing the whole map.
const TAG_WEIGHT = {
  coastal: 0.55, island: 1.0, plain: 2.2, forest: 1.0, mountain: 1.1,
  arctic: 1.0, desert: 1.0, crossroads: 2.6, isolated: 2.6, river: 2.0,
};

// The landmass radius at a point: a noise-perturbed disc around the nearest
// place, tapered by an envelope toward the map edges so the land reads as an
// island surrounded by ocean rather than a frame filled edge to edge. A second,
// finer noise octave crenulates the coast so it reads hand-drawn, not smooth.
function landRadius(wx, wy, seed) {
  const coastNoise = fbm(wx * 0.012, wy * 0.012, seed);
  const fine = fbm(wx * 0.05, wy * 0.05, seed + 7);
  const dcx = (wx - WORLD_W / 2) / (WORLD_W / 2);
  const dcy = (wy - WORLD_H / 2) / (WORLD_H / 2);
  const envelope = Math.max(0, 1 - 0.45 * (dcx * dcx + dcy * dcy));
  return (85 + coastNoise * 70 + fine * 16) * envelope;
}

// Elevation: rolling base relief plus ridged noise, boosted near mountain
// geography. Drives the hillshade, the mountain elevation bands and contours.
function elevationAt(wx, wy, seed, mtnF) {
  const base = fbm(wx * 0.018, wy * 0.018, seed + 201);
  const ridged = ridge(wx * 0.03, wy * 0.03, seed + 202);
  return base * 0.5 + ridged * 0.5 * (0.3 + mtnF * 1.4);
}

// Is a world point on land? (Nearest place within its landmass radius.)
function isLandAt(x, y, places, seed) {
  let minD = Infinity;
  for (const { p } of places) {
    const dx = x - p.x, dy = y - p.y;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d < minD) minD = d;
  }
  return minD < landRadius(x, y, seed);
}

// Catmull-Rom spline through points, `segs` samples per segment — smooth
// rivers instead of jagged angle-walks.
function catmullRom(pts, segs) {
  const out = [];
  const get = (i) => pts[Math.max(0, Math.min(pts.length - 1, i))];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = get(i - 1), p1 = get(i), p2 = get(i + 1), p3 = get(i + 2);
    for (let s = 0; s < segs; s++) {
      const t = s / segs, t2 = t * t, t3 = t2 * t;
      out.push({
        x: 0.5 * ((2 * p1.x) + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
        y: 0.5 * ((2 * p1.y) + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
      });
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}
// Compute the whole terrain as an RGB pixel buffer. Pure: no DOM, so it can be
// run headlessly (a preview harness does exactly that).
function computeTerrainPixels(world) {
  const seed = world.seed | 0;
  const places = world.locations.map((l) => ({ id: l.id, p: placeWorldPos(l), geo: l.geo }));
  const rgb = new Uint8Array(TW * TH * 3);
  const biomeId = new Uint8Array(TW * TH).fill(255); // 255 = ocean
  const featureId = new Uint8Array(TW * TH);          // 0 none, 1 river, 2 lake, 3 road, 4 island
  const textureId = new Uint8Array(TW * TH);          // interior texture code, 0 = none
  const elev = new Float32Array(TW * TH);
  const mtnF = new Float32Array(TW * TH);
  const land = new Uint8Array(TW * TH);
  const biome2 = new Uint8Array(TW * TH);   // second biome, for ecotone blending
  const blend = new Uint8Array(TW * TH);    // ecotone blend amount 0..255
  const radiusAt = new Float32Array(TW * TH);
  const minDAt = new Float32Array(TW * TH);

  // Pass 1: geometry — land/ocean, the biome field, elevation, ecotone margins.
  for (let py = 0; py < TH; py++) {
    for (let px = 0; px < TW; px++) {
      const wx = (px + 0.5) * (WORLD_W / TW), wy = (py + 0.5) * (WORLD_H / TH);
      let minD = Infinity;
      const tagW = {};
      let totalW = 0;
      for (const { p, geo } of places) {
        const dx = wx - p.x, dy = wy - p.y;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d < minD) minD = d;
        const w = 1 / (d * d + 400);
        for (const t of geo) {
          const ww = w * (TAG_WEIGHT[t] ?? 1);
          tagW[t] = (tagW[t] || 0) + ww;
          totalW += ww;
        }
      }
      const radius = landRadius(wx, wy, seed);
      const idx = py * TW + px;
      radiusAt[idx] = radius;
      minDAt[idx] = minD;
      const isLand = minD <= radius;
      land[idx] = isLand ? 1 : 0;
      if (!isLand) continue;

      // Dominant and second biome, plus an ecotone blend where they are close,
      // ragged by noise so biome borders read as transitions, not cut lines.
      let b1 = "plain", b2 = "plain", w1 = 0, w2 = 0;
      for (const t in tagW) {
        const w = tagW[t];
        if (w > w1) { w2 = w1; b2 = b1; w1 = w; b1 = t; }
        else if (w > w2) { w2 = w; b2 = t; }
      }
      biomeId[idx] = BIOME_INDEX[b1] ?? 0;
      biome2[idx] = BIOME_INDEX[b2] ?? 0;
      const margin = (w1 - w2) / (w1 + w2 + 1e-9);
      let bl = margin < 0.3 ? 1 - margin / 0.3 : 0;
      if (bl > 0) bl *= 0.35 + 0.65 * fbm(wx * 0.08, wy * 0.08, seed + 303);
      blend[idx] = Math.round(Math.max(0, Math.min(1, bl)) * 255);

      const mF = Math.min(1, ((tagW.mountain || 0) / (totalW + 1e-9)) * 3);
      mtnF[idx] = mF;
      elev[idx] = elevationAt(wx, wy, seed, mF);
    }
  }
  // Pass 2: colour — biome shade, ecotone blend, interior texture, hillshade.
  for (let py = 0; py < TH; py++) {
    for (let px = 0; px < TW; px++) {
      const idx = py * TW + px;
      const i3 = idx * 3;
      const wx = (px + 0.5) * (WORLD_W / TW), wy = (py + 0.5) * (WORLD_H / TH);
      const minD = minDAt[idx], radius = radiusAt[idx];

      if (!land[idx]) {
        // Ocean: depth-shaded, with a lighter shelf near the coast, current
        // streaks in deep water, and a foam band at the water's edge.
        const depth = Math.min(1, (minD - radius) / 130);
        const n = fbm(wx * 0.05, wy * 0.05, seed + 31);
        let col;
        if (depth < 0.12) col = OCEAN_GLOW;
        else if (depth < 0.3) col = dither({ dark: OCEAN_SHALLOW, base: OCEAN_SHALLOW, light: OCEAN_MID }, n, px, py);
        else col = dither({ dark: OCEAN_MID, base: OCEAN_MID, light: OCEAN_DEEP }, n, px, py);
        if (depth >= 0.3 && fbm(wx * 0.008, wy * 0.028, seed + 501) > 0.62) col = mix(col, OCEAN_GLOW, 0.25);
        if (depth < 0.3 && ((px + py * 3) % 9) === 0 && n > 0.55) col = OCEAN_GLOW;
        if (minD < radius + 4 && fbm(wx * 0.12, wy * 0.12, seed + 17) > 0.5) col = mix(col, FOAM, 0.5);
        rgb[i3] = col[0]; rgb[i3 + 1] = col[1]; rgb[i3 + 2] = col[2];
        continue;
      }

      // Land: dominant biome, blended with the second at ecotones.
      const b1 = BIOME_NAMES[biomeId[idx]] || "plain";
      const pal = PAL[b1] || PAL.plain;
      const n = fbm(wx * 0.03, wy * 0.03, seed + 3);
      let col = dither(pal, n, px, py);
      const bl = blend[idx] / 255;
      if (bl > 0.02) {
        const pal2 = PAL[BIOME_NAMES[biome2[idx]] || b1] || PAL.plain;
        const n2 = fbm(wx * 0.035, wy * 0.035, seed + 5);
        col = mix(col, dither(pal2, n2, px, py), bl);
      }

      const mF = mtnF[idx], e = elev[idx];
      const tex = hash2(px, py, seed + 91);

      // Shoreline ring with foam, then interior texture per biome.
      if (minD > radius - 7) {
        col = b1 === "arctic" ? ICE_SHORE : b1 === "mountain" ? ROCK_SHORE : SAND;
        if (((px + py) & 1) === 0 && fbm(wx * 0.09, wy * 0.09, seed + 17) > 0.6) col = dither(pal, n, px, py);
        if (minD > radius - 3 && fbm(wx * 0.14, wy * 0.14, seed + 19) > 0.55) col = mix(col, FOAM, 0.6);
      } else {
        if (b1 === "forest") {
          // Groves: trees cluster where the grove field is high, with clearings.
          const grove = fbm(wx * 0.06, wy * 0.06, seed + 301);
          if (grove > 0.4 && tex > 0.72 - grove * 0.18) {
            const dark = grove > 0.72 && tex > 0.85;
            col = dark ? TREE_DARK : TREE;
            textureId[idx] = dark ? 2 : 1;
          }
        } else if (b1 === "mountain") {
          // Elevation bands: rock, high rock, snow line — plus contour lines.
          if (e > 0.72) { col = PEAK; textureId[idx] = 3; }
          else if (e > 0.56) col = pal.light;
          if ((e * 9) % 1 < 0.07) { col = mix(col, pal.dark, 0.55); textureId[idx] = 4; }
        } else if (b1 === "desert") {
          // Dunes follow a noise-driven direction; scrub dots; wadis below.
          const ang = fbm(wx * 0.02, wy * 0.02, seed + 311) * Math.PI;
          const v = Math.round(px * Math.cos(ang) + py * Math.sin(ang));
          if ((((v % 6) + 6) % 6) === 0 && tex > 0.5) { col = RIPPLE; textureId[idx] = 5; }
          else if (tex > 0.93) { col = mix(col, OASIS, 0.5); textureId[idx] = 6; }
        } else if (b1 === "arctic") {
          // Pressure ridges, melt ponds, and the old ice cracks.
          if (ridge(wx * 0.05, wy * 0.05, seed + 321) > 0.82) { col = PRESSURE; textureId[idx] = 7; }
          else if (fbm(wx * 0.04, wy * 0.04, seed + 331) > 0.78) { col = POND; textureId[idx] = 8; }
          else if (tex > 0.85) { col = CRACK; textureId[idx] = 9; }
        } else if (b1 === "crossroads") {
          if ((px * 2 + py) % 11 === 0 && tex > 0.6) { col = pal.dark; textureId[idx] = 10; }
        }
        // Wadis: dry beds scattered through desert and plain.
        if ((b1 === "desert" || b1 === "plain") && tex > 0.965) { col = WADI; textureId[idx] = 11; }
      }

      // Hillshade: light from the north-west, stronger on mountain slopes.
      const exl = px > 0 ? elev[idx - 1] : e;
      const exr = px < TW - 1 ? elev[idx + 1] : e;
      const eyu = py > 0 ? elev[idx - TW] : e;
      const eyd = py < TH - 1 ? elev[idx + TW] : e;
      let bright = 1 + ((exl - exr) + (eyu - eyd)) * (0.9 + mF * 1.8);
      bright = Math.max(0.72, Math.min(1.32, bright));
      col = [col[0] * bright, col[1] * bright, col[2] * bright];

      rgb[i3] = col[0]; rgb[i3 + 1] = col[1]; rgb[i3 + 2] = col[2];
    }
  }
  // Pass 3: water and roads painted over the base — islands offshore, lakes
  // inland, worn roads along the static contact edges, rivers last on top.
  paintIslands(rgb, featureId, places, seed, land);
  paintLakes(rgb, featureId, places, seed, biomeId, land, radiusAt, minDAt);
  paintRoads(rgb, featureId, places, world.edges, seed, land);
  paintRivers(rgb, featureId, places, seed);
  return { w: TW, h: TH, rgb, biomeId, featureId, textureId };
}

// Small offshore islands: for each place, walk outward in a seeded direction
// until the sea, then drop an island just beyond the coast, with a shore ring
// in the colour of the nearest geography.
function paintIslands(rgb, featureId, places, seed, land) {
  for (let pi = 0; pi < places.length; pi++) {
    const { p, geo } = places[pi];
    const roll = hash2(pi, 7, seed + 601);
    const count = roll > 0.62 ? 2 : roll > 0.38 ? 1 : 0;
    const ice = geo.includes("arctic");
    const interior = ice ? PAL.arctic.base : geo.includes("mountain") ? PAL.mountain.base : PAL.plain.base;
    for (let k = 0; k < count; k++) {
      const ang = hash2(pi, k, seed + 603) * Math.PI * 2;
      const r = 3 + hash2(pi, k, seed + 605) * 6;
      const dirx = Math.cos(ang), diry = Math.sin(ang);
      // Walk outward until off land, then nudge the island clear of the coast.
      let d = 8, cx = p.x, cy = p.y, found = false;
      while (d < 240) {
        cx = p.x + dirx * d; cy = p.y + diry * d;
        if (!isLandAt(cx, cy, places, seed)) { found = true; break; }
        d += 5;
      }
      if (!found) continue; // no sea in this direction
      cx += dirx * (r + 5); cy += diry * (r + 5);
      const x0 = Math.floor((cx - r - 2) / (WORLD_W / TW)), x1 = Math.ceil((cx + r + 2) / (WORLD_W / TW));
      const y0 = Math.floor((cy - r - 2) / (WORLD_H / TH)), y1 = Math.ceil((cy + r + 2) / (WORLD_H / TH));
      for (let py = y0; py <= y1; py++) {
        for (let px = x0; px <= x1; px++) {
          if (px < 0 || px >= TW || py < 0 || py >= TH) continue;
          const idx = py * TW + px;
          if (land[idx]) continue; // only offshore
          const wx = (px + 0.5) * (WORLD_W / TW), wy = (py + 0.5) * (WORLD_H / TH);
          const dist = Math.hypot(wx - cx, wy - cy);
          if (dist > r) continue;
          const i3 = idx * 3;
          const col = dist > r - 1.6 ? (ice ? ICE_SHORE : SAND) : interior;
          rgb[i3] = col[0]; rgb[i3 + 1] = col[1]; rgb[i3 + 2] = col[2];
          featureId[idx] = 4;
        }
      }
    }
  }
}

// Noise-carved inland lakes: water where the lake field is high, a shore ring
// just outside it, kept off the coast and out of the steep biomes.
function paintLakes(rgb, featureId, places, seed, biomeId, land, radiusAt, minDAt) {
  void places;
  for (let py = 0; py < TH; py++) {
    for (let px = 0; px < TW; px++) {
      const idx = py * TW + px;
      if (!land[idx]) continue;
      const b = BIOME_NAMES[biomeId[idx]];
      if (b !== "plain" && b !== "forest" && b !== "isolated") continue;
      if (minDAt[idx] > radiusAt[idx] - 12) continue;
      const wx = (px + 0.5) * (WORLD_W / TW), wy = (py + 0.5) * (WORLD_H / TH);
      const lakeN = fbm(wx * 0.025, wy * 0.025, seed + 401);
      if (lakeN <= 0.71) continue;
      const i3 = idx * 3;
      if (lakeN > 0.76) {
        const depth = Math.min(1, (lakeN - 0.76) / 0.18);
        const col = mix(LAKE_SHALLOW, LAKE_DEEP, depth);
        rgb[i3] = col[0]; rgb[i3 + 1] = col[1]; rgb[i3 + 2] = col[2];
        featureId[idx] = 2;
      } else {
        const col = b === "forest" ? MARSH : SAND;
        rgb[i3] = col[0]; rgb[i3 + 1] = col[1]; rgb[i3 + 2] = col[2];
      }
    }
  }
}
// Worn roads baked along the static contact edges: curved paths, width by
// edge strength, pebble highlights on the strong ones. Roads stay on land.
function paintRoads(rgb, featureId, places, edges, seed, land) {
  const byId = new Map(places.map((p) => [p.id, p]));
  for (let ei = 0; ei < edges.length; ei++) {
    const e = edges[ei];
    const a = byId.get(e.from), b = byId.get(e.to);
    if (!a || !b) continue;
    const dx = b.p.x - a.p.x, dy = b.p.y - a.p.y;
    const len = Math.hypot(dx, dy) || 1;
    const off = (hash2(ei, 3, seed + 611) - 0.5) * Math.min(56, len * 0.3);
    const cx = (a.p.x + b.p.x) / 2 - (dy / len) * off;
    const cy = (a.p.y + b.p.y) / 2 + (dx / len) * off;
    const steps = Math.max(10, Math.round(len / 5));
    const width = 1 + e.strength * 1.3;
    const r = width / 2;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = (1 - t) * (1 - t) * a.p.x + 2 * (1 - t) * t * cx + t * t * b.p.x;
      const y = (1 - t) * (1 - t) * a.p.y + 2 * (1 - t) * t * cy + t * t * b.p.y;
      const px = Math.round(x / (WORLD_W / TW)), py = Math.round(y / (WORLD_H / TH));
      for (let oy = -Math.ceil(r); oy <= Math.ceil(r); oy++) {
        for (let ox = -Math.ceil(r); ox <= Math.ceil(r); ox++) {
          const tx = px + ox, ty = py + oy;
          if (tx < 0 || tx >= TW || ty < 0 || ty >= TH) continue;
          if (Math.hypot(ox, oy) > r + 0.3) continue;
          const idx = ty * TW + tx;
          if (!land[idx]) continue;
          const i3 = idx * 3;
          const base = [rgb[i3], rgb[i3 + 1], rgb[i3 + 2]];
          const pebble = hash2(tx, ty, seed + 613) > 0.8 && e.strength > 0.5;
          const col = mix(base, pebble ? ROAD_LIGHT : ROAD, pebble ? 0.5 : 0.42);
          rgb[i3] = col[0]; rgb[i3 + 1] = col[1]; rgb[i3 + 2] = col[2];
          featureId[idx] = 3;
        }
      }
    }
  }
}

// Smooth splined rivers from river-tagged places down to the sea: narrow at
// the source, wide at the mouth, with a centre highlight and an estuary fan
// where the fresh water meets the sea.
function paintRivers(rgb, featureId, places, seed) {
  let cx = 0, cy = 0;
  for (const q of places) { cx += q.p.x; cy += q.p.y; }
  cx /= places.length; cy /= places.length;
  let ri = 0;
  for (const { p, geo } of places) {
    if (!geo.includes("river")) continue;
    ri++;
    const outward = Math.atan2(p.y - cy, p.x - cx);
    // Control points flowing outward, meandering, steered back seaward.
    const pts = [{ x: p.x, y: p.y }];
    let x = p.x, y = p.y, a = outward;
    for (let s = 0; s < 6; s++) {
      a += (hash2(s, ri, seed + 55) - 0.5) * 0.8;
      a = a * 0.72 + outward * 0.28 + (hash2(s, ri, seed + 56) - 0.5) * 0.5;
      x += Math.cos(a) * 42;
      y += Math.sin(a) * 42;
      pts.push({ x, y });
    }
    const samples = catmullRom(pts, 8);
    let offCount = 0;
    for (let i = 0; i < samples.length; i++) {
      const smp = samples[i];
      const t = i / (samples.length - 1);
      const width = 1 + t * 2;
      if (!isLandAt(smp.x, smp.y, places, seed)) offCount++;
      if (offCount > 3) break; // a few samples of estuary fan, then done
      const estuary = offCount > 0;
      const px = Math.round(smp.x / (WORLD_W / TW)), py = Math.round(smp.y / (WORLD_H / TH));
      const r = width / 2 + (estuary ? 1.5 : 0);
      for (let oy = -Math.ceil(r); oy <= Math.ceil(r); oy++) {
        for (let ox = -Math.ceil(r); ox <= Math.ceil(r); ox++) {
          const tx = px + ox, ty = py + oy;
          if (tx < 0 || tx >= TW || ty < 0 || ty >= TH) continue;
          const d = Math.hypot(ox, oy);
          if (d > r + 0.3) continue;
          const idx = ty * TW + tx;
          const i3 = idx * 3;
          // Centre highlight on the wider stretches; brackish mix in the fan.
          const centre = d < r * 0.5 && width >= 2;
          let col = centre ? PAL.river.light : PAL.river.base;
          if (estuary) col = mix(col, OCEAN_SHALLOW, 0.4);
          rgb[i3] = col[0]; rgb[i3 + 1] = col[1]; rgb[i3 + 2] = col[2];
          featureId[idx] = 1;
        }
      }
    }
  }
}
// --- presentation: pixel buffer -> canvas -> data-URL image ---------------------
function bufferToDataUrl(buf) {
  const canvas = document.createElement("canvas");
  canvas.width = buf.w;
  canvas.height = buf.h;
  const ctx = canvas.getContext("2d");
  const img = ctx.createImageData(buf.w, buf.h);
  for (let i = 0; i < buf.w * buf.h; i++) {
    img.data[i * 4] = buf.rgb[i * 3];
    img.data[i * 4 + 1] = buf.rgb[i * 3 + 1];
    img.data[i * 4 + 2] = buf.rgb[i * 3 + 2];
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL("image/png");
}

function getTerrainSvg() {
  const key = state.seed + ":" + state.locations.length + ":" + state.locations.map((l) => l.geo.join("")).join("");
  if (terrainCache.key !== key) {
    terrainCache.dataUrl = bufferToDataUrl(computeTerrainPixels(state));
    terrainCache.key = key;
  }
  return `<image href="${terrainCache.dataUrl}" x="0" y="0" width="${WORLD_W}" height="${WORLD_H}" preserveAspectRatio="none" style="image-rendering:pixelated"/>`;
}