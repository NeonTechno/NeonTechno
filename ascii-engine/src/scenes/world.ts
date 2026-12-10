import { fbm2, fbm3, hash21 } from "../core/noise";
import {
  addScaledRGB,
  clamp01,
  mixRGB,
  rgb,
  smoothstep,
} from "../core/color";
import { Material, type RGB, type SceneDefinition, type SceneSample } from "../core/types";

const ASPECT = 4 / 3;
const TAU = Math.PI * 2;

/** Globe placement in aspect-corrected space (x = (u-0.5)*ASPECT, y = v-0.5). */
const GX = 0;
const GY = -0.1;
const GR = 0.155;

/** Shared key light: upper-left, toward the viewer. */
const LX = 0.45;
const LY = -0.5;
const LZ = 0.74;
const LN = Math.sqrt(LX * LX + LY * LY + LZ * LZ);
const Lx = LX / LN;
const Ly = LY / LN;
const Lz = LZ / LN;

const INK: RGB = rgb(0.09, 0.055, 0.04);
const INK_W = 0.0075;

const SKIN_DEEP: RGB = rgb(0.36, 0.21, 0.13);
const SKIN_MID: RGB = rgb(0.78, 0.55, 0.38);
const SKIN_LIT: RGB = rgb(0.96, 0.76, 0.58);

interface Curve {
  x0: number;
  y0: number;
  cx: number;
  cy: number;
  x1: number;
  y1: number;
  w0: number;
  w1: number;
}

/** Right-hand digit curves (quadratic beziers, aspect space); left hand mirrors x. */
const FINGERS: Curve[] = [
  { x0: 0.10, y0: 0.058, cx: 0.066, cy: -0.025, x1: 0.072, y1: -0.088, w0: 0.0245, w1: 0.017 },
  { x0: 0.152, y0: 0.044, cx: 0.122, cy: -0.04, x1: 0.118, y1: -0.102, w0: 0.025, w1: 0.018 },
  { x0: 0.204, y0: 0.037, cx: 0.184, cy: -0.045, x1: 0.174, y1: -0.102, w0: 0.023, w1: 0.016 },
  { x0: 0.254, y0: 0.038, cx: 0.241, cy: -0.04, x1: 0.232, y1: -0.086, w0: 0.019, w1: 0.014 },
];

const THUMB: Curve = { x0: 0.125, y0: 0.095, cx: 0.072, cy: 0.108, x1: 0.022, y1: 0.12, w0: 0.022, w1: 0.0155 };

const PALM_CX = 0.2;
const PALM_CY = 0.125;
const PALM_A = 0.115;
const PALM_B = 0.078;
const PALM_AX = 0.447;
const PALM_AY = 0.894;

const FORE_X0 = 0.262;
const FORE_Y0 = 0.238;
const FORE_X1 = 0.375;
const FORE_Y1 = 0.5;
const FORE_W = 0.055;

const PART_PALM = 0;
const PART_FINGER = 1;
const PART_THUMB = 5;
const PART_FORE = 6;

interface HandHit {
  d: number;
  part: number;
  /** finger index (0..3) when part === PART_FINGER */
  fi: number;
  /** curve parameter of the closest feature, 0..1 */
  s: number;
  /** signed lateral offset from the centreline at the closest feature */
  e: number;
  /** unit 2D normal pointing away from the limb axis (screen space) */
  nx: number;
  ny: number;
}

const hit: HandHit = { d: 0, part: 0, fi: 0, s: 0, e: 0, nx: 0, ny: 0 };
const hit2: HandHit = { d: 0, part: 0, fi: 0, s: 0, e: 0, nx: 0, ny: 0 };

const seg = { d: 0, s: 0, nx: 0, ny: 0 };

function segDist(
  px: number,
  py: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  out: typeof seg,
): number {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len2 = dx * dx + dy * dy;
  let t = len2 > 0 ? ((px - x0) * dx + (py - y0) * dy) / len2 : 0;
  if (t < 0) t = 0;
  if (t > 1) t = 1;
  const cx = x0 + dx * t;
  const cy = y0 + dy * t;
  const ex = px - cx;
  const ey = py - cy;
  const d = Math.sqrt(ex * ex + ey * ey);
  out.d = d;
  out.s = t;
  if (d > 1e-6) {
    out.nx = ex / d;
    out.ny = ey / d;
  } else {
    out.nx = -dy / Math.sqrt(len2 || 1);
    out.ny = dx / Math.sqrt(len2 || 1);
  }
  return d;
}

