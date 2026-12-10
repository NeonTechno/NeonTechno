import { Material, type MaterialId } from "./types";

/**
 * Character ramps ordered dark -> bright. Different materials get different
 * glyph textures so water, foliage, rock and sky read distinctly even in
 * monochrome. All ramps are GitHub-safe ASCII (plus a few widely supported
 * punctuation glyphs); no exotic Unicode in the default paths.
 */
export const RAMPS: Record<MaterialId, string> = {
  [Material.Generic]: " .':;irsXA253hMHGS#9B&@",
  [Material.Water]: " .,:;~=+*tiIX#9@",
  [Material.Foliage]: " .,^\"|!tyzCLYXH#@",
  [Material.Rock]: " .'-:;rsZA253hMGSD#B@",
  [Material.Sky]: " .'`:*+xoX#@",
  [Material.Nebula]: " .,:;!*+xsXH#9@",
  [Material.Emissive]: " .:*xX#9@",
  [Material.Skin]: " .,:;irsXA253hMHGS#9B&@",
  [Material.Gold]: " .,:;!*+xX#9@",
  [Material.Feather]: " .,:;^\"|!tyzCLYXH#",
};

/** Monochrome mode uses one ramp for everything. */
export const MONO_RAMP = " .':;irsXA253hMHGS#9B&@";

const LOOKUP = new Map<MaterialId, string[]>(Object.entries(RAMPS).map(([k, v]) => [Number(k) as MaterialId, [...v]]));
const MONO_CHARS = [...MONO_RAMP];

export function rampFor(material: MaterialId, mono: boolean): string[] {
  if (mono) return MONO_CHARS;
  return LOOKUP.get(material) ?? MONO_CHARS;
}

export function glyphFor(
  ramp: string[],
  luminance: number,
  jitter: number,
): string {
  const n = ramp.length;
  let idx = Math.round(luminance * (n - 1) + jitter);
  if (idx < 0) idx = 0;
  if (idx > n - 1) idx = n - 1;
  return ramp[idx];
}
