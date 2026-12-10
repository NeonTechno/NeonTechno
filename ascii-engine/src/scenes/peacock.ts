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
 * "COSMIC PEACOCK" — a peacock at night with its tail fanned wide.
 *
 * Head fidelity is the top priority: profile silhouette, small pointed beak,
 * dark eye with a highlight inside a pale ring, and a five-strand crest. The
 * head is drawn last, over a softly darkened pocket of the tail, so it never
 * disappears into the fan. The tail is built from individual feathers —
 * shaft, layered barbs and a ringed eye marking — never a flat semicircle.
 *
 * All geometry lives in a 720x576 design space (the export canvas for the
 * 144x64 / 5x9 configuration). Every time term is periodic in loopDuration.
 */

const DW = 720;
const DH = 576;
const TAU = Math.PI * 2;
const DEG = Math.PI / 180;

/** Tail fan origin (hidden behind the body). */
const FAN = { x: 360, y: 430 };
const BODY = { x: 360, y: 448, rx: 36, ry: 50 };
const BREAST = { x: 351, y: 424, rx: 31, ry: 31 };
const SHOULDER = { x: 352, y: 402, r: 16 };
const HEAD = { x: 268, y: 218, rx: 30, ry: 25 };
const EYE = { x: 250, y: 211 };
const BRANCH_Y = 522;

/** Neck spine, base -> head. */
const NECK: [number, number][] = [
  [360, 400],
  [344, 332],
  [304, 274],
  [272, 238],
];

interface Feather {
  /** angle from vertical, radians (negative = left) */
  a: number;
  len: number;
  /** outer eye radius in px */
  eyeR: number;
  /** max barb half-width in px */
  barbW: number;
  /** phase offset for shimmer */
  ph: number;
  primary: boolean;
}

function buildFeathers(): Feather[] {
  const feathers: Feather[] = [];
  const rand = mulberry32(20261210);
  const N = 9;
  const SPAN = 78 * DEG;
  // fillers first so primaries overlap them; kept shorter, narrower and
  // darker so the primary plumes read as individuals against them
  for (let i = 0; i < N - 1; i++) {
    const a = -SPAN + ((i + 0.5) * 2 * SPAN) / (N - 1);
    const centre = 1 - Math.pow(Math.abs(a) / SPAN, 2);
    feathers.push({
      a,
      len: (150 + centre * 40) * (0.92 + rand() * 0.12),
      eyeR: 10 + centre * 3,
      barbW: 12 + centre * 3,
      ph: rand() * TAU,
      primary: false,
    });
  }
  for (let i = 0; i < N; i++) {
    const a = -SPAN + (i * 2 * SPAN) / (N - 1);
    const centre = 1 - Math.pow(Math.abs(a) / SPAN, 2);
    feathers.push({
      a,
      len: (255 + centre * 36) * (0.93 + rand() * 0.11),
      eyeR: 21 + centre * 4,
      barbW: 26 + centre * 6,
      ph: rand() * TAU,
      primary: true,
    });
  }
  return feathers;
}

const FEATHERS = buildFeathers();
/** @internal debug export (scratch tooling only) */

