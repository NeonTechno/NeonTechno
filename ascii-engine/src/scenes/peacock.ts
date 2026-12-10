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

/** Fan centre in aspect space (u = 0.5, v = 0.80). */
const FX = 0;
const FY = 0.30;

const N_FEATHERS = 19;
const FAN_R = 0.62;
const EYE_T = 0.76;

const EMERALD_DEEP: RGB = rgb(0.02, 0.28, 0.14);
const EMERALD: RGB = rgb(0.06, 0.58, 0.25);
const TURQUOISE: RGB = rgb(0.10, 0.70, 0.55);
const DEEPBLUE: RGB = rgb(0.08, 0.20, 0.55);
const GOLD: RGB = rgb(0.82, 0.62, 0.20);
const CYAN: RGB = rgb(0.55, 0.95, 0.92);

interface FeatherDef {
  theta: number;
  len: number;
}

const feathers1: FeatherDef[] = [];
const feathers2: FeatherDef[] = [];

function halfWidth(t: number): number {
  return 0.005 + 0.038 * Math.pow(Math.max(t, 0), 0.55) * Math.pow(Math.max(1 - t, 0), 0.6);
}

function tailColor(t: number, out: RGB): void {
  if (t < 0.4) {
    mixRGB(EMERALD_DEEP, EMERALD, t / 0.4, out);
  } else if (t < 0.68) {
    mixRGB(EMERALD, TURQUOISE, (t - 0.4) / 0.28, out);
  } else if (t < 0.92) {
    mixRGB(TURQUOISE, DEEPBLUE, (t - 0.68) / 0.24, out);
  } else {
    mixRGB(DEEPBLUE, rgb(0.45, 0.5, 0.55), (t - 0.92) / 0.08 * 0.6, out);
  }
}

function ocellus(
  p: number,
  ds: number,
  rx: number,
  ry: number,
  bright: number,
  ph: number,
  i: number,
  out: RGB,
): boolean {
  const q = Math.sqrt((p / rx) * (p / rx) + (ds / ry) * (ds / ry));
  if (q > 1.12) return false;
  const shimmer = 1 + 0.16 * Math.sin(ph * (1 + (i % 3)) + i * 2.3);
  const b = bright * shimmer;
  if (q < 0.34) {
    mixRGB(out, rgb(0.04 * b, 0.03 * b, 0.07 * b), 0.92, out);
  } else if (q < 0.58) {
    mixRGB(out, rgb(0.08 * b, 0.16 * b, 0.58 * b), 0.9, out);
  } else if (q < 0.82) {
    mixRGB(out, rgb(0.80 * b, 0.58 * b, 0.16 * b), 0.88, out);
  } else {
    mixRGB(out, rgb(0.05 * b, 0.42 * b, 0.26 * b), 0.85, out);
  }
  const gx = p + rx * 0.38;
  const gy = ds + ry * 0.42;
  const glint = Math.exp(-(gx * gx + gy * gy) / (2 * 0.0035 * 0.0035));
  addScaledRGB(out, CYAN, glint * 0.55 * bright, out);
  return true;
}

interface FeatherHit {
  inFeather: boolean;
  t: number;
  p: number;
  s: number;
  len: number;
  idx: number;
}

const fh: FeatherHit = { inFeather: false, t: 0, p: 0, s: 0, len: 0, idx: 0 };
const fh2: FeatherHit = { inFeather: false, t: 0, p: 0, s: 0, len: 0, idx: 0 };

