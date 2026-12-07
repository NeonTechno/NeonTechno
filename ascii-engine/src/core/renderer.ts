import { glyphFor, rampFor } from "./palette";
import {
  clamp01,
  contrastRGB,
  gammaRGB,
  luminance,
  saturateRGB,
  tonemapRGB,
  vignette,
} from "./color";
import { BAYER_4X4 } from "./noise";
import {
  DEFAULT_RENDER_OPTIONS,
  type GlyphCell,
  type GlyphGrid,
  type MaterialId,
  type RenderOptions,
  type SceneDefinition,
  type SceneSample,
} from "./types";

/**
 * Renders a scene definition into glyph grids.
 *
 * Pipeline per frame:
 *   supersampled scene samples -> per-cell average -> temporal blend ->
 *   exposure/tonemap -> contrast, saturation, gamma -> vignette ->
 *   glyph ramp lookup with static Bayer dithering -> glyph hysteresis.
 *
 * The temporal stage operates on continuous colours before quantisation and
 * on the glyph index after quantisation, which keeps exported frames from
 * flickering between similar characters.
 */
export class FrameRenderer {
  readonly scene: SceneDefinition;
  options: RenderOptions;

  private sample: SceneSample = { color: { r: 0, g: 0, b: 0 }, material: 0 };
  private prevColor!: Float32Array;
  private prevGlyph!: Int16Array;
  private acc!: Float64Array;
  private matAcc!: Uint8Array;
  private graded: { r: number; g: number; b: number } = { r: 0, g: 0, b: 0 };
  private hasPrev = false;

  constructor(scene: SceneDefinition, options: Partial<RenderOptions> = {}) {
    this.scene = scene;
    this.options = { ...DEFAULT_RENDER_OPTIONS, ...options };
    this.allocate(this.options.gridWidth * this.options.gridHeight);
  }

  reset(): void {
    this.hasPrev = false;
    this.prevGlyph.fill(-1);
  }

  setOptions(patch: Partial<RenderOptions>): void {
    const next = { ...this.options, ...patch };
    if (
      next.gridWidth !== this.options.gridWidth ||
      next.gridHeight !== this.options.gridHeight
    ) {
      this.allocate(next.gridWidth * next.gridHeight);
      this.hasPrev = false;
    }
    this.options = next;
  }

  /** Render the frame at scene time `t` seconds (wraps at loopDuration). */
  renderFrame(t: number): GlyphGrid {
    const { gridWidth: W, gridHeight: H, supersample: S, mono } = this.options;
    const loop = this.scene.loopDuration;
    const ts = ((t % loop) + loop) % loop;
    const n = W * H;
    const acc = this.acc;
    const matAcc = this.matAcc;
    acc.fill(0, 0, n * 3);
    matAcc.fill(0, 0, n);

    const inv = 1 / S;
    const offset = (S - 1) / 2;
    const out = this.sample;

    for (let cy = 0; cy < H; cy++) {
      for (let cx = 0; cx < W; cx++) {
        let r = 0;
        let g = 0;
        let b = 0;
        let bestLum = -1;
        let bestMat: MaterialId = 0;
        for (let sy = 0; sy < S; sy++) {
          const v = (cy + (sy - offset + 0.5) * inv) / H;
          for (let sx = 0; sx < S; sx++) {
            const u = (cx + (sx - offset + 0.5) * inv) / W;
            this.scene.sample(u, v, ts, out);
            r += out.color.r;
            g += out.color.g;
            b += out.color.b;
            const l = luminance(out.color);
            if (l > bestLum) {
              bestLum = l;
              bestMat = out.material;
            }
          }
        }
        const gi = cy * W + cx;
        const i = gi * 3;
        acc[i] = r / (S * S);
        acc[i + 1] = g / (S * S);
        acc[i + 2] = b / (S * S);
        matAcc[gi] = bestMat;
      }
    }

    // Temporal blend on continuous colour (anti-flicker before quantisation).
    const keep = this.hasPrev ? this.options.temporalBlend : 0;
    if (keep > 0) {
      for (let i = 0; i < n * 3; i++) {
        acc[i] = acc[i] * (1 - keep) + this.prevColor[i] * keep;
      }
    }
    this.prevColor.set(acc.subarray(0, n * 3));
    this.hasPrev = true;

    // Grade + quantise to glyphs.
    const cells: GlyphCell[] = new Array(n);
    const { exposure, contrast, saturation, gamma, dither } = this.options;
    for (let cy = 0; cy < H; cy++) {
      for (let cx = 0; cx < W; cx++) {
        const gi = cy * W + cx;
        const i = gi * 3;
        const c = this.graded;
        c.r = acc[i];
        c.g = acc[i + 1];
        c.b = acc[i + 2];
        const vig = vignette((cx + 0.5) / W, (cy + 0.5) / H, 0.4);
        c.r *= vig;
        c.g *= vig;
        c.b *= vig;
        tonemapRGB(c, exposure, c);
        contrastRGB(c, contrast, c);
        saturateRGB(c, saturation, c);
        gammaRGB(c, gamma, c);

        const lum = luminance(c);
        const jitter = dither ? BAYER_4X4[(cy & 3) * 4 + (cx & 3)] * 0.35 : 0;
        const ramp = rampFor(matAcc[gi] as MaterialId, mono);
        let glyph = glyphFor(ramp, lum, jitter);

        // Glyph hysteresis: avoid flipping between adjacent characters when
        // the underlying luminance barely changed.
        const prev = this.prevGlyph[gi];
        if (prev >= 0 && prev < ramp.length) {
          const curIdx = ramp.indexOf(glyph);
          if (curIdx >= 0 && Math.abs(curIdx - prev) === 1) {
            const prevLum = prev / (ramp.length - 1);
            if (Math.abs(prevLum - lum) < 0.05) glyph = ramp[prev];
          }
        }
        this.prevGlyph[gi] = Math.max(0, ramp.indexOf(glyph));

        const bgLum = 0.14 + lum * lum * 0.2;
        cells[gi] = {
          char: glyph,
          color: { r: c.r, g: c.g, b: c.b },
          bg: {
            r: c.r * bgLum + 0.012,
            g: c.g * bgLum + 0.015,
            b: c.b * bgLum + 0.022,
          },
        };
      }
    }

    return { width: W, height: H, cells };
  }

  private allocate(cellCount: number): void {
    this.prevColor = new Float32Array(cellCount * 3);
    this.prevGlyph = new Int16Array(cellCount).fill(-1);
    this.acc = new Float64Array(cellCount * 3);
    this.matAcc = new Uint8Array(cellCount);
  }
}