/** Palette (linear space, graded by the shared renderer tonemap). */
const C = {
  bgTop: rgb(0.012, 0.02, 0.055),
  bgBot: rgb(0.004, 0.008, 0.028),
  nebulaTeal: rgb(0.03, 0.14, 0.16),
  nebulaViolet: rgb(0.1, 0.05, 0.17),
  star: rgb(0.75, 0.85, 1.0),
  shaftGold: rgb(0.5, 0.38, 0.1),
  shaftTurq: rgb(0.09, 0.42, 0.4),
  barbBase: rgb(0.06, 0.36, 0.2),
  barbMid: rgb(0.09, 0.52, 0.29),
  barbEdge: rgb(0.02, 0.1, 0.2),
  eyeBorder: rgb(0.04, 0.16, 0.34),
  eyeGold: rgb(0.85, 0.62, 0.16),
  eyeEmerald: rgb(0.08, 0.58, 0.26),
  eyeTeal: rgb(0.06, 0.6, 0.55),
  eyeCyan: rgb(0.16, 0.75, 0.9),
  eyeViolet: rgb(0.45, 0.18, 0.68),
  eyePupil: rgb(0.01, 0.016, 0.07),
  glint: rgb(0.6, 0.85, 0.95),
  bodyDeep: rgb(0.08, 0.16, 0.5),
  bodyLit: rgb(0.17, 0.33, 0.72),
  bodyGreen: rgb(0.08, 0.36, 0.25),
  neckEmerald: rgb(0.06, 0.42, 0.22),
  neckTurq: rgb(0.07, 0.5, 0.58),
  neckRoyal: rgb(0.14, 0.2, 0.62),
  headRoyal: rgb(0.13, 0.19, 0.62),
  headLit: rgb(0.3, 0.42, 0.92),
  headDark: rgb(0.05, 0.08, 0.3),
  eyeRing: rgb(0.7, 0.75, 0.8),
  eyeIris: rgb(0.015, 0.035, 0.13),
  beak: rgb(0.52, 0.44, 0.3),
  beakDark: rgb(0.26, 0.21, 0.13),
  crest: rgb(0.1, 0.52, 0.56),
  crestTip: rgb(0.2, 0.7, 0.7),
  leg: rgb(0.44, 0.34, 0.22),
  branch: rgb(0.22, 0.14, 0.07),
  branchLit: rgb(0.42, 0.3, 0.15),
  outline: rgb(0.012, 0.012, 0.035),
};

const tmpA: RGB = rgb(0, 0, 0);
const tmpB: RGB = rgb(0, 0, 0);

/** Distance from (px,py) to the polyline, plus normalised arclength t. */
function strokeFrame(
  px: number,
  py: number,
  pts: [number, number][],
): { d: number; t: number } {
  let best = Infinity;
  let bestT = 0;
  let total = 0;
  for (let i = 0; i < pts.length - 1; i++) total += Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
  let acc = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[i + 1];
    const vx = x2 - x1;
    const vy = y2 - y1;
    const len2 = vx * vx + vy * vy;
    const u = clamp01(((px - x1) * vx + (py - y1) * vy) / len2);
    const qx = x1 + u * vx;
    const qy = y1 + u * vy;
    const d = Math.hypot(px - qx, py - qy);
    if (d < best) {
      best = d;
      bestT = (acc + u * Math.sqrt(len2)) / total;
    }
    acc += Math.sqrt(len2);
  }
  return { d: best, t: bestT };
}

function ellipseCov(px: number, py: number, cx: number, cy: number, rx: number, ry: number): number {
  const e = Math.hypot((px - cx) / rx, (py - cy) / ry);
  return smoothstep(1.08, 0.92, e);
}

function triangleCov(px: number, py: number, ax: number, ay: number, bx: number, by: number, cx: number, cy: number): number {
  const s1 = (bx - ax) * (py - ay) - (by - ay) * (px - ax);
  const s2 = (cx - bx) * (py - by) - (cy - by) * (px - bx);
  const s3 = (ax - cx) * (py - cy) - (ay - cy) * (px - cx);
  const inside = (s1 >= 0 && s2 >= 0 && s3 >= 0) || (s1 <= 0 && s2 <= 0 && s3 <= 0);
  if (inside) return 1;
  // edge distance for a soft anti-aliased boundary
  const dEdge = Math.min(
    Math.hypot(px - ax, py - ay),
    Math.hypot(px - bx, py - by),
    Math.hypot(px - cx, py - cy),
  );
  return smoothstep(2.2, 0, dEdge) * 0.9;
}

/**
 * Coverage and arclength frame for one feather in feather-local coordinates
 * (s along the shaft from the fan origin, w perpendicular).
 */
function featherFrame(f: Feather, px: number, py: number): { s: number; w: number; inside: boolean } {
  const dx = px - FAN.x;
  const dy = py - FAN.y;
  const ca = Math.cos(f.a);
  const sa = Math.sin(f.a);
  // rotate into the feather frame: +s along the feather, +w to its left
  const s = dx * sa - dy * ca; // (dx,dy) . (sa,-ca)
  const w = dx * ca + dy * sa; // (dx,dy) . (ca,sa)
  return { s, w, inside: s > -6 && s < f.len + 8 };
}

/** Barb silhouette half-width at arclength fraction sf. */
function barbHalfWidth(f: Feather, sf: number): number {
  const u = (sf - 0.16) / 0.8;
  if (u <= 0 || u >= 1) return 0;
  const leaf = Math.pow(Math.sin(Math.PI * u), 0.72);
  return f.barbW * leaf;
}