function featherAt(
  px: number,
  py: number,
  ph: number,
  defs: FeatherDef[],
  wobbleAmp: number,
  out: FeatherHit,
): void {
  out.inFeather = false;
  const r = Math.sqrt(px * px + py * py);
  if (r < 0.02 || r > FAN_R * 1.06) return;
  const phi = Math.atan2(-py, px);
  if (phi < -0.06 || phi > Math.PI + 0.06) return;
  const step = Math.PI / N_FEATHERS;
  const guess = Math.floor(phi / step);
  let best = 1e9;
  for (let k = -2; k <= 2; k++) {
    const i = guess + k;
    if (i < 0 || i >= defs.length) continue;
    const def = defs[i];
    const wob = wobbleAmp * Math.sin(ph + i * 1.7);
    const dphi = phi - (def.theta + wob);
    const s = r * Math.cos(dphi);
    if (s < 0.005 || s > def.len) continue;
    const p = r * Math.sin(dphi);
    const t = s / def.len;
    const hw = halfWidth(t);
    const rel = Math.abs(p) / hw;
    if (rel < 1 && rel < best) {
      best = rel;
      out.inFeather = true;
      out.t = t;
      out.p = p;
      out.s = s;
      out.len = def.len;
      out.idx = i;
    }
  }
}

function tailLayer(
  px: number,
  py: number,
  ph: number,
  defs: FeatherDef[],
  wobble: number,
  dim: number,
  withEyes: boolean,
  out: SceneSample,
): boolean {
  featherAt(px, py, ph, defs, wobble, fh);
  if (!fh.inFeather) return false;
  const t = fh.t;
  const o = out.color;
  out.material = Material.Feather;

  if (withEyes) {
    const ds = fh.s - fh.len * EYE_T;
    if (ocellus(fh.p, ds, 0.021, 0.034, 1.05, ph, fh.idx, o)) {
      out.material = Material.Emissive;
      return true;
    }
  } else {
    const ds = fh.s - fh.len * EYE_T;
    if (ocellus(fh.p, ds, 0.0095, 0.016, 0.3, ph, fh.idx, o)) {
      out.material = Material.Emissive;
      return true;
    }
  }

  // barb chevrons + fine texture
  const barb = Math.sin(fh.s * 230 + Math.abs(fh.p) * 90);
  const tex = fbm2(fh.p * 90 + fh.idx * 13, fh.s * 40, 2, 701);
  const shade = 0.72 + 0.20 * barb + 0.16 * (tex - 0.5);

  // travelling gold shimmer along each barb field
  const shim = Math.sin(ph * 2 - fh.s * 24 + fh.idx * 1.1);
  const shimGlow = Math.pow(Math.max(0, shim), 3) * 0.30;

  tailColor(t, o);
  o.r *= shade * dim;
  o.g *= shade * dim;
  o.b *= shade * dim;
  addScaledRGB(o, GOLD, shimGlow * dim * 1.5, o);

  // rachis (stem)
  const stemW = 0.0042 * (1 - t * 0.35);
  if (Math.abs(fh.p) < stemW) {
    mixRGB(o, rgb(0.52 * dim, 0.52 * dim, 0.30 * dim), 0.8, o);
  }

  // darken towards the very tip so the eyes pop
  const tipFade = smoothstep(0.9, 1.0, t) * 0.45;
  o.r *= 1 - tipFade;
  o.g *= 1 - tipFade;
  o.b *= 1 - tipFade;

  return true;
}