function curvePoint(c: Curve, s: number, out: { x: number; y: number; w: number }): void {
  const om = 1 - s;
  out.x = om * om * c.x0 + 2 * om * s * c.cx + s * s * c.x1;
  out.y = om * om * c.y0 + 2 * om * s * c.cy + s * s * c.y1;
  out.w = c.w0 + (c.w1 - c.w0) * s;
}

const cp = { x: 0, y: 0, w: 0 };

function curveDist(
  px: number,
  py: number,
  c: Curve,
  out: HandHit,
): number {
  let bd = 1e9;
  let bs = 0;
  let bw = c.w0;
  for (let i = 0; i <= 8; i++) {
    const s = i / 8;
    curvePoint(c, s, cp);
    const dx = px - cp.x;
    const dy = py - cp.y;
    const d = Math.sqrt(dx * dx + dy * dy) - cp.w * 0.5;
    if (d < bd) {
      bd = d;
      bs = s;
      bw = cp.w;
    }
  }
  return bd + bs * 0 + bw * 0 + (bs * 1e-9);
}

const curveBest = { s: 0, w: 0, x: 0, y: 0 };

function curveDistFull(px: number, py: number, c: Curve, out: HandHit): void {
  let bd = 1e9;
  let bs = 0;
  let bw = c.w0;
  for (let i = 0; i <= 8; i++) {
    const s = i / 8;
    curvePoint(c, s, cp);
    const dx = px - cp.x;
    const dy = py - cp.y;
    const d = Math.sqrt(dx * dx + dy * dy) - cp.w * 0.5;
    if (d < bd) {
      bd = d;
      bs = s;
      bw = cp.w;
      curveBest.x = cp.x;
      curveBest.y = cp.y;
    }
  }
  const dx = px - curveBest.x;
  const dy = py - curveBest.y;
  const dl = Math.sqrt(dx * dx + dy * dy) || 1e-6;
  if (bd <= out.d) {
    out.d = bd;
    out.part = PART_FINGER;
    out.s = bs;
    out.e = dl / (bw * 0.5);
    out.nx = dx / dl;
    out.ny = dy / dl;
  }
}

function thumbDistFull(px: number, py: number, out: HandHit): void {
  let bd = 1e9;
  let bs = 0;
  let bw = THUMB.w0;
  for (let i = 0; i <= 8; i++) {
    const s = i / 8;
    curvePoint(THUMB, s, cp);
    const dx = px - cp.x;
    const dy = py - cp.y;
    const d = Math.sqrt(dx * dx + dy * dy) - cp.w * 0.5;
    if (d < bd) {
      bd = d;
      bs = s;
      bw = cp.w;
      curveBest.x = cp.x;
      curveBest.y = cp.y;
    }
  }
  const dx = px - curveBest.x;
  const dy = py - curveBest.y;
  const dl = Math.sqrt(dx * dx + dy * dy) || 1e-6;
  if (bd <= out.d) {
    out.d = bd;
    out.part = PART_THUMB;
    out.s = bs;
    out.e = dl / (bw * 0.5);
    out.nx = dx / dl;
    out.ny = dy / dl;
  }
}

function palmLocal(px: number, py: number, out: { s: number; q: number; d: number }): void {
  const dx = px - PALM_CX;
  const dy = py - PALM_CY;
  const s = dx * PALM_AX + dy * PALM_AY;
  const q = -dx * PALM_AY + dy * PALM_AX;
  const e = Math.sqrt(
    Math.pow(Math.abs(s) / PALM_A, 4) + Math.pow(Math.abs(q) / PALM_B, 4),
  );
  out.s = s / PALM_A;
  out.q = q / PALM_B;
  out.d = (e - 1) * Math.min(PALM_A, PALM_B);
}

const pl = { s: 0, q: 0, d: 0 };