function drawFeather(f: Feather, px: number, py: number, ph: number, out: SceneSample): void {
  const fr = featherFrame(f, px, py);
  if (!fr.inside) return;
  const { s, w } = fr;
  const sf = s / f.len;
  const aw = Math.abs(w);
  // fillers sit back in the shadow of the primaries
  const level = f.primary ? 1 : 0.55;

  // --- shaft ---
  if (s > -2 && s < f.len * 0.86) {
    const shaftW = 1.9 * (1 - 0.35 * sf);
    const shaftCov = smoothstep(shaftW + 1, shaftW - 1, aw);
    if (shaftCov > 0 && sf < 0.86) {
      mixRGB(C.shaftGold, C.shaftTurq, clamp01(sf * 1.6), tmpA);
      // travelling highlight along the shaft (one lap per loop)
      const hp = (ph / TAU + f.ph / TAU) % 1;
      const hs = hp * f.len * 0.8;
      const glint = Math.exp(-((s - hs) * (s - hs)) / 90) * 0.35;
      addScaledRGB(tmpA, C.glint, glint, tmpA);
      const a = shaftCov * level;
      mixRGB(out.color, tmpA, a, out.color);
      if (a > 0.25) out.material = Material.Foliage;
    }
  }

  // --- barbs / layered strands ---
  const hw = barbHalfWidth(f, sf);
  if (hw > 0 && sf > 0.14 && sf < 0.97) {
    const cov = smoothstep(hw + 1, hw - 1, aw);
    if (cov > 0) {
      // layered strands running parallel to the shaft
      const strand = 0.72 + 0.28 * Math.sin(w * 2.1 + fbm2(s * 0.05, w * 0.35, 2, 91) * 2.4);
      const tex = fbm2(s * 0.09 + f.ph, w * 0.5, 3, 311 + (f.primary ? 0 : 77));
      const shade = clamp01(0.3 + 0.55 * tex) * strand;
      // colour flow: emerald at the base -> rich green mid -> deep blue-green edge
      const flow = clamp01(sf * 1.35);
      mixRGB(C.barbBase, C.barbMid, flow, tmpA);
      const edgeT = smoothstep(hw * 0.55, hw, aw);
      mixRGB(tmpA, C.barbEdge, edgeT * 0.85, tmpA);
      // subtle per-feather shimmer (small amplitude; cell quantization keeps the GIF calm)
      const shimmer = 0.94 + 0.06 * Math.sin(ph * 2 - f.ph);
      const a = cov * (0.5 + 0.5 * shade) * shimmer * level;
      mixRGB(out.color, tmpA, a, out.color);
      if (a > 0.25) out.material = Material.Foliage;
    }
  }

  // --- barb silhouette outline + tip rim light: separates neighbouring
  // plumes and gives the fan its scalloped edge ---
  if (hw > 0 && sf > 0.14 && sf < 0.99) {
    const silCov = smoothstep(hw + 1, hw - 1, aw);
    const nearEdge = smoothstep(hw + 3.5, hw + 0.5, aw); // 1 only within ~3.5px of the barb edge
    const edge = (1 - smoothstep(0.1, 0.5, silCov)) * nearEdge * 0.75;
    if (edge > 0) mixRGB(out.color, C.outline, edge, out.color);
    const rim = smoothstep(0.86, 0.97, sf) * silCov * smoothstep(hw * 0.2, hw * 0.75, aw) * 0.3 * level;
    if (rim > 0) addScaledRGB(out.color, C.crestTip, rim, out.color);
  }

  // --- eye marking ---
  const sE = f.len * 0.68;
  const es = (s - sE) / 1.18;
  const r = Math.hypot(es, w);
  const Re = f.eyeR;
  if (r < Re * 1.18) {
    // concentric bands built from the pupil outward, each smoothly
    // overwriting the previous so every ring stays distinct
    const col = tmpB;
    mixRGB(C.eyePupil, C.eyeViolet, smoothstep(Re * 0.08, Re * 0.17, r), col);
    mixRGB(col, C.eyeCyan, smoothstep(Re * 0.17, Re * 0.26, r), col);
    mixRGB(col, C.eyeTeal, smoothstep(Re * 0.26, Re * 0.37, r), col);
    mixRGB(col, C.eyeEmerald, smoothstep(Re * 0.37, Re * 0.5, r), col);
    mixRGB(col, C.eyeGold, smoothstep(Re * 0.5, Re * 0.66, r), col);
    mixRGB(col, C.eyeBorder, smoothstep(Re * 0.66, Re * 0.92, r), col);
    // static offset highlight inside the pupil + travelling glint on the rings
    const hxA = -Re * 0.07;
    const hyA = -Re * 0.09;
    const hl = Math.exp(-((es - hxA) * (es - hxA) + (w - hyA) * (w - hyA)) / (Re * Re * 0.03));
    addScaledRGB(col, rgb(0.85, 0.92, 1), hl * 0.8, col);
    const ga = ph + f.ph;
    const gx = Math.cos(ga) * Re * 0.52 / 1.18;
    const gy = Math.sin(ga) * Re * 0.52;
    const glint = Math.exp(-((es - gx) * (es - gx) + (w - gy) * (w - gy)) / (Re * Re * 0.02)) * 0.3;
    addScaledRGB(col, C.glint, glint, col);
    const a = smoothstep(Re * 1.18, Re * 1.05, r) * (f.primary ? 1 : 0.7);
    mixRGB(out.color, col, a, out.color);
    if (a > 0.3) out.material = Material.Generic;
  }
}

