import {
  fbm2,
  fbm3,
  hash21,
  mulberry32,
} from "../core/noise";
import {
  addScaledRGB,
  clamp01,
  mixRGB,
  rgb,
  smoothstep,
} from "../core/color";
import { Material, type RGB, type SceneDefinition, type SceneSample } from "../core/types";

/**
 * "WORLD IN OUR HANDS" — a living Earth cradled by two bare hands.
 *
 * Composition follows the reference photograph: the globe centred, one hand
 * on each side, palms tilted inward, fingers curving up around the globe and
 * thumbs angling toward it. The hands are cropped right after the palm —
 * there are no arms, forearms or connecting shapes; every silhouette starts
 * and ends as a hand.
 *
 * All geometry is defined in a 768x560 design space (the export canvas for
 * the 128x56 / 6x10 configuration); sample() converts u,v into that space.
 * Every time term is periodic in loopDuration for seamless loops.
 */

const DW = 768;
const DH = 560;
const TAU = Math.PI * 2;

export const EARTH = { x: 384, y: 302, r: 148 };
/** View longitude: Atlantic-centred like the reference (Americas left, Africa/Europe right). */
const LON0 = -25;
const DEG = Math.PI / 180;

export interface HandSpec {
  /** palm centre in design px */
  cx: number;
  cy: number;
  /** frame tilt in radians; positive leans the fingertips toward the globe */
  tilt: number;
  scale: number;
  /** finger length jitter so the pair feels natural, not mirrored */
  jitter: number[];
  thumbLen: number;
  /** true mirrors the local frame so +x points toward the globe (right hand) */
  mirror: boolean;
}

export const LEFT_HAND: HandSpec = {
  cx: 148, cy: 330, tilt: 13 * DEG, scale: 1.0,
  jitter: [1.0, 1.06, 1.0, 0.94], thumbLen: 74, mirror: false,
};
export const RIGHT_HAND: HandSpec = {
  cx: 622, cy: 324, tilt: -11 * DEG, scale: 1.04,
  jitter: [1.04, 0.98, 1.05, 0.96], thumbLen: 70, mirror: true,
};

/** Coarse equirectangular continent outlines, [lon, lat] pairs (degrees). */
const LANDMASSES: number[][][] = [
  // North + Central America
  [
    [-166, 66], [-155, 71], [-130, 70], [-112, 73], [-96, 72], [-82, 74],
    [-70, 62], [-56, 52], [-66, 45], [-76, 40], [-81, 31], [-82, 25],
    [-90, 29], [-97, 26], [-105, 22], [-97, 16], [-92, 15], [-84, 10],
    [-78, 7], [-83, 12], [-92, 14], [-105, 20], [-112, 26], [-118, 33],
    [-124, 40], [-125, 48], [-135, 58], [-152, 60],
  ],
  // South America
  [
    [-78, 7], [-70, 12], [-60, 10], [-50, 0], [-35, -5], [-37, -12],
    [-48, -25], [-53, -34], [-58, -39], [-65, -45], [-70, -52], [-73, -54],
    [-75, -45], [-73, -35], [-70, -20], [-76, -14], [-80, -5], [-78, 2],
  ],
  // Africa
  [
    [-17, 15], [-10, 32], [0, 36], [10, 37], [20, 32], [32, 31], [35, 27],
    [43, 11], [51, 11], [48, 0], [40, -10], [35, -20], [33, -28],
    [26, -34], [19, -35], [14, -28], [12, -18], [9, -8], [9, 0], [6, 4],
    [-8, 4], [-13, 8],
  ],
  // Eurasia (coarse)
  [
    [-9, 38], [-8, 43], [-2, 48], [5, 52], [8, 57], [14, 55], [22, 56],
    [28, 60], [30, 70], [50, 72], [70, 73], [90, 75], [110, 77], [130, 73],
    [150, 70], [162, 66], [172, 66], [178, 64], [170, 60], [160, 58],
    [155, 50], [142, 46], [135, 40], [128, 38], [122, 30], [115, 22],
    [108, 12], [105, 8], [100, 12], [95, 18], [88, 22], [80, 15], [77, 8],
    [72, 20], [66, 25], [58, 25], [52, 28], [48, 30], [44, 42], [36, 36],
    [30, 41], [22, 38], [12, 44], [3, 42], [-9, 38],
  ],
  // Australia
  [
    [114, -22], [114, -33], [118, -35], [125, -32], [132, -32], [137, -35],
    [140, -38], [147, -38], [150, -33], [153, -27], [150, -22], [145, -15],
    [142, -11], [137, -12], [132, -11], [126, -14], [120, -19],
  ],
  // Greenland
  [
    [-45, 60], [-52, 63], [-55, 68], [-50, 72], [-40, 76], [-30, 78],
    [-22, 74], [-25, 70], [-32, 66], [-38, 62],
  ],
  // British Isles hint
  [
    [-5, 50], [-2, 53], [-4, 58], [-7, 55],
  ],
];