function handDist(px: number, py: number, out: HandHit): void {
  out.d = 1e9;
  out.part = -1;
  const mx = Math.abs(px);

  palmLocal(mx, py, pl);
  if (pl.d < out.d) {
    out.d = pl.d;
    out.part = PART_PALM;
    out.s = pl.s;
    out.e = pl.q;
    out.nx = 0;
    out.ny = 0;
  }

  for (let i = 0; i < FINGERS.length; i++) {
    curveDistFull(mx, py, FINGERS[i], out);
    if (out.part === PART_FINGER) out.fi = i;
  }

  thumbDistFull(mx, py, out);

  // forearm fading into the bottom shadow
  const tf = segDist(mx, py, FORE_X0, FORE_Y0, FORE_X1, FORE_Y1, seg);
  const df = tf - FORE_W * 0.5;
  if (df < out.d) {
    out.d = df;
    out.part = PART_FORE;
    out.s = seg.s;
    out.nx = seg.nx;
    out.ny = seg.ny;
  }

  if (px < 0) out.nx = -out.nx;
}

function globeGlowPulse(ph: number): number {
  return 0.82 + 0.18 * Math.sin(ph * 2);
}

function landMask(lon: number, lat: number): number {
  const cyl = fbm3(Math.cos(lon) * 0.95, Math.sin(lon) * 0.95, lat * 1.7, 4, 91);
  const detail = fbm3(Math.cos(lon) * 2.6, Math.sin(lon) * 2.6, lat * 4.6, 3, 92);
  return smoothstep(0.52, 0.56, cyl * 0.78 + detail * 0.30 - 0.04);
}

function cloudMask(lon: number, lat: number): number {
  const c = fbm3(Math.cos(lon) * 1.5, Math.sin(lon) * 1.5, lat * 2.6, 4, 131);
  const bands = 0.75 + 0.25 * Math.sin(lat * 5.2);
  return smoothstep(0.52, 0.74, c * bands + 0.08 * fbm2(lon * 3, lat * 6, 2, 132));
}

function starLayer(
  u: number,
  v: number,
  ph: number,
  out: RGB,
  density: number,
  seed: number,
): void {
  const cellU = Math.floor(u * 110);
  const cellV = Math.floor(v * 110);
  for (let oy = -1; oy <= 1; oy++) {
    for (let ox = -1; ox <= 1; ox++) {
      const cu = cellU + ox;
      const cv = cellV + oy;
      const h = hash21(cu, cv, seed);
      if (h > 1 - density) {
        const sx = (cu + 0.15 + 0.7 * hash21(cu, cv, seed + 1)) / 110;
        const sy = (cv + 0.15 + 0.7 * hash21(cu, cv, seed + 2)) / 110;
        const dx = (u - sx) * 110;
        const dy = (v - sy) * 110;
        const d2 = dx * dx + dy * dy;
        const k = 1 + (Math.floor(h * 9973) % 5);
        const twAmp = hash21(cu, cv, seed + 6) > 0.5 ? 0.4 : 0.05;
        const tw = 1 - twAmp + twAmp * Math.sin(ph * k + h * 61);
        const size = 0.02 + 0.5 * Math.pow(hash21(cu, cv, seed + 3), 3);
        const core = Math.exp(-d2 / (2 * size));
        const warm = hash21(cu, cv, seed + 4);
        const col =
          warm > 0.75 ? rgb(1.0, 0.82, 0.6) : warm > 0.4 ? rgb(0.92, 0.95, 1.0) : rgb(0.7, 0.82, 1.0);
        addScaledRGB(out, col, core * tw * (0.3 + hash21(cu, cv, seed + 5) * 0.8), out);
      }
    }
  }
}

function frameOrnament(u: number, v: number, ph: number, out: RGB): boolean {
  const shimmer = 0.82 + 0.18 * Math.sin(ph + u * 20.0);
  const gold: RGB = rgb(0.72 * shimmer, 0.55 * shimmer, 0.24 * shimmer);
  const goldDim: RGB = rgb(0.4, 0.31, 0.15);

  // hairline outer border (edge row/column)
  const edgeU = u < 0.006 || u > 0.994;
  const edgeV = v < 0.0108 || v > 0.9892;
  // main 1-cell line at a 2-cell inset
  const lineU = (u > 0.017 && u < 0.0265) || (u > 0.9735 && u < 0.983);
  const lineV = (v > 0.0268 && v < 0.045) || (v > 0.955 && v < 0.9732);

  if (edgeU || edgeV) {
    mixRGB(out, goldDim, 0.7, out);
    return true;
  }
  if (lineU || lineV) {
    // corner and mid-edge accents glow brighter
    const du = Math.min(Math.abs(u - 0.0217), Math.abs(u - 0.9783), Math.abs(u - 0.5));
    const dv = Math.min(Math.abs(v - 0.0359), Math.abs(v - 0.9641));
    const node = Math.min(Math.hypot(du, dv * 0.55), 0.2);
    const accent = smoothstep(0.05, 0.0, node) * (0.6 + 0.4 * Math.sin(ph * 2));
    mixRGB(out, gold, 0.5 + accent * 0.5, out);
    return true;
  }
  return false;
}

