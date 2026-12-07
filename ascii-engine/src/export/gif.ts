import { writeFileSync } from "node:fs";
import * as gifencNs from "gifenc";
import type { GlyphGrid } from "../core/types.js";
import { GlyphCanvas, cellKeys } from "./glyphs.js";
import type { GifEncModule } from "gifenc";

const gifencNsAny = gifencNs as unknown as {
  default?: Partial<GifEncModule>;
} & Partial<GifEncModule>;
const gifenc: GifEncModule =
  gifencNsAny.default && gifencNsAny.default.GIFEncoder
    ? (gifencNsAny.default as GifEncModule)
    : (gifencNsAny as GifEncModule);

export interface GifExportOptions {
  cellWidth: number;
  cellHeight: number;
  fps: number;
  /** gifenc max colours for the shared global palette (one index is reserved for frame diffs). */
  maxColors?: number;
  /** Colour quantisation steps per channel; coarser steps shrink diffs and boost LZW runs. */
  quantSteps?: number;
  fontScale?: number;
}

/**
 * Encodes glyph-grid frames into a looping GIF89a.
 *
 * Size strategy: one global palette sampled across the animation keeps colours
 * temporally stable, and every frame after the first stores only the pixels
 * that changed (all others are transparent with "keep" disposal), so static
 * regions cost almost nothing per frame. Because glyph cells are flat fills,
 * LZW runs stay long and the loop stays seamless.
 */
export function encodeGif(
  grids: GlyphGrid[],
  options: GifExportOptions,
): Uint8Array {
  if (grids.length === 0) throw new Error("encodeGif requires at least one frame");
  const { GIFEncoder, quantize, applyPalette } = gifenc;
  const painter = new GlyphCanvas({
    cellWidth: options.cellWidth,
    cellHeight: options.cellHeight,
    fontScale: options.fontScale,
    quantSteps: options.quantSteps,
  });
  const w = grids[0].width * options.cellWidth;
  const h = grids[0].height * options.cellHeight;
  const transparentIndex = 255;
  const maxColors = Math.min(options.maxColors ?? 255, transparentIndex);

  const sampleStep = Math.max(1, Math.floor(grids.length / 6));
  const samples: Uint8Array[] = [];
  for (let i = 0; i < grids.length; i += sampleStep) {
    samples.push(framePixels(painter, painter.drawFrame(grids[i]), w, h));
  }
  const palette = quantize(concat(samples), maxColors, { format: "rgb565" });

  const gif = GIFEncoder();
  const delay = Math.round(1000 / options.fps);
  const cw = options.cellWidth;
  const ch = options.cellHeight;
  let prevKeys: string[] | null = null;
  for (const grid of grids) {
    const keys = cellKeys(grid, options.quantSteps);
    const canvas = prevKeys
      ? painter.drawDiff(grid, prevKeys)
      : painter.drawFrame(grid);
    const raw = applyPalette(framePixels(painter, canvas, w, h), palette, "rgb565");
    const indexed = raw.slice();
    if (prevKeys !== null) {
      for (let y = 0; y < grids[0].height; y++) {
        for (let x = 0; x < grids[0].width; x++) {
          const i = y * grids[0].width + x;
          if (keys[i] === prevKeys[i]) {
            const py = y * ch;
            const px = x * cw;
            for (let dy = 0; dy < ch; dy++) {
              const row = (py + dy) * w + px;
              indexed.fill(transparentIndex, row, row + cw);
            }
          }
        }
      }
    }
    gif.writeFrame(indexed, w, h, {
      palette,
      delay,
      repeat: 0,
      dispose: 1,
      transparent: prevKeys !== null,
      transparentIndex,
    });
    prevKeys = keys;
  }
  gif.finish();
  return gif.bytes();
}

function framePixels(
  painter: GlyphCanvas,
  canvas: ReturnType<GlyphCanvas["drawFrame"]>,
  w: number,
  h: number,
): Uint8Array {
  const ctx = canvas.getContext("2d");
  return new Uint8Array(ctx.getImageData(0, 0, w, h).data.buffer.slice(0));
}

function concat(buffers: Uint8Array[]): Uint8Array {
  const total = buffers.reduce((n, b) => n + b.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const b of buffers) {
    out.set(b, off);
    off += b.length;
  }
  return out;
}

export function writeGif(path: string, bytes: Uint8Array): void {
  writeFileSync(path, bytes);
}