function bodyShade(
  px: number,
  py: number,
  ph: number,
  sway: number,
  out: SceneSample,
): boolean {
  const o = out.color;
  const bx = px;
  const by = py - 0.02;
  const bq = (bx / 0.056) * (bx / 0.056) + (by / 0.078) * (by / 0.078);
  if (bq < 1) {
    const z = Math.sqrt(1 - bq);
    const nx = bx / 0.056;
    const ny = by / 0.078;
    const diff = Math.max(0, nx * -0.42 + ny * -0.5 + z * 0.76);
    const sheen = fbm2(nx * 14 + 3, ny * 14, 3, 711);
    mixRGB(rgb(0.09, 0.24, 0.52), rgb(0.16, 0.62, 0.64), sheen * 0.7, o);
    const scale = 0.85 + 0.15 * Math.sin(ny * 90 + nx * 20);
    o.r *= scale * (0.55 + 0.65 * diff);
    o.g *= scale * (0.55 + 0.65 * diff);
    o.b *= scale * (0.55 + 0.65 * diff);
    const goldFleck = hash21(Math.floor(px * 420), Math.floor(py * 420), 712);
    if (goldFleck > 0.93) addScaledRGB(o, rgb(0.9, 0.7, 0.3), (goldFleck - 0.93) * 3, o);
    out.material = Material.Foliage;
    return true;
  }

  // neck: tapering S-curve from chest to head
  const ny2 = py;
  if (ny2 > -0.045 && ny2 < 0.26) {
    const rise = (0.26 - ny2) / 0.305;
    const w = 0.024 - 0.0095 * rise;
    const cx = sway * smoothstep(0.0, 0.5, rise) + 0.014 * Math.sin(rise * 2.4);
    const dxn = px - cx;
    const dn = Math.abs(dxn) - w;
    if (dn < 0.0015) {
      if (dn <= 0) {
        const e = clamp01(Math.abs(dxn) / w);
        const nz = Math.sqrt(Math.max(0.05, 1 - e * e));
        const diff = Math.max(0, (dxn >= 0 ? e : -e) * -0.45 + nz * 0.8);
        const sheen = fbm2(px * 30, ny2 * 26, 3, 713);
        mixRGB(rgb(0.10, 0.26, 0.55), rgb(0.16, 0.68, 0.66), sheen * 0.75, o);
        o.r *= 0.55 + 0.7 * diff;
        o.g *= 0.55 + 0.7 * diff;
        o.b *= 0.55 + 0.7 * diff;
        const fleck = hash21(Math.floor(px * 500), Math.floor(ny2 * 500), 714);
        if (fleck > 0.9) addScaledRGB(o, rgb(0.95, 0.75, 0.35), (fleck - 0.9) * 2.4, o);
        out.material = Material.Foliage;
        return true;
      }
      mixRGB(o, rgb(0.02, 0.05, 0.10), 0.75 * (1 - dn / 0.0015), o);
      out.material = Material.Generic;
      return true;
    }
  }

  // head + crest + beak + eye
  const hx = px - sway;
  const hy = py + 0.062;
  const hq = (hx / 0.019) * (hx / 0.019) + (hy / 0.0225) * (hy / 0.0225);
  if (hq < 1) {
    const z = Math.sqrt(1 - hq);
    const diff = Math.max(0, (hx / 0.019) * -0.3 + z * 0.9);
    mixRGB(rgb(0.10, 0.28, 0.58), rgb(0.18, 0.70, 0.68), 0.4 + 0.6 * z, o);
    o.r *= 0.55 + 0.65 * diff;
    o.g *= 0.55 + 0.65 * diff;
    o.b *= 0.55 + 0.65 * diff;
    // eye with glint
    const exd = hx - 0.0075;
    const eyd = hy + 0.003;
    const ed2 = exd * exd + eyd * eyd;
    if (ed2 < 0.000012) {
      o.r = 0.02;
      o.g = 0.015;
      o.b = 0.02;
      out.material = Material.Generic;
    } else if (ed2 < 0.000024) {
      addScaledRGB(o, rgb(0.95, 0.95, 1), 0.5, o);
    }
    // white eye patches
    const wp = Math.abs(hy + 0.010) < 0.0035 && hx > 0.004 && hx < 0.013;
    if (wp) mixRGB(o, rgb(0.92, 0.94, 0.95), 0.65, o);
    out.material = Material.Foliage;
    return true;
  }

  // beak
  if (hy > -0.004 && hy < 0.006 && hx >= 0.013 && hx < 0.032) {
    const taper = 1 - (hx - 0.013) / 0.019;
    if (Math.abs(hy) < 0.005 * taper) {
      mixRGB(o, rgb(0.65, 0.48, 0.2), 0.85, o);
      out.material = Material.Gold;
      return true;
    }
  }

  // crest: five stems with luminous tuft dots
  for (let i = 0; i < 5; i++) {
    const ca = -0.5 + i * 0.25;
    const stemLen = 0.036 + 0.004 * Math.cos(ca);
    const tipx = sway + Math.sin(ca) * stemLen * 0.55;
    const tipy = -0.075 - Math.cos(ca) * stemLen + 0.004 * Math.sin(ph * 2 + i);
    const basex = sway + (tipx - sway) * 0.25;
    const basey = -0.082;
    const dxs = tipx - basex;
    const dys = tipy - basey;
    const l2 = dxs * dxs + dys * dys;
    let tt = ((px - basex) * dxs + (py - basey) * dys) / l2;
    tt = clamp01(tt);
    const cxp = basex + dxs * tt;
    const cyp = basey + dys * tt;
    const dsx = px - cxp;
    const dsy = py - cyp;
    const dd = Math.sqrt(dsx * dsx + dsy * dsy);
    if (dd < 0.0012) {
      mixRGB(o, rgb(0.15, 0.4, 0.35), 0.8, o);
      out.material = Material.Foliage;
      return true;
    }
    const td2 = (px - tipx) * (px - tipx) + (py - tipy) * (py - tipy);
    const pulse = 0.7 + 0.3 * Math.sin(ph * (1 + (i % 2)) + i * 2.2);
    if (td2 < 0.00003) {
      mixRGB(o, rgb(0.25 * pulse + 0.3, 0.8 * pulse, 0.55 * pulse + 0.2), 0.85, o);
      out.material = Material.Emissive;
      return true;
    }
  }

  return false;
}

