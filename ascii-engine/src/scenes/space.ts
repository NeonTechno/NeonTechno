import {
  fbm2,
  fbm3,
  hash21,
} from "../core/noise";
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

const tmp1: RGB = rgb(0, 0, 0);
const tmp2: RGB = rgb(0, 0, 0);

/** clamp to [lo, hi] without a utils import in the hot path. */
function cl(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Deep cosmic vista: turbulent nebulae, a banded gas giant with atmospheric
 * rim glow, a tilted ringed world with shadowed rings, an orbiting moon, a
 * periodic comet, layered starfields and drifting dust. All motion is
 * periodic in loopDuration.
 */
export function createSpaceScene(): SceneDefinition {
  const loopDuration = 14;

  const P1 = { x: 0.32, y: 0.56, r: 0.27 };
  const P2 = { x: 0.8, y: 0.3, r: 0.115 };
  const RING_IN = 0.16;
  const RING_OUT = 0.3;
  const RING_TILT = 0.35;
  const MOON_R = 0.032;
  const L = { x: 0.52, y: -0.38, z: 0.76 };
  const LN = Math.sqrt(L.x * L.x + L.y * L.y + L.z * L.z);
  L.x /= LN; L.y /= LN; L.z /= LN;

  function starLayer(u: number, v: number, ph: number, out: RGB, density: number, seed: number): void {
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
          const twAmp = hash21(cu, cv, seed + 6) > 0.55 ? 0.35 : 0.04;
          const tw = 1 - twAmp + twAmp * Math.sin(ph * k + h * 61);
          const size = 0.02 + 0.5 * Math.pow(hash21(cu, cv, seed + 3), 3);
          const core = Math.exp(-d2 / (2 * size));
          const warm = hash21(cu, cv, seed + 4);
          const col =
            warm > 0.75 ? rgb(1.0, 0.82, 0.6) : warm > 0.4 ? rgb(0.92, 0.95, 1.0) : rgb(0.7, 0.82, 1.0);
          addScaledRGB(out, col, core * tw * (0.35 + hash21(cu, cv, seed + 5) * 0.9), out);
          if (size > 0.36) {
            const cross =
              (Math.exp(-Math.abs(dx) * 14) + Math.exp(-Math.abs(dy) * 14)) *
              Math.exp(-d2 / 1.2) *
              0.6;
            addScaledRGB(out, col, cross * tw, out);
          }
        }
      }
    }
  }

  function nebula(
    u: number,
    v: number,
    ph: number,
    cx: number,
    cy: number,
    radius: number,
    seed: number,
    core: RGB,
    edge: RGB,
    out: RGB,
  ): void {
    const dx = (u - cx) * ASPECT;
    const dy = v - cy;
    const mask = Math.exp(-(dx * dx + dy * dy) / (2 * radius * radius));
    if (mask < 0.01) return;
    const wob = 0.05 * Math.sin(ph + seed);
    const wx = u * 3.1 + wob;
    const n = fbm3(Math.cos(wx * TAU), Math.sin(wx * TAU), v * 3.4 + seed, 5, seed);
    const n2 = fbm2(u * 7 + 0.7 * Math.sin(ph * 2), v * 7, 4, seed + 31);
    const density = smoothstep(0.38, 0.82, n * 0.75 + n2 * 0.35) * mask;
    if (density < 0.004) return;
    const inner = smoothstep(0.5, 0.95, n);
    mixRGB(edge, core, inner, tmp1);
    addScaledRGB(out, tmp1, density * 0.85, out);
    const knot = smoothstep(0.78, 0.94, n2) * mask;
    addScaledRGB(out, rgb(1.0, 0.95, 0.9), knot * 0.7, out);
  }

  function gasGiantSurface(lon: number, lat: number, out: RGB): void {
    const turb = fbm3(Math.cos(lon * TAU), Math.sin(lon * TAU), lat * 5.5, 4, 301);
    const band = Math.pow(Math.abs(Math.sin(lat * 11 + turb * 3.4)), 1.3) * Math.sign(Math.sin(lat * 11 + turb * 3.4)) * 0.5 + 0.5;
    mixRGB(rgb(0.24, 0.16, 0.12), rgb(0.8, 0.66, 0.46), band, out);
    mixRGB(out, rgb(0.5, 0.32, 0.26), smoothstep(0.62, 0.9, turb) * 0.35, out);
    const sl = Math.atan2(Math.sin(lon - 0.8), Math.cos(lon - 0.8));
    const st = (sl * 4.5) * (sl * 4.5) + ((lat + 0.3) * 5.5) * ((lat + 0.3) * 5.5);
    const spot = Math.exp(-st * 1.6);
    if (spot > 0.02) {
      const swirl = fbm2(sl * 8, lat * 40, 3, 311);
      mixRGB(out, rgb(0.75, 0.28, 0.18), cl(spot * (0.9 + swirl * 0.4), 0, 1), out);
    }
    const detail = fbm2(lon * 6, lat * 26, 3, 321);
    addScaledRGB(out, rgb(0.1, 0.08, 0.06), (detail - 0.5) * 0.22, out);
  }

  function ringedPlanetSurface(lon: number, lat: number, out: RGB): void {
    const turb = fbm3(Math.cos(lon * TAU), Math.sin(lon * TAU), lat * 4, 3, 401);
    const band = Math.sin(lat * 7 + turb * 2.2) * 0.5 + 0.5;
    mixRGB(rgb(0.45, 0.38, 0.28), rgb(0.88, 0.8, 0.62), band, out);
    const detail = fbm2(lon * 5, lat * 18, 3, 411);
    addScaledRGB(out, rgb(0.08, 0.06, 0.04), (detail - 0.5) * 0.2, out);
  }

  function bodySurface(
    u: number,
    v: number,
    p: { x: number; y: number; r: number },
    rotation: number,
    surface: (lon: number, lat: number, o: RGB) => void,
    rimColor: RGB,
    out: RGB,
  ): { z: number; diff: number } | null {
    const dx = (u - p.x) * ASPECT;
    const dy = v - p.y;
    const d = Math.sqrt(dx * dx + dy * dy);
    const rn = d / p.r;
    if (rn >= 1) return null;
    const z = Math.sqrt(1 - rn * rn);
    const nx = dx / p.r;
    const ny = dy / p.r;
    const lon = Math.atan2(z, nx) + rotation;
    const lat = Math.asin(cl(ny, -1, 1));
    surface(lon, lat, out);
    const diff = Math.max(0, nx * L.x + ny * L.y + z * L.z);
    const lit = smoothstep(-0.15, 0.45, diff) * 0.82 + 0.05;
    const night = (1 - cl(diff * 3, 0, 1)) * 0.045;
    out.r *= lit;
    out.g *= lit;
    out.b *= lit + night;
    out.r += night * 0.35 * out.r;
    out.g += night * 0.5 * out.g;
    const limb = 0.3 + 0.7 * z;
    out.r *= limb;
    out.g *= limb;
    out.b *= limb;
    const fres = Math.pow(1 - z, 3.2);
    addScaledRGB(out, rimColor, fres * cl(diff * 2, 0, 1) * 1.1, out);
    return { z, diff };
  }

  function moonBody(u: number, v: number, mx: number, my: number, out: RGB): boolean {
    const dx = (u - mx) * ASPECT;
    const dy = v - my;
    const d = Math.sqrt(dx * dx + dy * dy);
    const rn = d / MOON_R;
    if (rn >= 1) return false;
    const z = Math.sqrt(1 - rn * rn);
    const nx = dx / MOON_R;
    const ny = dy / MOON_R;
    const diff = Math.max(0, nx * L.x + ny * L.y + z * L.z);
    const lit = smoothstep(-0.12, 0.45, diff) * 0.92 + 0.055;
    const crater = fbm2(nx * 6 + 10, ny * 6, 4, 501);
    const mare = smoothstep(0.55, 0.8, fbm2(nx * 3 + 4, ny * 3, 3, 511));
    const base = 0.32 + crater * 0.3 - mare * 0.12;
    out.r = base * lit * (0.45 + 0.55 * z);
    out.g = (base + 0.01) * lit * (0.45 + 0.55 * z);
    out.b = (base + 0.04) * lit * (0.45 + 0.55 * z);
    return true;
  }

  function comet(u: number, v: number, t: number, out: RGB): void {
    const s = (t / loopDuration - 0.55) / 0.3;
    if (s < 0 || s > 1) return;
    const fade = Math.sin(s * Math.PI);
    const hx = 0.08 + s * 0.75;
    const hy = 0.72 - s * s * 0.55 + 0.1 * Math.sin(s * 3);
    const px = (u - hx) * ASPECT;
    const py = v - hy;
    const headD = px * px + py * py;
    addScaledRGB(out, rgb(1, 1, 1), Math.exp(-headD / 0.00002) * fade * 1.4, out);
    addScaledRGB(out, rgb(0.6, 0.8, 1), Math.exp(-headD / 0.0006) * fade * 0.4, out);
    // velocity direction (screen units), tail points opposite
    let vx = 0.75;
    let vy = -1.1 * s + 0.3 * Math.cos(s * 3);
    const vl = Math.sqrt(vx * vx + vy * vy);
    vx /= vl; vy /= vl;
    const proj = px * vx + py * vy;
    if (proj > 0.001) {
      const cxp = px - vx * proj;
      const cyp = py - vy * proj;
      const spread = 0.008 + proj * 0.09;
      const across2 = cxp * cxp + cyp * cyp;
      const tail = Math.exp(-proj * 7) * Math.exp(-across2 / (2 * spread * spread)) * fade;
      const dust = fbm2(u * 60, v * 60, 2, 601);
      addScaledRGB(out, rgb(0.55, 0.7, 0.95), tail * (0.35 + dust * 0.55), out);
    }
  }

  function sample(u: number, v: number, t: number, out: SceneSample): void {
    const ph = (t / loopDuration) * TAU;
    out.color.r = 0.004;
    out.color.g = 0.005;
    out.color.b = 0.012;
    out.material = Material.Sky;

    // galactic band with dust lanes and micro-stars
    const gw = u * 0.72 + v * 0.7;
    const gden = Math.exp(-((gw - 0.95) * (gw - 0.95)) * 14);
    const gdust = 0.45 + 0.55 * fbm2(u * 6 + 0.5 * Math.sin(ph), v * 6, 4, 701);
    addScaledRGB(out.color, rgb(0.1, 0.11, 0.16), gden * gdust * 0.2, out.color);
    if (gden > 0.25) {
      const cu = Math.floor(u * 400);
      const cv = Math.floor(v * 400);
      const h = hash21(cu, cv, 733);
      if (h > 1 - 0.16 * gden) {
        addScaledRGB(out.color, rgb(0.8, 0.85, 1), (h - 0.84) * 2.2, out.color);
      }
    }

    nebula(u, v, ph, 0.14, 0.12, 0.21, 11, rgb(0.55, 0.15, 0.5), rgb(0.12, 0.1, 0.4), out.color);
    nebula(u, v, ph, 0.62, 0.18, 0.16, 47, rgb(0.1, 0.45, 0.55), rgb(0.2, 0.1, 0.35), out.color);
    nebula(u, v, ph, 0.52, 0.82, 0.13, 83, rgb(0.45, 0.3, 0.15), rgb(0.3, 0.08, 0.2), out.color);

    starLayer(u, v, ph, out.color, 0.08, 900);
    starLayer(u, v, ph, out.color, 0.045, 901);
    starLayer(u, v, ph, out.color, 0.02, 902);

    // ---- ringed planet + rings ----
    const rot2 = ph * 0.22;
    const dx2 = (u - P2.x) * ASPECT;
    const dy2 = v - P2.y;
    const d2 = Math.sqrt(dx2 * dx2 + dy2 * dy2);
    const inside2 = d2 < P2.r;
    const sa = dy2 / RING_TILT;
    const rad = Math.sqrt(dx2 * dx2 + sa * sa);
    if (rad > RING_IN && rad < RING_OUT && (!inside2 || sa > 0)) {
      const rn = (rad - RING_IN) / (RING_OUT - RING_IN);
      const bandN =
        0.5 +
        0.42 * fbm2(rn * 22, 0.3, 3, 611) -
        0.9 * smoothstep(0.42, 0.48, rn) * (1 - smoothstep(0.48, 0.54, rn)) -
        0.55 * smoothstep(0.76, 0.8, rn) * (1 - smoothstep(0.8, 0.84, rn));
      // ring point in world space (ring plane y = 0): x = dx2, z = sa
      const oc = -(dx2 * L.x + sa * L.z);
      const cx = dx2 + L.x * oc;
      const cy = L.y * oc;
      const cz = sa + L.z * oc;
      const shadowDist = Math.sqrt(cx * cx + cy * cy + cz * cz);
      const shadow = smoothstep(P2.r * 0.92, P2.r * 1.12, shadowDist);
      const shade = 0.25 + 0.75 * shadow;
      mixRGB(out.color, rgb(0.72 * shade, 0.66 * shade, 0.52 * shade), cl(bandN, 0, 1), out.color);
      out.material = Material.Emissive;
    }
    const hit2 = bodySurface(u, v, P2, rot2, ringedPlanetSurface, rgb(0.9, 0.75, 0.45), out.color);
    if (hit2) out.material = Material.Emissive;

    // ---- gas giant ----
    const dx1 = (u - P1.x) * ASPECT;
    const dy1 = v - P1.y;
    const d1 = Math.sqrt(dx1 * dx1 + dy1 * dy1);
    const inside1 = d1 < P1.r;
    if (!inside1) {
      const glow = Math.exp(-(d1 / P1.r - 1) * 16) * 0.24;
      addScaledRGB(out.color, rgb(0.25, 0.5, 0.75), glow, out.color);
    }
    const hit1 = bodySurface(u, v, P1, ph * 0.16 + 2.2, gasGiantSurface, rgb(0.3, 0.6, 0.95), out.color);
    if (hit1) out.material = Material.Emissive;

    // ---- orbiting moon ----
    const ma = -ph + 1.2;
    const mx = P1.x + Math.cos(ma) * 0.46;
    const my = P1.y + Math.sin(ma) * 0.2;
    const inFront = Math.sin(ma) > 0;
    if (moonBody(u, v, mx, my, tmp2)) {
      if (inFront || !inside1) {
        out.color.r = tmp2.r;
        out.color.g = tmp2.g;
        out.color.b = tmp2.b;
        out.material = Material.Rock;
      }
    }

    // drifting dust motes
    const du = Math.floor(u * 160);
    const dv = Math.floor(v * 160);
    const dh = hash21(du, dv, 811);
    if (dh > 0.985) {
      const k = 1 + (Math.floor(dh * 991) % 3);
      const tw = 0.5 + 0.5 * Math.sin(ph * k + dh * 40);
      addScaledRGB(out.color, rgb(0.5, 0.6, 0.75), (dh - 0.985) * 7 * tw, out.color);
    }

    comet(u, v, t, out.color);
    const sum = out.color.r + out.color.g + out.color.b;
    if (sum > 1.5) out.material = Material.Emissive;
  }

  return {
    id: "space",
    name: "space",
    title: "BEYOND THE VOID",
    description:
      "A drifting cosmic field: turbulent nebulae, ringed worlds, an orbiting moon and a periodic comet.",
    loopDuration,
    baseColor: rgb(0.004, 0.005, 0.012),
    sample,
  };
}