function background(px: number, py: number, ph: number, out: RGB): void {
  const v = py / DH;
  mixRGB(C.bgTop, C.bgBot, clamp01(v * 1.3), out);
  // faint nebula pockets (slow morph, one turn per loop)
  const a1 = ph * 0.5;
  const n1 = fbm3(Math.cos(a1) + px * 0.006, Math.sin(a1) * 0.6 + py * 0.006, 0.35 + 0.1 * Math.sin(ph), 3, 511);
  const w1 = smoothstep(0.52, 0.85, n1) * 0.3;
  addScaledRGB(out, C.nebulaTeal, w1 * Math.exp(-Math.hypot(px - 150, py - 120) / 220), out);
  const n2 = fbm3(Math.cos(a1 + 2.2) + px * 0.007, Math.sin(a1 + 1.1) * 0.6 + py * 0.007, 0.7 + 0.1 * Math.cos(ph), 3, 611);
  const w2 = smoothstep(0.55, 0.88, n2) * 0.26;
  addScaledRGB(out, C.nebulaViolet, w2 * Math.exp(-Math.hypot(px - 600, py - 380) / 200), out);
  // starfield with a calm twinkle subset
  const cu = Math.floor(px / 5.2);
  const cv = Math.floor(py / 5.2);
  const h = hash21(cu, cv, 911);
  if (h > 0.984) {
    const jx = px - (cu + 0.3 + 0.4 * hash21(cu, cv, 5)) * 5.2;
    const jy = py - (cv + 0.3 + 0.4 * hash21(cu, cv, 6)) * 5.2;
    const tw = hash21(cu, cv, 9) > 0.62 ? 0.55 + 0.45 * Math.sin(ph * (1 + (Math.floor(h * 977) % 3)) + h * 40) : 1;
    const bright = ((h - 0.984) / 0.016) * tw * Math.exp(-(jx * jx + jy * jy) / 24);
    addScaledRGB(out, C.star, bright * 0.85, out);
  }
}

/** Softly darken the tail behind the head/neck so the head always reads. */
function headPocket(px: number, py: number, out: RGB): void {
  const f = strokeFrame(px, py, NECK);
  const dNeck = Math.max(0, f.d - 22);
  const dHead = Math.max(0, Math.hypot(px - HEAD.x, py - HEAD.y) - 36);
  const d = Math.min(dNeck, dHead);
  const dim = 1 - 0.75 * Math.exp(-d / 26);
  out.r *= dim;
  out.g *= dim;
  out.b *= dim;
}

function drawBranch(px: number, py: number, out: SceneSample): void {
  if (py < BRANCH_Y - 8 || py > BRANCH_Y + 9) return;
  if (px < 258 || px > 486) return;
  const sag = 5 * Math.sin((Math.PI * (px - 258)) / 228);
  const yC = BRANCH_Y + sag;
  const bark = fbm2(px * 0.11, 3.7, 3, 811);
  const halfW = 5.5 + 1.5 * bark;
  const cov = smoothstep(halfW + 1, halfW - 1, Math.abs(py - yC));
  if (cov <= 0) return;
  mixRGB(C.branch, C.branchLit, clamp01(0.25 + bark * 0.6) * smoothstep(yC + halfW, yC - halfW, py), tmpA);
  mixRGB(out.color, tmpA, cov, out.color);
  if (cov > 0.3) out.material = Material.Rock;
}

