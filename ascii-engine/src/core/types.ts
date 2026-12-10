export interface RGB {
  r: number;
  g: number;
  b: number;
}

/** Material classes let the glyph mapper pick a character ramp per surface. */
export const Material = {
  Generic: 0,
  Water: 1,
  Foliage: 2,
  Rock: 3,
  Sky: 4,
  Nebula: 5,
  Emissive: 6,
  Skin: 7,
  Gold: 8,
  Feather: 9,
} as const;
export type MaterialId = (typeof Material)[keyof typeof Material];

export interface SceneSample {
  /** linear RGB in 0..1 */
  color: RGB;
  material: MaterialId;
}

export interface SceneDefinition {
  id: "nature" | "space" | "world" | "peacock";
  name: string;
  title: string;
  description: string;
  /** seconds; every animation is periodic in this window so exports loop seamlessly */
  loopDuration: number;
  /** screen-space background colour used behind letterbox / glyph background */
  baseColor: RGB;
  sample: (u: number, v: number, t: number, out: SceneSample) => void;
}

export interface GlyphCell {
  char: string;
  /** sRGB glyph colour, 0..1 */
  color: RGB;
  /** sRGB cell background colour, 0..1 */
  bg: RGB;
}

export interface GlyphGrid {
  width: number;
  height: number;
  cells: GlyphCell[];
}

export interface RenderOptions {
  gridWidth: number;
  gridHeight: number;
  /** sub-samples per cell axis */
  supersample: number;
  exposure: number;
  gamma: number;
  contrast: number;
  saturation: number;
  /** 0..1 weight of previous frame when blending (temporal anti-flicker) */
  temporalBlend: number;
  /** Bayer-ordered dithering of glyph thresholds */
  dither: boolean;
  /** force a single ramp and neutral colours */
  mono: boolean;
}

export const DEFAULT_RENDER_OPTIONS: RenderOptions = {
  gridWidth: 128,
  gridHeight: 48,
  supersample: 4,
  exposure: 1.25,
  gamma: 0.52,
  contrast: 1.06,
  saturation: 1.15,
  temporalBlend: 0.3,
  dither: true,
  mono: false,
};