function pointInPolygon(lon: number, lat: number, poly: number[][]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function isLand(lon: number, lat: number): boolean {
  for (const poly of LANDMASSES) {
    if (pointInPolygon(lon, lat, poly)) return true;
  }
  return false;
}

export interface Rot {
  cos: number;
  sin: number;
}

/**
 * Hand coverage in local space. Local frame: origin at palm centre,
 * +x toward the globe, -y up along the fingers. Returns coverage 0..1 and
 * writes the local position for shading.
 */
export function handCoverage(spec: HandSpec, px: number, py: number, rot: Rot, local: { x: number; y: number }): number {
  const dx = px - spec.cx;
  const dy = py - spec.cy;
  // inverse rotation: world -> local (screen coords, y down)
  const lx0 = dx * rot.cos + dy * rot.sin;
  const ly = -dx * rot.sin + dy * rot.cos;
  // mirrored hands flip local x so +x always points toward the globe
  const lx = spec.mirror ? -lx0 : lx0;
  const s = spec.scale;
  const x = lx / s;
  const y = ly / s;
  local.x = x;
  local.y = y;

  // --- palm: rounded superellipse, slightly wider at the base (heel) ---
  const hw = 30;
  const hh = 43;
  const py2 = y > 0 ? y * 0.92 : y; // longer toward the wrist side
  const e = Math.pow(Math.abs(x) / hw, 2.6) + Math.pow(Math.abs(py2) / hh, 2.6);
  let cov = smoothstep(1.12, 0.88, e);

  // --- fingers: near-vertical spines that curve toward the globe ---
  const fingerX = [-22, -8, 7, 21];
  const fingerLen = [80, 94, 88, 70];
  const fingerW = [6.1, 6.7, 6.4, 5.8];
  const fingerBaseY = -hh + 8;
  for (let i = 0; i < 4; i++) {
    const L = fingerLen[i] * spec.jitter[i];
    const tt = (fingerBaseY - y) / L; // 0 at base, 1 at tip
    if (tt < -0.12 || tt > 1.12) continue;
    const tc = clamp01(tt);
    const splayX = (i - 1.35) * 7.2;
    const bendX = 11 + i * 2.2;
    const sx = fingerX[i] + splayX * tc + bendX * tt * tt;
    const halfW = fingerW[i] * (1 - 0.3 * tc);
    let d: number;
    if (tt >= 0 && tt <= 1) {
      d = Math.abs(x - sx);
    } else {
      const ey = tt > 1 ? fingerBaseY - L : fingerBaseY;
      const ex = tt > 1 ? fingerX[i] + splayX + bendX : fingerX[i];
      d = Math.hypot(x - ex, y - ey);
    }
    cov = Math.max(cov, smoothstep(halfW + 1.2, halfW - 1.2, d));
  }

  // --- thumb: from the globe-side edge, angling up and inward ---
  const tLen = spec.thumbLen;
  const tAng = 38 * DEG;
  const tbx = hw - 4;
  const tby = 12;
  const tvx = Math.sin(tAng);
  const tvy = -Math.cos(tAng);
  const rx = x - tbx;
  const ry = y - tby;
  const proj = rx * tvx + ry * tvy;
  if (proj > -8 && proj < tLen + 6) {
    const perp = Math.abs(rx * -tvy + ry * tvx);
    const tW = 8.2 * (1 - 0.3 * clamp01(proj / tLen));
    const capEnd = proj > tLen ? Math.hypot(proj - tLen, perp) : perp;
    cov = Math.max(cov, smoothstep(tW + 1.2, tW - 1.2, capEnd));
  }

  // --- wrist stub: cropped immediately, fading to nothing ---
  if (y > hh * 0.6) {
    const wW = 22 * (1 - clamp01((y - hh * 0.6) / 26));
    cov = Math.max(cov, smoothstep(wW + 1, wW - 1, Math.abs(x)) * smoothstep(26, 12, y - hh * 0.6));
  }

  return cov;
}

export function createWorldScene(): SceneDefinition {
  const loopDuration = 12;

  const particles: { x: number; y: number; r: number; fx: number; fy: number; px: number; py: number; s: number }[] = [];
  const rand = mulberry32(20261210);
  for (let i = 0; i < 22; i++) {
    particles.push({
      x: rand(), y: 0.1 + rand() * 0.85,
      r: 0.006 + rand() * 0.016,
      fx: 1 + Math.floor(rand() * 3), fy: 1 + Math.floor(rand() * 3),
      px: rand() * TAU, py: rand() * TAU,
      s: 0.5 + rand() * 0.5,
    });
  }

  const rotL: Rot = { cos: Math.cos(LEFT_HAND.tilt), sin: Math.sin(LEFT_HAND.tilt) };
  const rotR: Rot = { cos: Math.cos(RIGHT_HAND.tilt), sin: Math.sin(RIGHT_HAND.tilt) };
  const localL = { x: 0, y: 0 };
  const localR = { x: 0, y: 0 };

  const oceanDeep = rgb(0.015, 0.07, 0.18);
  const oceanLit = rgb(0.05, 0.28, 0.6);
  const oceanWarm = rgb(0.07, 0.4, 0.66);
  const landDeep = rgb(0.05, 0.16, 0.07);
  const landLit = rgb(0.16, 0.42, 0.16);
  const landArid = rgb(0.42, 0.33, 0.16);
  const ice = rgb(0.75, 0.85, 0.92);
  const atmoBlue = rgb(0.3, 0.6, 1.0);

  // key light from the upper left; Earth fill lights the inner sides of the hands
  const Lx = -0.52;
  const Ly = -0.6;

  const tmp1: RGB = rgb(0, 0, 0);

  function background(px: number, py: number, ph: number, out: RGB): void {
    const u = px / DW;
    const v = py / DH;
    const g = clamp01(1 - v * 0.8);
    out.r = 0.012 + 0.02 * g;
    out.g = 0.02 + 0.045 * g;
    out.b = 0.05 + 0.1 * g;
    // faint blue haze behind the globe
    const dx = (px - EARTH.x) / DW;
    const dy = (py - EARTH.y) / DH;
    const d = Math.hypot(dx, dy);
    addScaledRGB(out, rgb(0.05, 0.1, 0.22), Math.exp(-d * 4.2) * 0.7, out);
    // starfield with a calm twinkle subset
    const cu = Math.floor(px / 5.4);
    const cv = Math.floor(py / 5.4);
    const h = hash21(cu, cv, 4242);
    if (h > 0.982) {
      const jx = px - (cu + 0.3 + 0.4 * hash21(cu, cv, 5)) * 5.4;
      const jy = py - (cv + 0.3 + 0.4 * hash21(cu, cv, 6)) * 5.4;
      const tw = hash21(cu, cv, 9) > 0.6 ? 0.55 + 0.45 * Math.sin(ph * (1 + (Math.floor(h * 977) % 3)) + h * 40) : 1;
      const bright = ((h - 0.982) / 0.018) * tw * Math.exp(-(jx * jx + jy * jy) / 26);
      addScaledRGB(out, rgb(0.8, 0.88, 1.0), bright * 0.9, out);
    }
  }

  function drawEarth(px: number, py: number, ph: number, out: SceneSample): void {
    const dx = px - EARTH.x;
    const dy = py - EARTH.y;
    const d = Math.hypot(dx, dy);

    // outer atmosphere glow
    if (d > EARTH.r) {
      const glow = Math.exp(-(d - EARTH.r) / 16) * (0.5 + 0.12 * Math.sin(ph));
      addScaledRGB(out.color, atmoBlue, glow * 0.55, out.color);
      return;
    }

    const nx = dx / EARTH.r;
    const ny = dy / EARTH.r;
    const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
    const diff = nx * Lx + ny * Ly + nz * 0.62;
    const day = smoothstep(-0.28, 0.5, diff);

    // limb + fresnel
    const limb = 0.35 + 0.65 * nz;
    const fres = Math.pow(1 - nz, 2.6);

    // --- geography ---
    const lon = (((Math.atan2(nx, nz) * 180) / Math.PI + LON0 + 540) % 360) - 180;
    const lat = (Math.asin(Math.max(-1, Math.min(1, ny))) * 180) / Math.PI;
    const land = isLand(lon, lat);

    // ocean
    const wave = fbm3(
      Math.cos((lon * DEG) * 6),
      Math.sin((lon * DEG) * 6),
      lat * DEG * 5 + 2 * Math.sin(ph * 0.8),
      3, 711,
    );
    mixRGB(oceanDeep, wave > 0.55 ? oceanWarm : oceanLit, clamp01(0.25 + wave * 0.5), out.color);
    out.material = Material.Water;
    const spec = Math.pow(Math.max(0, nx * -0.42 + ny * -0.5 + nz * 0.75), 24) * 0.9;
    addScaledRGB(out.color, rgb(1.0, 0.98, 0.9), spec * day, out.color);

    if (land) {
      const tex = fbm2(lon * 0.55, lat * 0.55, 3, 731);
      mixRGB(landDeep, landLit, clamp01(0.25 + tex * 0.75), tmp1);
      // desert belts (Sahara / Arabia / Australia)
      const arid = smoothstep(0.45, 0.75, fbm2(lon * 0.3 + 40, lat * 0.5, 3, 741)) * smoothstep(38, 18, Math.abs(lat));
      mixRGB(tmp1, landArid, arid * 0.75, tmp1);
      // ice caps
      if (lat > 66 || (lat > 60 && lon < -20)) mixRGB(tmp1, ice, smoothstep(66, 74, lat), tmp1);
      mixRGB(out.color, tmp1, smoothstep(0.25, 0.6, day) + 0.08, out.color);
      out.material = Material.Rock;
    }

    // --- clouds: slowly morphing bands ---
    const cl = fbm3(
      Math.cos(lon * DEG * 5),
      Math.sin(lon * DEG * 5),
      lat * DEG * 3.2 + 0.06 * Math.sin(ph * 2 + lon * DEG),
      4, 751,
    );
    const cloud = smoothstep(0.52, 0.78, cl) * (0.32 + 0.1 * Math.sin(ph + lat * DEG * 6));
    mixRGB(out.color, rgb(0.82, 0.88, 0.95), cloud * (0.35 + 0.65 * day), out.color);
    if (cloud > 0.3) out.material = Material.Sky;

    // lighting grade
    const night = (1 - day) * 0.1;
    out.color.r = out.color.r * (0.25 + 0.75 * day) + night * 0.02;
    out.color.g = out.color.g * (0.25 + 0.75 * day) + night * 0.04;
    out.color.b = out.color.b * (0.25 + 0.75 * day) + night * 0.09;
    out.color.r *= limb;
    out.color.g *= limb;
    out.color.b *= limb;
    addScaledRGB(out.color, atmoBlue, fres * (0.3 + 0.5 * day), out.color);
  }

  function drawHand(
    spec: HandSpec,
    rot: Rot,
    local: { x: number; y: number },
    px: number,
    py: number,
    ph: number,
    out: RGB,
  ): number {
    const cov = handCoverage(spec, px, py, rot, local);
    if (cov <= 0.003) return 0;
    const { x, y } = local;

    // pseudo-normal from the palm/finger surface
    const nx = clamp01(0.5 + x / 46) * 2 - 1;
    const ny = clamp01(0.5 + y / 52) * 2 - 1;
    const key = clamp01(0.55 + (nx * Lx + ny * Ly) * 0.55);
    // Earth fill: warm-blue bounce on the globe-facing side
    const dirE = Math.hypot(EARTH.x - px, EARTH.y - py);
    const ex = (EARTH.x - px) / dirE;
    const ey = (EARTH.y - py) / dirE;
    const earthFill = clamp01(nx * ex + ny * ey) * smoothstep(360, 210, dirE);
    const breath = 0.92 + 0.08 * Math.sin(ph);

    const skinShadow = rgb(0.2, 0.115, 0.075);
    const skinMid = rgb(0.52, 0.32, 0.21);
    const skinLit = rgb(0.93, 0.7, 0.52);
    mixRGB(skinShadow, skinMid, clamp01(key * 1.1), out);
    mixRGB(out, skinLit, clamp01(Math.pow(key, 2.2) * 1.05), out);
    addScaledRGB(out, rgb(0.35, 0.5, 0.62), earthFill * 0.55 * breath, out);

    // palm creases (heart + head lines) in local space
    if (y > -18 && y < 30 && Math.abs(x) < 30) {
      const c1 = Math.exp(-Math.pow(y - (-6 - x * 0.22), 2) / 9) * smoothstep(26, 8, Math.abs(x));
      const c2 = Math.exp(-Math.pow(y - (10 - x * 0.3), 2) / 8) * smoothstep(24, 6, Math.abs(x + 4));
      addScaledRGB(out, rgb(0.16, 0.07, 0.04), (c1 + c2) * 0.55, out);
    }
    // finger joint creases
    const fingerBaseY = -35;
    for (let i = 0; i < 4; i++) {
      const L = [76, 90, 84, 68][i] * spec.jitter[i];
      const bx = [-21, -7, 7, 20][i];
      for (const jt of [0.38, 0.7]) {
        const jy = fingerBaseY - L * jt;
        if (Math.abs(x - bx) < 7 && Math.abs(y - jy) < 2.2) {
          addScaledRGB(out, rgb(0.18, 0.09, 0.05), 0.5, out);
        }
      }
    }
    // thumb joint
    if (Math.abs(y - (-16)) < 2.2 && x > 18 && x < 30) {
      addScaledRGB(out, rgb(0.18, 0.09, 0.05), 0.4, out);
    }

    // sticker-style silhouette outline so hands read at README size
    const edge = 1 - smoothstep(0.12, 0.6, cov);
    mixRGB(out, rgb(0.04, 0.03, 0.05), edge * 0.92, out);

    return cov;
  }

  const sample: SceneDefinition["sample"] = (u, v, t, out: SceneSample) => {
    const ph = (t / loopDuration) * TAU;
    const px = u * DW;
    const py = v * DH;

    background(px, py, ph, out.color);
    out.material = Material.Sky;

    // the living globe
    drawEarth(px, py, ph, out);

    // hands over everything (they cradle the globe)
    const covL = drawHand(LEFT_HAND, rotL, localL, px, py, ph, out.color);
    if (covL > 0.25) out.material = Material.Generic;
    const covR = drawHand(RIGHT_HAND, rotR, localR, px, py, ph, out.color);
    if (covR > 0.25) out.material = Material.Generic;

    // drifting light motes
    for (const p of particles) {
      const fx = (p.x + 0.012 * Math.sin(ph * p.fx + p.px)) * DW;
      const fy = (p.y + 0.02 * Math.sin(ph * p.fy + p.py)) * DH;
      const d2 = (px - fx) * (px - fx) + (py - fy) * (py - fy);
      const pulse = 0.4 + 0.6 * (0.5 + 0.5 * Math.sin(ph * 3 + p.px * 3));
      const glow = Math.exp(-d2 / (p.r * p.r * 9000)) * p.s * pulse;
      if (glow > 0.01) {
        addScaledRGB(out.color, rgb(0.55, 0.75, 1.0), glow * 0.7, out.color);
        if (glow > 0.5) out.material = Material.Emissive;
      }
    }
  };

  return {
    id: "world",
    name: "world",
    title: "WORLD IN OUR HANDS",
    description:
      "A living Earth cradled by two hands: real continents, drifting clouds and atmospheric glow.",
    loopDuration,
    baseColor: rgb(0.01, 0.02, 0.05),
    sample,
  };
}