function drawLegs(px: number, py: number, out: SceneSample): void {
  for (const lx of [346, 372]) {
    // leg from the body bottom down to the branch
    const topY = 486;
    const footY = BRANCH_Y + 5 * Math.sin((Math.PI * (lx - 258)) / 228) - 2;
    if (px < lx - 3.4 || px > lx + 3.4 || py < topY - 2 || py > footY + 4) continue;
    const tt = clamp01((py - topY) / (footY - topY));
    const cx = lx + 2 * tt; // slight backward lean
    const halfW = 2.6 * (1 - 0.25 * tt);
    const cov = smoothstep(halfW + 1, halfW - 1, Math.abs(px - cx));
    if (cov <= 0) continue;
    if (py > footY - 3) {
      // toes gripping the branch
      const toe = smoothstep(2.6, 0, Math.abs(py - footY)) * (px > cx - 5 && px < cx + 5 ? 1 : 0);
      if (toe > 0) {
        mixRGB(out.color, C.leg, toe, out.color);
        if (toe > 0.3) out.material = Material.Generic;
        continue;
      }
    }
    mixRGB(out.color, C.leg, cov, out.color);
    if (cov > 0.3) out.material = Material.Generic;
  }
}

function drawBody(px: number, py: number, ph: number, out: SceneSample): void {
  const cov = Math.max(
    ellipseCov(px, py, BODY.x, BODY.y, BODY.rx, BODY.ry),
    Math.max(
      ellipseCov(px, py, BREAST.x, BREAST.y, BREAST.rx, BREAST.ry),
      ellipseCov(px, py, SHOULDER.x, SHOULDER.y, SHOULDER.r, SHOULDER.r),
    ),
  );
  if (cov <= 0.003) return;
  // feather-textured breast: deep blue with green highlights
  const tex = fbm2(px * 0.14, py * 0.14, 3, 411);
  const scales = 0.82 + 0.18 * Math.sin(px * 0.55 + Math.sin(py * 0.3) * 2);
  mixRGB(C.bodyDeep, C.bodyLit, clamp01(0.2 + tex * 0.7), tmpA);
  const green = smoothstep(0.55, 0.85, fbm2(px * 0.2 + 9, py * 0.2, 2, 421)) * 0.6;
  mixRGB(tmpA, C.bodyGreen, green, tmpA);
  // key light upper-left
  const nx = (px - BODY.x) / BODY.rx;
  const ny = (py - BODY.y) / BODY.ry;
  const key = clamp01(0.55 - (nx * 0.45 + ny * 0.5) * 0.5);
  const breath = 0.95 + 0.05 * Math.sin(ph);
  mixRGB(out.color, tmpA, cov * (0.7 + 0.3 * key) * scales * breath, out.color);
  // sticker-style outline
  const edge = 1 - smoothstep(0.12, 0.6, cov);
  mixRGB(out.color, C.outline, edge * 0.85, out.color);
  if (cov > 0.25) out.material = Material.Generic;
}

function drawNeck(px: number, py: number, out: SceneSample): void {
  const f = strokeFrame(px, py, NECK);
  const halfW = 13 - 6.5 * f.t;
  const cov = smoothstep(halfW + 1, halfW - 1, f.d);
  if (cov <= 0.003) return;
  // emerald -> turquoise -> royal blue along the neck
  const tt = f.t;
  if (tt < 0.5) mixRGB(C.neckEmerald, C.neckTurq, tt * 2, tmpA);
  else mixRGB(C.neckTurq, C.neckRoyal, (tt - 0.5) * 2, tmpA);
  // fine feather texture
  const tex = fbm2(px * 0.22, py * 0.22, 2, 431);
  const shade = 0.8 + 0.25 * tex;
  // rim light on the upper-left edge of the stroke
  const rim = smoothstep(halfW * 0.35, halfW * 0.95, f.d) * smoothstep(0.4, 0.9, -((px - 304) * 0.06 + (py - 320) * 0.08));
  addScaledRGB(tmpA, rgb(0.3, 0.55, 0.55), rim * 0.45, tmpA);
  mixRGB(out.color, tmpA, cov * shade, out.color);
  const edge = 1 - smoothstep(0.12, 0.6, cov);
  mixRGB(out.color, C.outline, edge * 0.85, out.color);
  if (cov > 0.25) out.material = Material.Generic;
}