function legsAndBranch(x: number, y: number, out: SceneSample): boolean {
  const o = out.color;
  // branch: textured band with a gentle arc
  const byc = 0.44 + 0.008 * Math.cos(x * 2.1);
  const bh = 0.03 * (0.75 + 0.25 * fbm2(x * 6, 0.5, 2, 731));
  const dyb = y - byc;
  if (Math.abs(dyb) < bh) {
    const bark = fbm2(x * 40, dyb * 90, 3, 732);
    const grain = 0.7 + 0.5 * Math.sin(x * 260 + bark * 9);
    const shade = 0.55 + 0.45 * (1 - Math.abs(dyb) / bh) * grain;
    mixRGB(rgb(0.10, 0.06, 0.035), rgb(0.30, 0.20, 0.11), shade, o);
    const moss = fbm2(x * 18 + 4, dyb * 30, 2, 733);
    if (moss > 0.62) addScaledRGB(o, rgb(0.08, 0.22, 0.10), (moss - 0.62) * 1.2, o);
    out.material = Material.Rock;
    return true;
  }

  // legs
  for (const lx of [-0.016, 0.016]) {
    const dxl = x - lx;
    if (Math.abs(dxl) < 0.0035 && y > 0.385 && y < byc + 0.004) {
      const shade = dxl < 0 ? 0.9 : 0.6;
      mixRGB(o, rgb(0.42 * shade, 0.33 * shade, 0.18 * shade), 0.9, o);
      out.material = Material.Rock;
      return true;
    }
    // feet
    if (y > byc - 0.003 && y < byc + 0.002 && Math.abs(x - lx - (x < lx ? -0.006 : 0.006)) < 0.009) {
      mixRGB(o, rgb(0.35, 0.27, 0.15), 0.85, o);
      out.material = Material.Rock;
      return true;
    }
  }
  return false;
}

/**
 * THE COSMIC PEACOCK: a majestic peacock with a fully spread fan of
 * individually eyed feathers, shimmering with emerald, turquoise, gold and
 * violet over a quiet cosmic backdrop. All motion is periodic in loopDuration.
 */
