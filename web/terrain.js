// Babel — the terrain. A pixel-art landmass: biomes interpolated from each
// place's geography, drawn pixel by pixel with dithered palettes, an organic
// coastline, meandering rivers, mountain caps and forest texture — then scaled
// up crisp. The terrain is static per world (it depends only on geography,
// which never changes), so it is built once, cached as a data-URL image, and
// the dynamic layer in map.js re-renders on top of it.

const TW = 320, TH = 200;             // pixel-art resolution
const WORLD_W = 900, WORLD_H = 560;   // the SVG viewBox the image fills

let terrainCache = { key: "", dataUrl: "" };

// --- deterministic noise ----------------------------------------------------
function hash2(x, y, seed) {
  let h = (x | 0) * 374761393 + (y | 0) * 668265263 + (seed | 0) * 974711;
  h = (h ^ (h >> 13)) * 1274126177;
  h = h ^ (h >> 16);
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
const TREE = [29, 58, 29], PEAK = [232, 228, 218], RIPPLE = [184, 146, 90], CRACK = [159, 192, 208];

// Pick a dithered shade from a palette given a noise field n (0..1) and the
// pixel's Bayer cell. Returns [r,g,b].
function dither(pal, n, px, py) {
  const b = BAYER[py & 3][px & 3] / 16 - 0.5;   // -0.5..0.4375
  const t = n + b * 0.55;                        // dithered coordinate
  if (t < 0.34) return pal.dark;
  if (t < 0.72) return pal.base;
  return pal.light;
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
// island surrounded by ocean rather than a frame filled edge to edge.
function landRadius(wx, wy, seed) {
  const coastNoise = fbm(wx * 0.012, wy * 0.012, seed);
  const dcx = (wx - WORLD_W / 2) / (WORLD_W / 2);
  const dcy = (wy - WORLD_H / 2) / (WORLD_H / 2);
  const envelope = Math.max(0, 1 - 0.45 * (dcx * dcx + dcy * dcy));
  return (85 + coastNoise * 70) * envelope;
}

// Compute the whole terrain as an RGB pixel buffer. Pure: no DOM, so it can be
// run headlessly (the preview tool does exactly that).
function computeTerrainPixels(world) {
  const seed = world.seed | 0;
  const places = world.locations.map((l) => ({ p: placeWorldPos(l), geo: l.geo }));
  const rgb = new Uint8Array(TW * TH * 3);
  const biomeId = new Uint8Array(TW * TH).fill(255); // 255 = ocean

  for (let py = 0; py < TH; py++) {
    for (let px = 0; px < TW; px++) {
      const wx = (px + 0.5) * (WORLD_W / TW), wy = (py + 0.5) * (WORLD_H / TH);

      // Distance to the nearest place, and the geography-weighted biome field.
      let minD = Infinity;
      const tagW = {};
      for (const { p, geo } of places) {
        const dx = wx - p.x, dy = wy - p.y;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d < minD) minD = d;
        const w = 1 / (d * d + 400);
        for (const t of geo) tagW[t] = (tagW[t] || 0) + w * (TAG_WEIGHT[t] ?? 1);
      }

      // Organic coastline: envelope-tapered, noise-perturbed radius.
      const radius = landRadius(wx, wy, seed);
      const i3 = (py * TW + px) * 3;

      if (minD > radius) {
        // Ocean: depth-shaded, with a lighter shelf near the coast.
        const depth = Math.min(1, (minD - radius) / 130);
        const n = fbm(wx * 0.05, wy * 0.05, seed + 31);
        let col;
        if (depth < 0.12) col = OCEAN_GLOW;
        else if (depth < 0.3) col = dither({ dark: OCEAN_SHALLOW, base: OCEAN_SHALLOW, light: OCEAN_MID }, n, px, py);
        else col = dither({ dark: OCEAN_MID, base: OCEAN_MID, light: OCEAN_DEEP }, n, px, py);
        // Wave dashes on the shallow shelf.
        if (depth < 0.3 && ((px + py * 3) % 9) === 0 && n > 0.55) col = OCEAN_GLOW;
        rgb[i3] = col[0]; rgb[i3 + 1] = col[1]; rgb[i3 + 2] = col[2];
        continue;
      }

      // Land: dominant geography tag decides the biome.
      let biome = "plain", bestW = 0;
      for (const t in tagW) if (tagW[t] > bestW) { bestW = tagW[t]; biome = t; }
      biomeId[py * TW + px] = BIOME_INDEX[biome] ?? 0;
      const pal = PAL[biome] || PAL.plain;

      // Base shade from a broad noise field, dithered.
      const n = fbm(wx * 0.03, wy * 0.03, seed + 3);
      let col = dither(pal, n, px, py);

      // Shoreline: the outer ring of land takes the shore colour of its biome.
      if (minD > radius - 7) {
        col = biome === "arctic" ? ICE_SHORE : biome === "mountain" ? ROCK_SHORE : SAND;
        if (((px + py) & 1) === 0 && fbm(wx * 0.09, wy * 0.09, seed + 17) > 0.6) col = dither(pal, n, px, py);
      } else {
        // Interior texture per biome.
        const tex = hash2(px, py, seed + 91);
        if (biome === "forest" && tex > 0.72) col = TREE;                       // tree dots
        else if (biome === "mountain" && tex > 0.8 && n > 0.55) col = PEAK;     // snow caps
        else if (biome === "desert" && ((px + (py >> 1)) % 6) === 0 && tex > 0.5) col = RIPPLE; // dunes
        else if (biome === "arctic" && tex > 0.85) col = CRACK;                 // ice cracks
        else if (biome === "crossroads" && ((px * 2 + py) % 11) === 0 && tex > 0.6) col = pal.dark; // road marks
      }

      rgb[i3] = col[0]; rgb[i3 + 1] = col[1]; rgb[i3 + 2] = col[2];
    }
  }

  paintRivers(rgb, places, seed);
  return { w: TW, h: TH, rgb, biomeId };
}

// Meandering rivers from river-tagged places down to the sea.
function paintRivers(rgb, places, seed) {
  let ri = 0;
  for (const { p, geo } of places) {
    if (!geo.includes("river")) continue;
    ri++;
    // Flow away from the landmass centre, jittered by noise.
    let cx = 0, cy = 0;
    for (const q of places) { cx += q.p.x; cy += q.p.y; }
    cx /= places.length; cy /= places.length;
    let ang = Math.atan2(p.y - cy, p.x - cx);
    let x = p.x, y = p.y;
    for (let step = 0; step < 70; step++) {
      ang += (hash2(step, ri, seed + 55) - 0.5) * 0.9;
      x += Math.cos(ang) * 7;
      y += Math.sin(ang) * 7;
      if (x < 4 || x > WORLD_W - 4 || y < 4 || y > WORLD_H - 4) break;
      // Paint a 2px-wide river, stopping once we are well into the ocean.
      const px = Math.round(x / (WORLD_W / TW)), py = Math.round(y / (WORLD_H / TH));
      const onLand = places.some((q) => {
        const dx = x - q.p.x, dy = y - q.p.y;
        return Math.sqrt(dx * dx + dy * dy) < landRadius(x, y, seed) - 4;
      });
      if (!onLand && step > 8) break;
      for (let oy = 0; oy <= 1; oy++) {
        const ty = py + oy;
        if (ty < 0 || ty >= TH) continue;
        for (let ox = 0; ox <= 1; ox++) {
          const tx = px + ox;
          if (tx < 0 || tx >= TW) continue;
          const i3 = (ty * TW + tx) * 3;
          const shade = hash2(tx, ty, seed + 77) > 0.5 ? PAL.river.light : PAL.river.base;
          rgb[i3] = shade[0]; rgb[i3 + 1] = shade[1]; rgb[i3 + 2] = shade[2];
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