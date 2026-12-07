import {
  fbm2,
  fbm3,
  hash21,
  mulberry32,
  ridge2,
  valueNoise2,
} from "../core/noise";
import {
  addScaledRGB,
  clamp01,
  mixRGB,
  rgb,
  smoothstep,
} from "../core/color";
import { Material, type RGB, type SceneDefinition, type SceneSample } from "../core/types";

/** Fixed virtual aspect (matches the 4:3 export grid); keeps circles circular. */
const ASPECT = 4 / 3;
const TAU = Math.PI * 2;

const MOON_X = 0.775;
const MOON_V = 0.135;
const MOON_R = 0.05;

const FALLS_L = 0.545;
const FALLS_R = 0.665;
const LIP_V = 0.415;
const POOL_V = 0.715;
const FG_V = 0.875;

const FOG: RGB = rgb(0.09, 0.17, 0.19);

interface Ridge {
  base: number;
  amp: number;
  freq: number;
  seed: number;
  color: RGB;
  fog: number;
  trees: boolean;
}

const RIDGES: Ridge[] = [
  { base: 0.40, amp: 0.155, freq: 5.0, seed: 11, color: rgb(0.20, 0.25, 0.33), fog: 0.62, trees: false },
  { base: 0.47, amp: 0.135, freq: 6.5, seed: 23, color: rgb(0.13, 0.17, 0.22), fog: 0.44, trees: false },
  { base: 0.55, amp: 0.115, freq: 8.0, seed: 37, color: rgb(0.075, 0.105, 0.13), fog: 0.26, trees: true },
  { base: 0.64, amp: 0.085, freq: 10.0, seed: 53, color: rgb(0.035, 0.055, 0.065), fog: 0.10, trees: true },
];

interface Tree {
  x: number;
  baseV: number;
  h: number;
  w: number;
  seed: number;
}

function makeTrees(): { mid: Tree[]; near: Tree[] } {
  const rand = mulberry32(20241207);
  const mid: Tree[] = [];
  for (let i = 0; i < 26; i++) {
    const x = 0.41 + (i / 26) * 0.56 + (rand() - 0.5) * 0.02;
    mid.push({
      x,
      baseV: 0.415 + (rand() - 0.5) * 0.012,
      h: 0.05 + rand() * 0.045,
      w: 0.016 + rand() * 0.012,
      seed: rand() * 100,
    });
  }
  const near: Tree[] = [
    { x: 0.055, baseV: 0.8, h: 0.66, w: 0.115, seed: 71 },
    { x: 0.16, baseV: 0.88, h: 0.52, w: 0.09, seed: 89 },
    { x: 0.955, baseV: 0.82, h: 0.74, w: 0.13, seed: 97 },
  ];
  return { mid, near };
}

/** Conifer silhouette coverage with jagged organic edges. */
function pineCoverage(
  u: number,
  v: number,
  tr: Tree,
  sway: number,
  scratch: { a: number },
): number {
  const x = tr.x + sway * (tr.baseV - v) * 0.25;
  const dx = Math.abs(u - x);
  const trunkTop = tr.baseV - tr.h * 0.3;
  if (v > tr.baseV || v < tr.baseV - tr.h) return 0;

  if (v >= trunkTop) {
    return dx < tr.w * 0.09 ? 1 : 0;
  }
  const t = (tr.baseV - v) / tr.h;
  const layers = 7;
  const li = Math.min(layers - 1, Math.floor(t * layers));
  const layerT = t * layers - li;
  const widthAtBase = tr.w * (0.3 + 0.7 * ((layers - li) / layers));
  const halfW = widthAtBase * (1 - layerT * 0.9) + 0.003;
  if (dx > halfW) return 0;
  const jag = hash21(Math.floor(u * 900), Math.floor(v * 500), tr.seed) - 0.5;
  scratch.a = dx / Math.max(halfW, 1e-5) + jag * 0.35;
  return scratch.a < 1 ? 1 - scratch.a * 0.25 : 0;
}

/**
 * Cinematic twilight valley: layered lunar mountains, pine ridges, a lit
 * waterfall feeding a reflective pool, drifting mist, aurora, fireflies and
 * a warm moon. Every time term is periodic in loopDuration, so exports loop
 * seamlessly: oscillations use sin(ph * integer), and scrolling textures run
 * on a noise cylinder.
 */