function drawHead(px: number, py: number, ph: number, out: SceneSample): void {
  // gentle head bob (one cycle per loop, 2px)
  const bob = 2 * Math.sin(ph);
  const hx = HEAD.x + 1.2 * Math.sin(ph * 2);
  const hy = HEAD.y + bob;
  const ex = EYE.x + 1.2 * Math.sin(ph * 2);
  const ey = EYE.y + bob;

  // --- beak (drawn under the head so the junction is clean) ---
  const beakCov = triangleCov(px, py, hx - 24, hy - 8, hx - 24, hy + 7, hx - 62, hy - 2);
  if (beakCov > 0) {
    const upper = smoothstep(hy + 1, hy - 3, py);
    mixRGB(C.beakDark, C.beak, upper, tmpA);
    // mouth line
    const mouth = smoothstep(1.2, 0, Math.abs(py - (hy + 0.5 + (hx - px) * 0.02))) * smoothstep(hx - 58, hx - 26, px) * smoothstep(hx - 22, hx - 28, px);
    addScaledRGB(tmpA, rgb(0.02, 0.02, 0.03), mouth * 0.7, tmpA);
    mixRGB(out.color, tmpA, beakCov, out.color);
    const edge = 1 - smoothstep(0.3, 0.8, beakCov);
    mixRGB(out.color, C.outline, edge * 0.8, out.color);
    if (beakCov > 0.3) out.material = Material.Generic;
  }

  // --- head ---
  const cov = ellipseCov(px, py, hx, hy, HEAD.rx, HEAD.ry);
  if (cov > 0.003) {
    const nx = (px - hx) / HEAD.rx;
    const ny = (py - hy) / HEAD.ry;
    const key = clamp01(0.6 - (nx * 0.5 + ny * 0.55) * 0.55);
    mixRGB(C.headDark, C.headRoyal, clamp01(0.25 + key * 0.9), tmpA);
    mixRGB(tmpA, C.headLit, Math.pow(key, 2.4) * 0.85, tmpA);
    const tex = 0.92 + 0.08 * fbm2(px * 0.3, py * 0.3, 2, 441);
    mixRGB(out.color, tmpA, cov * tex, out.color);
    if (cov > 0.25) out.material = Material.Generic;
  }

  // --- pale eye ring, iris, pupil, highlight ---
  const dr = Math.hypot(px - ex, py - ey);
  // eye sized for the cell grid: a bold dark core owns whole cells and the
  // compact pale ring around it gives the README-size contrast
  const ringCov = smoothstep(13.2, 11.8, dr) * smoothstep(9.0, 10.4, dr);
  if (ringCov > 0) mixRGB(out.color, C.eyeRing, ringCov * 0.95, out.color);
  const irisCov = smoothstep(10.0, 9.0, dr);
  if (irisCov > 0) {
    mixRGB(out.color, C.eyeIris, irisCov, out.color);
    const pupilCov = smoothstep(5.2, 4.2, dr);
    if (pupilCov > 0) mixRGB(out.color, rgb(0.004, 0.004, 0.012), pupilCov, out.color);
    const hl = Math.exp(-((px - (ex - 2.5)) * (px - (ex - 2.5)) + (py - (ey - 3)) * (py - (ey - 3))) / 5);
    addScaledRGB(out.color, rgb(0.95, 0.97, 1), hl * 0.9, out.color);
    if (irisCov > 0.3) out.material = Material.Generic;
  }

  // dark loral stripe from beak base to the eye
  const stripe = strokeFrame(px, py, [
    [hx - 22, hy - 3],
    [ex + 5, ey + 3],
  ]);
  const stripeCov = smoothstep(2.4, 0.8, stripe.d) * 0.5;
  if (stripeCov > 0) mixRGB(out.color, rgb(0.02, 0.03, 0.1), stripeCov, out.color);

  // --- head outline (last, so the silhouette stays crisp over the tail) ---
  if (cov > 0.003) {
    const edge = 1 - smoothstep(0.12, 0.62, cov);
    mixRGB(out.color, C.outline, edge * 0.9, out.color);
  }
}