export function createPeacockScene(): SceneDefinition {
  const loopDuration = 12;

  for (let i = 0; i < N_FEATHERS; i++) {
    const theta = (Math.PI * (i + 0.5)) / N_FEATHERS;
    feathers1.push({ theta, len: FAN_R * (0.86 + 0.14 * Math.sin(theta)) });
    feathers2.push({ theta, len: FAN_R * 0.8 * (0.86 + 0.14 * Math.sin(theta)) });
  }

  const col: RGB = rgb(0, 0, 0);
  const tmpc: RGB = rgb(0, 0, 0);

  function sample(u: number, v: number, t: number, out: SceneSample): void {
    const ph = (t / loopDuration) * TAU;
    const x = (u - 0.5) * ASPECT;
    const y = v - 0.5;

    // cosmic backdrop
    out.color.r = 0.010 + 0.014 * (1 - v);
    out.color.g = 0.022 + 0.026 * (1 - v);
    out.color.b = 0.040 + 0.050 * (1 - v);
    out.material = Material.Sky;

    // soft radial glow behind the fan
    const dxg = x - FX;
    const dyg = (y - FY) * 1.15;
    const glow = Math.exp(-(dxg * dxg + dyg * dyg) / (2 * 0.32 * 0.32));
    const breathe = 0.85 + 0.15 * Math.sin(ph);
    addScaledRGB(out.color, rgb(0.04, 0.16, 0.17), glow * 0.85 * breathe, out.color);
    const glow2 = Math.exp(-(dxg * dxg + (dyg + 0.18) * (dyg + 0.18)) / (2 * 0.16 * 0.16));
    addScaledRGB(out.color, rgb(0.10, 0.05, 0.16), glow2 * 0.5 * breathe, out.color);

    // floating dust motes
    for (let i = 0; i < 26; i++) {
      const h1 = hash21(i, 17, 811);
      const h2 = hash21(i, 29, 812);
      const h3 = hash21(i, 43, 813);
      const mx = -0.64 + h1 * 1.28 + 0.02 * Math.sin(ph * (1 + (i % 3)) + h2 * 9);
      const my = -0.46 + h2 * 0.88 + 0.015 * Math.sin(ph * (1 + (i % 2)) + h3 * 7);
      const mdx = x - mx;
      const mdy = y - my;
      const md2 = (mdx * mdx + mdy * mdy) * 26000;
      const tw = 0.4 + 0.6 * Math.sin(ph * (1 + (i % 4)) + h1 * 40);
      if (md2 < 9) {
        const tint =
          h3 > 0.72 ? rgb(0.85, 0.68, 0.3) : h3 > 0.4 ? rgb(0.45, 0.85, 0.85) : rgb(0.55, 0.45, 0.85);
        addScaledRGB(out.color, tint, Math.exp(-md2 / 1.6) * tw * 0.5, out.color);
      }
    }

    const px = x - FX;
    const py = y - FY;
    const sway = 0.010 * Math.sin(ph * 2);

    // tail: back layer then front layer
    const bak: SceneSample = { color: tmpc, material: Material.Feather };
    const gotBack = tailLayer(px, py, ph + 2.1, feathers2, -0.014, 0.5, true, bak);
    if (gotBack) {
      out.color.r = tmpc.r;
      out.color.g = tmpc.g;
      out.color.b = tmpc.b;
      out.material = bak.material;
    }
    const fr: SceneSample = { color: col, material: Material.Feather };
    const gotFront = tailLayer(px, py, ph, feathers1, 0.018, 1.0, true, fr);
    if (gotFront) {
      out.color.r = col.r;
      out.color.g = col.g;
      out.color.b = col.b;
      out.material = fr.material;
    }

    // body, neck, head, crest stand in front of the fanned tail
    bodyShade(px, py, ph, sway, out);

    // perch + legs
    legsAndBranch(x, y, out);

    const sum = out.color.r + out.color.g + out.color.b;
    if (sum > 1.6) out.material = Material.Emissive;
  }

  return {
    id: "peacock",
    name: "peacock",
    title: "THE COSMIC PEACOCK",
    description:
      "A majestic peacock spreads a fan of individually eyed feathers, shimmering emerald, turquoise, gold and violet against a quiet cosmos.",
    loopDuration,
    baseColor: rgb(0.01, 0.022, 0.04),
    sample,
  };
}