export function createNatureScene(): SceneDefinition {
  const trees = makeTrees();
  const loopDuration = 12;

  const flies: { x: number; y: number; r: number; fx: number; fy: number; px: number; py: number; s: number }[] = [];
  const rand = mulberry32(777001);
  for (let i = 0; i < 42; i++) {
    flies.push({
      x: 0.08 + rand() * 0.84,
      y: 0.45 + rand() * 0.4,
      r: 0.008 + rand() * 0.02,
      fx: 1 + Math.floor(rand() * 4),
      fy: 1 + Math.floor(rand() * 4),
      px: rand() * TAU,
      py: rand() * TAU,
      s: 0.55 + rand() * 0.45,
    });
  }

  const skyA = rgb(0.012, 0.02, 0.055);
  const skyB = rgb(0.035, 0.07, 0.15);
  const skyC = rgb(0.07, 0.14, 0.19);
  const skyD = rgb(0.1, 0.2, 0.185);
  const waterDeep = rgb(0.008, 0.045, 0.055);
  const fallsTint = rgb(0.62, 0.88, 0.95);
  const auroraA = rgb(0.1, 0.85, 0.45);
  const auroraB = rgb(0.45, 0.2, 0.85);
  const moonWarm = rgb(0.14, 0.1, 0.08);

  const tmp1: RGB = rgb(0, 0, 0);
  const tmp2: RGB = rgb(0, 0, 0);
  const tmp3: RGB = rgb(0, 0, 0);
  const reflectSample: SceneSample = { color: rgb(0, 0, 0), material: 0 };
  const scratch = { a: 0 };

  function skyGradient(v: number, u: number, out: RGB): void {
    if (v < 0.18) mixRGB(skyA, skyB, v / 0.18, out);
    else if (v < 0.36) mixRGB(skyB, skyC, (v - 0.18) / 0.18, out);
    else mixRGB(skyC, skyD, clamp01((v - 0.36) / 0.3), out);
    const warm = Math.exp(-((u - MOON_X) * (u - MOON_X)) * 6) * smoothstep(0.24, 0.5, v);
    addScaledRGB(out, moonWarm, warm * 0.6, out);
  }

  function stars(u: number, v: number, ph: number, out: RGB): void {
    const cellU = Math.floor(u * 150);
    const cellV = Math.floor(v * 110);
    const h = hash21(cellU, cellV, 991);
    if (h > 0.955) {
      const jx = u - (cellU + 0.3 + 0.4 * hash21(cellU, cellV, 5)) / 150;
      const jy = v - (cellV + 0.3 + 0.4 * hash21(cellU, cellV, 6)) / 110;
      const sd = jx * jx + jy * jy * 2.2;
      const k = 1 + (Math.floor(h * 997) % 3);
      const tw = 0.55 + 0.45 * Math.sin(ph * k + h * 40);
      const bright = ((h - 0.955) / 0.045) * tw * Math.exp(-sd * 9000);
      addScaledRGB(out, rgb(0.85, 0.92, 1.0), bright * 1.4, out);
    }
  }

  /** Drawn after clouds so the moon reads as a light source behind thin cloud. */
  function moonBody(u: number, v: number, out: RGB): void {
    const dx = (u - MOON_X) * ASPECT;
    const dy = v - MOON_V;
    const d = Math.sqrt(dx * dx + dy * dy);
    addScaledRGB(out, rgb(0.55, 0.72, 0.78), Math.exp(-d * 14) * 0.2, out);
    if (d < MOON_R) {
      const limb = 1 - (d / MOON_R) * (d / MOON_R);
      const mare = fbm2(u * 90, v * 90, 3, 5) * 0.22;
      mixRGB(out, rgb(0.98, 0.95, 0.86), clamp01(0.55 + limb * 0.5 - mare), out);
    }
  }

  function aurora(u: number, v: number, ph: number, out: RGB): void {
    for (let k = 0; k < 2; k++) {
      const y0 =
        0.09 + k * 0.075 +
        0.03 * Math.sin(u * 4.2 + ph + k * 2.4) +
        0.015 * Math.sin(u * 9.5 - ph * 2 + k);
      const dv = v - y0;
      let band = Math.exp(-(dv * dv) / 0.0032);
      const curtain = fbm2(u * (22 + k * 9), v * 3 + k * 4, 3, 31 + k * 7);
      const pulse = 0.6 + 0.4 * Math.sin(ph * (1 + k) + u * 2);
      band *= smoothstep(0.26, 0.68, curtain * (0.55 + 0.45 * pulse));
      if (band > 0.01) {
        const hue = clamp01(u + 0.2 * Math.sin(ph + k));
        mixRGB(auroraA, auroraB, hue, tmp1);
        addScaledRGB(out, tmp1, band * 0.55, out);
      }
    }
  }

  function clouds(u: number, v: number, ph: number, out: RGB): void {
    for (let k = 0; k < 2; k++) {
      const drift = (0.04 + 0.04 * k) * Math.sin(ph * (k + 1) + k);
      const cu = u * 1.6 + k * 0.37 + drift;
      const n = fbm3(Math.cos(cu * TAU), Math.sin(cu * TAU), v * (5 + 3 * k) + k * 9, 4, 51 + k * 13);
      const c = smoothstep(0.62 + 0.05 * k, 0.88, n);
      if (c > 0.003) {
        const lit = clamp01((n - 0.62) * 3.4 + 0.28);
        mixRGB(rgb(0.04, 0.055, 0.09), rgb(0.3, 0.37, 0.46), lit, tmp2);
        mixRGB(out, tmp2, c * (0.3 - 0.09 * k), out);
      }
    }
  }

  function ridgeLine(r: Ridge, u: number, sway: number): number {
    const ru = u + sway * (0.4 - r.fog);
    const h = Math.pow(ridge2(ru * r.freq, r.seed * 3.1, 4, r.seed), 1.15);
    let y = r.base - h * r.amp;
    if (r.trees) {
      const cell = Math.floor(u * 260);
      const th = hash21(cell, 7, r.seed);
      if (th > 0.42) {
        const local = u * 260 - cell;
        const bump = (1 - Math.abs(local - 0.5) * 2) * (0.006 + th * 0.012);
        y -= bump;
      }
    }
    return y;
  }

  function ridgeSurface(r: Ridge, u: number, v: number, top: number, out: RGB): void {
    const depth = clamp01((v - top) * 3);
    mixRGB(r.color, rgb(r.color.r * 0.5, r.color.g * 0.5, r.color.b * 0.55), depth * 0.7, out);
    const tex = fbm2(u * 60 + r.seed, v * 60, 3, r.seed + 3);
    addScaledRGB(out, rgb(0.5, 0.6, 0.7), (tex - 0.5) * 0.09, out);
    const e = 0.0015;
    const slope = ridgeLine(r, u + e, 0) - ridgeLine(r, u - e, 0);
    const lit = clamp01(slope * -260) * smoothstep(0, 0.02, v - top);
    addScaledRGB(out, rgb(0.75, 0.82, 0.9), lit * 0.22, out);
  }

  function cliffFace(u: number, v: number, out: RGB): void {
    const strata = fbm2(u * 9, v * 26, 4, 61);
    const ledge = smoothstep(0.42, 0.5, Math.abs(Math.sin(v * 34 + strata * 2.4)));
    mixRGB(rgb(0.055, 0.05, 0.052), rgb(0.11, 0.105, 0.1), ledge * 0.8 + strata * 0.3, out);
    const moss = smoothstep(0.6, 0.78, fbm2(u * 18, v * 14, 3, 77));
    mixRGB(out, rgb(0.035, 0.07, 0.045), moss * 0.6, out);
    const lit = clamp01(0.3 - (u - 0.52) * 1.2);
    addScaledRGB(out, rgb(0.5, 0.55, 0.6), lit * 0.12, out);
  }

  function waterfall(u: number, v: number, turns: number, out: RGB): number {
    if (u < FALLS_L - 0.02 || u > FALLS_R + 0.02 || v < LIP_V - 0.01 || v > POOL_V) return 0;
    const w = FALLS_R - FALLS_L;
    const fr = (u - FALLS_L) / w;
    const taper = 1 - ((v - LIP_V) / (POOL_V - LIP_V)) * 0.18;
    const edge = smoothstep(0, 0.1, fr / taper) * (1 - smoothstep(1 - 0.1 / taper, 1, fr / taper));
    if (edge <= 0) return 0;
    // Scroll the flow texture on a noise cylinder; integer turns loop cleanly.
    const s = v * 2.6 - turns * 3;
    const flow = fbm3(Math.cos(s * TAU), Math.sin(s * TAU), fr * 3.5, 4, 91);
    const streak = 0.35 + 0.65 * Math.pow(flow, 2.0);
    const lipGlow = Math.exp(-((v - LIP_V) * (v - LIP_V)) * 4000) * 0.3;
    const alpha = edge * (0.42 + 0.5 * streak) + lipGlow;
    mixRGB(out, fallsTint, clamp01(alpha), out);
    addScaledRGB(out, rgb(1.1, 1.2, 1.2), alpha * streak * 0.5, out);
    return alpha;
  }

  function poolSurface(
    u: number,
    v: number,
    ph: number,
    out: RGB,
  ): void {
    const depthT = smoothstep(POOL_V, POOL_V + 0.05, v);
    const ripple =
      0.0035 * Math.sin(u * 95 + ph * 3) +
      0.006 * (fbm2(u * 9, v * 11 + 0.5 * Math.sin(ph * 2), 3, 141) - 0.5);
    const stretch = 0.62 + 0.25 * depthT;
    const vr = clamp01(POOL_V - (v - POOL_V) * stretch + ripple * 2.2);
    // distorted reflection of the world above the waterline
    sampleInner(u, vr, ph, reflectSample, 1);
    out.r = reflectSample.color.r * 0.55;
    out.g = reflectSample.color.g * 0.55;
    out.b = reflectSample.color.b * 0.55;
    mixRGB(out, waterDeep, 0.42 + 0.3 * depthT, out);
    const gx = (u - MOON_X) * 26;
    const shimmer = 0.35 + 0.65 * fbm2(u * 34, v * 9 - 2 * Math.sin(ph), 3, 151);
    const glint = Math.exp(-gx * gx) * shimmer * smoothstep(POOL_V, POOL_V + 0.03, v) * 0.45;
    addScaledRGB(out, rgb(1.0, 0.93, 0.75), glint, out);
    const dx = (u - (FALLS_L + FALLS_R) / 2) * ASPECT;
    const dy = v - POOL_V;
    const dist = Math.sqrt(dx * dx + dy * dy);
    const ring = Math.sin(dist * 150 - ph * 5) * Math.exp(-dist * 9) * 0.14;
    addScaledRGB(out, rgb(0.5, 0.9, 0.9), Math.max(ring, 0), out);
    const foamN = fbm2(u * 70, v * 34 - Math.sin(ph) * 0.8, 3, 161);
    const foam = smoothstep(0.55, 0.8, foamN) * Math.exp(-dist * 22) * 0.5;
    addScaledRGB(out, rgb(0.9, 1.0, 1.0), foam, out);
  }

  function foregroundBank(u: number, v: number, ph: number, out: RGB): void {
    const sway = 0.004 * Math.sin(ph * 2 + u * 30);
    const tex = fbm2(u * 90 + sway * 200, v * 60, 3, 171);
    mixRGB(rgb(0.012, 0.022, 0.018), rgb(0.03, 0.055, 0.035), tex, out);
    const cell = Math.floor(u * 220);
    const h = hash21(cell, 3, 181);
    if (h > 0.6) {
      const local = u * 220 - cell;
      const top = FG_V - (0.03 + h * 0.075);
      if (v > top) {
        const bladeX = Math.abs(local - 0.5 - sway * 130);
        if (bladeX < 0.06 + (v - top) * 0.3) {
          mixRGB(out, rgb(0.008, 0.016, 0.012), 0.85, out);
        }
      }
    }
  }

  function sampleInner(
    u: number,
    v: number,
    ph: number,
    out: SceneSample,
    reflectDepth: number,
  ): void {
    const turns = ph / TAU;
    const sway = 0.004 * Math.sin(ph);
    skyGradient(v, u, out.color);
    out.material = Material.Sky;
    stars(u, v, ph, out.color);
    aurora(u, v, ph, out.color);
    clouds(u, v, ph, out.color);
    moonBody(u, v, out.color);

    for (let i = 0; i < RIDGES.length; i++) {
      const r = RIDGES[i];
      const top = ridgeLine(r, u, sway);
      if (v >= top) {
        ridgeSurface(r, u, v, top, tmp3);
        mixRGB(tmp3, FOG, r.fog, out.color);
        out.material = Material.Rock;
        break;
      }
    }

    const cliffTop = 0.415 - 0.02 * Math.sin(u * 7 + 1.3);
    if (v > cliffTop && v <= POOL_V && u > 0.4) {
      if (u < FALLS_L || u > FALLS_R) {
        cliffFace(u, v, tmp3);
        mixRGB(out.color, tmp3, 0.9, out.color);
        out.material = Material.Rock;
      }
      const wf = waterfall(u, v, turns, out.color);
      if (wf > 0.1) out.material = Material.Water;
      for (const tr of trees.mid) {
        if (Math.abs(u - tr.x) < tr.w + 0.01 && v > cliffTop - 0.09 && v < cliffTop + 0.03) {
          const cov = pineCoverage(u, v, tr, sway, scratch);
          if (cov > 0.4) {
            mixRGB(out.color, rgb(0.012, 0.03, 0.022), 0.92, out.color);
            out.material = Material.Foliage;
          }
        }
      }
    }

    if (v > POOL_V && v <= FG_V) {
      if (reflectDepth === 0) {
        poolSurface(u, v, ph, out.color);
      } else {
        mixRGB(out.color, waterDeep, 0.5, out.color);
      }
      out.material = Material.Water;
    }

    if (v > FG_V) {
      foregroundBank(u, v, ph, out.color);
      out.material = Material.Foliage;
    }

    for (const tr of trees.near) {
      const cov = pineCoverage(u, v, tr, sway * 0.5, scratch);
      if (cov > 0.05) {
        mixRGB(out.color, rgb(0.008, 0.016, 0.013), 0.94 * cov, out.color);
        out.material = Material.Foliage;
      }
    }

    if (v > 0.6 && v < 0.92) {
      const mist = fbm2(u * 7 + 0.15 * Math.sin(ph), v * 22, 3, 191);
      const band = Math.exp(-((v - 0.74) * (v - 0.74)) * 220) * smoothstep(0.35, 0.7, mist);
      addScaledRGB(out.color, rgb(0.5, 0.72, 0.72), band * 0.16, out.color);
    }
  }

  const sample: SceneDefinition["sample"] = (u, v, t, out) => {
    const ph = (t / loopDuration) * TAU;
    sampleInner(u, v, ph, out, 0);

    for (const f of flies) {
      const fx = f.x + Math.sin(ph * f.fx + f.px) * f.r * 2.4;
      const fy = f.y + Math.sin(ph * f.fy + f.py) * f.r;
      const dx = (u - fx) * ASPECT;
      const dy = v - fy;
      const d2 = dx * dx + dy * dy;
      const pulse = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(ph * 5 + f.px * 3));
      const glow = Math.exp(-d2 / (0.00004 * pulse)) * f.s * pulse;
      if (glow > 0.004) {
        addScaledRGB(out.color, rgb(0.75, 1.0, 0.4), glow * 0.8, out.color);
        out.material = Material.Emissive;
      }
    }

    const met = (t / loopDuration - 0.5) / 0.14;
    if (met > 0 && met < 1) {
      const mx = 0.14 + met * 0.34;
      const my = 0.06 + met * 0.1;
      const dx = u - mx;
      const dy = v - my;
      const along = dx * 0.94 + dy * 0.34;
      if (along < 0) {
        const tail = Math.exp(along * 30) * (1 - met);
        addScaledRGB(out.color, rgb(0.9, 0.95, 1.0), tail * 0.8, out.color);
      }
      const hd = dx * dx + dy * dy;
      addScaledRGB(out.color, rgb(1, 1, 1), Math.exp(-hd * 60000) * (1 - met), out.color);
    }
  };

  return {
    id: "nature",
    name: "nature",
    title: "THE LIVING WILD",
    description:
      "A procedural twilight valley: lunar mountains, pine ridges, waterfall and reflective pool.",
    loopDuration,
    baseColor: rgb(0.008, 0.014, 0.02),
    sample,
  };
}