/**
 * THE WORLD IN OUR HANDS: a rotating Earth with drifting clouds, city lights
 * and a pulsing atmosphere, cradled by two steady hands. Ornamental golden
 * frame, twinkling stars and orbiting light motes. All motion is periodic in
 * loopDuration.
 */
export function createWorldScene(): SceneDefinition {
  const loopDuration = 16;

  const surf: RGB = rgb(0, 0, 0);
  const tmp: RGB = rgb(0, 0, 0);

  function globeSurface(lon: number, lat: number, nx: number, ny: number, z: number, ph: number, out: RGB): void {
    const rot = ph + 2.4;
    const l = lon + rot;
    const land = landMask(l, lat);
    const depth = fbm3(Math.cos(l) * 1.8, Math.sin(l) * 1.8, lat * 3.2, 3, 93);
    mixRGB(rgb(0.03, 0.15, 0.40), rgb(0.09, 0.40, 0.66), depth, out);
    const coast = smoothstep(0.44, 0.52, land);
    mixRGB(out, rgb(0.14, 0.55, 0.62), coast * (1 - land) * 0.7, out);
    if (land > 0.01) {
      const veg = fbm3(Math.cos(l) * 3.4, Math.sin(l) * 3.4, lat * 6.5, 3, 94);
      mixRGB(rgb(0.10, 0.42, 0.16), rgb(0.48, 0.55, 0.22), veg * 0.7 + fbm2(l * 5, lat * 9, 2, 95) * 0.4, tmp);
      mixRGB(out, tmp, clamp01(land * 1.2), out);
      const arid = smoothstep(0.25, 0.05, Math.abs(lat - 0.35)) * smoothstep(0.55, 0.75, veg);
      mixRGB(out, rgb(0.66, 0.54, 0.30), arid * 0.5 * land, out);
    }
    // polar ice
    const ice = smoothstep(1.02, 1.22, Math.abs(lat) + fbm2(l * 2.5, lat * 4, 2, 96) * 0.12);
    mixRGB(out, rgb(0.88, 0.93, 0.98), ice, out);
    // clouds (drift one extra revolution per loop relative to the surface)
    const cl = cloudMask(l - ph, lat);
    if (cl > 0.01) {
      const shadow = cloudMask(l - ph + 0.05, lat);
      mixRGB(out, rgb(0.05, 0.08, 0.10), shadow * 0.25, out);
      mixRGB(out, rgb(0.94, 0.96, 1.0), cl * 0.88, out);
    }
    // lighting
    const diff = Math.max(0, nx * Lx + ny * Ly + z * Lz);
    const lit = smoothstep(-0.12, 0.42, diff) * 0.8 + 0.16;
    out.r *= lit;
    out.g *= lit;
    out.b *= lit;
    // ocean specular glint
    const hx = Lx;
    const hy = Ly;
    const hz = Lz + 1;
    const hn = Math.sqrt(hx * hx + hy * hy + hz * hz);
    const spec = Math.pow(Math.max(0, (nx * hx + ny * hy + z * hz) / hn), 48) * (1 - land) * (1 - cl) * 0.9;
    addScaledRGB(out, rgb(1, 1, 1), spec, out);
    // night side: city lights on land
    const night = 1 - smoothstep(-0.05, 0.18, diff);
    if (night > 0.02 && land > 0.4) {
      const cellLon = Math.floor(((l % TAU) + TAU) % TAU * 42);
      const cellLat = Math.floor((lat + 1.6) * 30);
      const h = hash21(cellLon, cellLat, 97);
      if (h > 0.86) {
        const flick = 0.75 + 0.25 * Math.sin(ph * 3 + h * 90);
        addScaledRGB(out, rgb(1.0, 0.72, 0.35), (h - 0.86) * 3.4 * night * flick * land, out);
      }
    }
    // limb darkening + atmospheric rim
    const limb = 0.3 + 0.7 * z;
    out.r *= limb;
    out.g *= limb;
    out.b *= limb;
    const fres = Math.pow(1 - z, 3.4);
    addScaledRGB(out, rgb(0.35, 0.62, 1.0), fres * (0.35 + diff * 0.9), out);
  }

  function shadeHand(x: number, y: number, ph: number, out: RGB): boolean {
    handDist(x, y, hit);
    if (hit.d > INK_W) return false;

    if (hit.d >= 0) {
      // ink outline
      const edge = 1 - smoothstep(0, INK_W, hit.d);
      if (hit.part === PART_FORE) {
        const fade = 1 - smoothstep(0.55, 0.95, hit.s);
        if (fade < 0.03) return true;
        mixRGB(out, INK, edge * 0.9 * fade, out);
      } else {
        mixRGB(out, INK, edge * 0.92, out);
      }
      return true;
    }

    // interior shading: pseudo-3D normal per part
    let e = clamp01(Math.abs(hit.e));
    let nz = Math.sqrt(Math.max(0.02, 1 - e * e));
    let nx = hit.nx * Math.sign(hit.e || 1) * e;
    let ny = hit.ny * Math.sign(hit.e || 1) * e;
    let crease = 0;
    if (hit.part === PART_PALM) {
      e = clamp01(Math.abs(hit.e));
      nz = 0.75 + 0.25 * Math.cos(hit.s * 1.2);
      nx = hit.e * 0.75;
      ny = hit.s * 0.45;
      const knuckleLine = smoothstep(0.55, 0.95, hit.s);
      nx += knuckleLine * 0.3;
      crease = Math.exp(-Math.pow((hit.e + 0.25) / 0.16, 2)) * 0.22;
    } else if (hit.part === PART_FINGER) {
      crease =
        Math.exp(-Math.pow((hit.s - 0.36) / 0.055, 2)) * 0.3 +
        Math.exp(-Math.pow((hit.s - 0.7) / 0.05, 2)) * 0.26;
      const nail = smoothstep(0.86, 0.985, hit.s) * (1 - smoothstep(0.985, 1.0, hit.s));
      if (nail > 0) {
        mixRGB(out, rgb(0.98, 0.88, 0.78), nail * 0.55, out);
      }
    } else if (hit.part === PART_THUMB) {
      crease = Math.exp(-Math.pow((hit.s - 0.62) / 0.06, 2)) * 0.25;
      // ink the thumb contour where it crosses over the palm
      palmLocal(Math.abs(x), y, pl);
      if (pl.d < -0.002 && Math.abs(hit.d) < 0.0045) {
        mixRGB(out, INK, 0.85, out);
        return true;
      }
    } else if (hit.part === PART_FORE) {
      const fade = 1 - smoothstep(0.55, 0.95, hit.s);
      if (fade < 0.03) return true;
      nx *= 0.8;
      crease = (1 - fade) * 0.4;
    }

    const diff = Math.max(0, nx * Lx + ny * Ly + nz * Lz);
    const shade = clamp01(0.22 + 0.85 * Math.pow(diff, 1.15) - crease);
    mixRGB(SKIN_DEEP, SKIN_MID, clamp01(shade * 1.45), tmp);
    mixRGB(tmp, SKIN_LIT, smoothstep(0.62, 1.0, shade), tmp);

    // subsurface warmth at edges, cool contact shadow near the globe
    const rimE = smoothstep(0.55, 0.98, e);
    addScaledRGB(tmp, rgb(0.85, 0.45, 0.3), rimE * 0.22, tmp);

    // distance to the globe for contact shadow + earthlight bounce
    const gx = x - GX;
    const gy = y - GY;
    const gd = Math.sqrt(gx * gx + gy * gy) - GR;
    const contact = smoothstep(0.02, -0.01, gd) * 0.35;
    mixRGB(tmp, rgb(0.16, 0.12, 0.10), clamp01(contact), tmp);
    const bounce = smoothstep(0.075, 0.0, Math.abs(gd)) * 0.4 * (1 - contact);
    addScaledRGB(tmp, rgb(0.25, 0.55, 0.85), bounce * (1 - smoothstep(0.6, 1.0, shade)), tmp);

    // gentle life: slow breathing brightness, identical on both hands
    const breath = 0.985 + 0.015 * Math.sin(ph * 2 + (x > 0 ? 0 : Math.PI));
    mixRGB(out, tmp, breath, out);
    if (hit.part === PART_FORE) {
      const fade = 1 - smoothstep(0.55, 0.95, hit.s);
      mixRGB(out, rgb(0.008, 0.01, 0.022), 1 - fade, out);
    }
    return true;
  }

  function sample(u: number, v: number, t: number, out: SceneSample): void {
    const ph = (t / loopDuration) * TAU;
    const x = (u - 0.5) * ASPECT;
    const y = v - 0.5;

    // deep indigo backdrop with a soft vertical lift
    out.color.r = 0.006 + 0.012 * (1 - v);
    out.color.g = 0.009 + 0.016 * (1 - v);
    out.color.b = 0.022 + 0.035 * (1 - v);
    out.material = Material.Sky;

    // faint nebula wisps
    const wisp = fbm3(x * 1.6, y * 1.9, ph * 0.25 + 4, 3, 141);
    addScaledRGB(out.color, rgb(0.10, 0.07, 0.22), smoothstep(0.45, 0.8, wisp) * 0.16, out.color);
    const wisp2 = fbm3(x * 2.3 + 9, y * 2.1, 1.5, 3, 142);
    addScaledRGB(out.color, rgb(0.05, 0.12, 0.20), smoothstep(0.5, 0.85, wisp2) * 0.12, out.color);

    starLayer(u, v, ph, out.color, 0.026, 900);
    starLayer(u, v, ph, out.color, 0.011, 901);

    // pulsing atmospheric halo behind the globe
    const dxg = x - GX;
    const dyg = y - GY;
    const dg = Math.sqrt(dxg * dxg + dyg * dyg);
    const pulse = globeGlowPulse(ph);
    if (dg > GR * 0.8) {
      const halo = Math.exp(-(dg / GR - 1) * 7.5) * 0.30 * pulse;
      addScaledRGB(out.color, rgb(0.22, 0.5, 0.95), halo, out.color);
      const halo2 = Math.exp(-(dg / GR - 1) * 2.6) * 0.10 * pulse;
      addScaledRGB(out.color, rgb(0.12, 0.28, 0.6), halo2, out.color);
    }

    // orbiting light motes around the planet
    for (let i = 0; i < 9; i++) {
      const a = ph * (1 + (i % 3) * 0) + (i * TAU) / 9 + (i % 2) * 0.4;
      const mx = GX + Math.cos(a) * (0.205 + 0.012 * Math.sin(ph * 2 + i));
      const my = GY + Math.sin(a) * 0.135 - 0.01 * Math.sin(ph + i * 2);
      const mdx = (x - mx) * ASPECT;
      const mdy = y - my;
      const md2 = mdx * mdx + mdy * mdy;
      const k = 1 + (i % 4);
      const tw = 0.55 + 0.45 * Math.sin(ph * k + i * 37);
      addScaledRGB(out.color, rgb(0.75, 0.88, 1.0), Math.exp(-md2 / 0.00028) * tw * 0.9, out.color);
    }

    // ---- the Earth ----
    const rn = dg / GR;
    if (rn < 1) {
      const z = Math.sqrt(1 - rn * rn);
      const nx = dxg / GR;
      const ny = dyg / GR;
      const lon = Math.atan2(z, nx);
      const lat = Math.asin(clamp01(ny));
      globeSurface(lon, lat, nx, ny, z, ph, surf);

      // soft contact shadow cast by the hands onto the globe
      handDist(x, y, hit2);
      if (hit2.d < 0.05 && hit2.d > -0.001) {
        const ao = smoothstep(0.05, 0.008, hit2.d) * 0.4;
        mixRGB(surf, rgb(0.02, 0.05, 0.09), ao, surf);
      }

      out.color.r = surf.r;
      out.color.g = surf.g;
      out.color.b = surf.b;
      out.material = Material.Water;
    }

    // ---- the hands ----
    if (shadeHand(x, y, ph, out.color)) {
      out.material = hit.d >= 0 && hit.part !== PART_FORE ? Material.Generic : Material.Skin;
      if (hit.part === PART_FORE) out.material = Material.Skin;
    }

    // ---- ornamental frame ----
    if (frameOrnament(u, v, ph, out.color)) {
      out.material = Material.Gold;
    }
  }

  return {
    id: "world",
    name: "world",
    title: "THE WORLD IN OUR HANDS",
    description:
      "A rotating Earth wrapped in drifting clouds and city lights, cradled by two steady hands inside a golden ornamental frame.",
    loopDuration,
    baseColor: rgb(0.006, 0.009, 0.022),
    sample,
  };
}
