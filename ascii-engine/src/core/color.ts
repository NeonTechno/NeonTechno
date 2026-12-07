import type { RGB } from "./types";

export const rgb = (r: number, g: number, b: number): RGB => ({ r, g, b });

export function mixRGB(a: RGB, b: RGB, t: number, out: RGB): RGB {
  out.r = a.r + (b.r - a.r) * t;
  out.g = a.g + (b.g - a.g) * t;
  out.b = a.b + (b.b - a.b) * t;
  return out;
}

export function scaleRGB(c: RGB, s: number, out: RGB): RGB {
  out.r = c.r * s;
  out.g = c.g * s;
  out.b = c.b * s;
  return out;
}

export function addScaledRGB(base: RGB, add: RGB, s: number, out: RGB): RGB {
  out.r = base.r + add.r * s;
  out.g = base.g + add.g * s;
  out.b = base.b + add.b * s;
  return out;
}

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function clampRGB(c: RGB, out: RGB): RGB {
  out.r = clamp01(c.r);
  out.g = clamp01(c.g);
  out.b = clamp01(c.b);
  return out;
}

export function luminance(c: RGB): number {
  return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/** ACES-inspired filmic curve: keeps highlights from clipping to flat white. */
export function tonemap(x: number): number {
  const a = 2.51;
  const b = 0.03;
  const c = 2.43;
  const d = 0.59;
  const e = 0.14;
  const v = (x * (a * x + b)) / (x * (c * x + d) + e);
  return clamp01(v);
}

export function tonemapRGB(c: RGB, exposure: number, out: RGB): RGB {
  out.r = tonemap(c.r * exposure);
  out.g = tonemap(c.g * exposure);
  out.b = tonemap(c.b * exposure);
  return out;
}

export function contrastRGB(c: RGB, amount: number, out: RGB): RGB {
  out.r = clamp01((c.r - 0.5) * amount + 0.5);
  out.g = clamp01((c.g - 0.5) * amount + 0.5);
  out.b = clamp01((c.b - 0.5) * amount + 0.5);
  return out;
}

export function saturateRGB(c: RGB, amount: number, out: RGB): RGB {
  const l = luminance(c);
  out.r = clamp01(l + (c.r - l) * amount);
  out.g = clamp01(l + (c.g - l) * amount);
  out.b = clamp01(l + (c.b - l) * amount);
  return out;
}

export function gammaRGB(c: RGB, gamma: number, out: RGB): RGB {
  out.r = Math.pow(c.r, gamma);
  out.g = Math.pow(c.g, gamma);
  out.b = Math.pow(c.b, gamma);
  return out;
}

/** Soft radial vignette, 0 (no effect) at centre -> `strength` at corners. */
export function vignette(u: number, v: number, strength: number): number {
  const dx = u - 0.5;
  const dy = v - 0.5;
  const d = Math.sqrt(dx * dx * 1.35 + dy * dy) * 1.414;
  return 1 - strength * smoothstep(0.45, 1.05, d);
}

export function hex(c: RGB): string {
  const to = (v: number) =>
    Math.round(clamp01(v) * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${to(c.r)}${to(c.g)}${to(c.b)}`;
}