function drawCrest(px: number, py: number, ph: number, out: SceneSample): void {
  const bob = 2 * Math.sin(ph);
  const bx = HEAD.x + 1.2 * Math.sin(ph * 2);
  const by = HEAD.y - HEAD.ry + 4 + bob;
  for (let i = 0; i < 5; i++) {
    const sway = 3 * Math.sin(ph + i * 0.7) + 1.5 * Math.sin(ph * 2 + i * 1.3);
    const tipX = bx - 14 + i * 7 + sway;
    const tipY = by - 34 - 6 * Math.cos((i - 2) * 0.55) + 1.5 * Math.sin(ph * 2 + i);
    const f = strokeFrame(px, py, [
      [bx, by],
      [(bx + tipX) / 2, (by + tipY) / 2 - 4],
      [tipX, tipY],
    ]);
    const strandCov = smoothstep(1.5, 0.4, f.d);
    if (strandCov > 0) {
      mixRGB(out.color, C.crest, strandCov * 0.9, out.color);
      if (strandCov > 0.3) out.material = Material.Foliage;
    }
    // teardrop tip
    const tip = ellipseCov(px, py, tipX, tipY - 2, 2.6, 4);
    if (tip > 0) {
      mixRGB(out.color, C.crestTip, tip, out.color);
      if (tip > 0.3) out.material = Material.Emissive;
    }
  }
}

export function createPeacockScene(): SceneDefinition {
  const loopDuration = 14;

  const particles: { x: number; y: number; r: number; fx: number; fy: number; px: number; py: number; s: number }[] = [];
  const rand = mulberry32(14102026);
  for (let i = 0; i < 26; i++) {
    particles.push({
      x: rand(), y: 0.08 + rand() * 0.84,
      r: 0.005 + rand() * 0.014,
      fx: 1 + Math.floor(rand() * 3), fy: 1 + Math.floor(rand() * 3),
      px: rand() * TAU, py: rand() * TAU,
      s: 0.4 + rand() * 0.6,
    });
  }

  const sample: SceneDefinition["sample"] = (u, v, t, out: SceneSample) => {
    const ph = (t / loopDuration) * TAU;
    const px = u * DW;
    const py = v * DH;

    background(px, py, ph, out.color);
    out.material = Material.Sky;

    drawBranch(px, py, out);

    // the fan: fillers underneath, primaries on top
    for (const f of FEATHERS) {
      if (!f.primary) drawFeather(f, px, py, ph, out);
    }
    for (const f of FEATHERS) {
      if (f.primary) drawFeather(f, px, py, ph, out);
    }

    // dim the tail in a soft pocket behind the head so it never gets lost
    headPocket(px, py, out.color);

    drawBody(px, py, ph, out);
    drawLegs(px, py, out);
    drawNeck(px, py, out);
    drawHead(px, py, ph, out);
    drawCrest(px, py, ph, out);

    // drifting light motes
    for (const p of particles) {
      const fx = (p.x + 0.012 * Math.sin(ph * p.fx + p.px)) * DW;
      const fy = (p.y + 0.02 * Math.sin(ph * p.fy + p.py)) * DH;
      const d2 = (px - fx) * (px - fx) + (py - fy) * (py - fy);
      const pulse = 0.4 + 0.6 * (0.5 + 0.5 * Math.sin(ph * 3 + p.px * 3));
      const glow = Math.exp(-d2 / (p.r * p.r * 9000)) * p.s * pulse;
      if (glow > 0.02) {
        addScaledRGB(out.color, rgb(0.55, 0.75, 0.9), glow * 0.5, out.color);
        if (glow > 0.3) out.material = Material.Emissive;
      }
    }
  };

  return {
    id: "peacock",
    name: "peacock",
    title: "COSMIC PEACOCK",
    description:
      "A peacock displays beneath the stars: fanned tail of individually drawn plumes with ringed eyes, an emerald-to-royal neck, and a carefully modelled head with beak, eye and swaying crest.",
    loopDuration,
    baseColor: rgb(0.008, 0.014, 0.04),
    sample,
  };
}
