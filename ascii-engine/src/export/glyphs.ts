import { createCanvas, type SKRSContext2D, type Canvas } from "@napi-rs/canvas";
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { hex } from "../core/color.js";
import type { GlyphGrid } from "../core/types.js";

export interface GlyphCanvasOptions {
  cellWidth: number;
  cellHeight: number;
  fontScale?: number;
  /** Colour quantisation steps per channel; shared by painting and diff keys. */
  quantSteps?: number;
  fontPath?: string;
  fontFamily?: string;
}

const require = createRequire(import.meta.url);

function resolveFont(): string {
  const candidates = [
    "node_modules/@expo-google-fonts/jetbrains-mono/400Regular/JetBrainsMono_400Regular.ttf",
    "node_modules/@expo-google-fonts/jetbrains-mono/500Medium/JetBrainsMono_500Medium.ttf",
  ];
  for (const p of candidates) {
    if (existsSync(p)) return p;
  }
  throw new Error(
    "JetBrains Mono font not found; install @expo-google-fonts/jetbrains-mono for export",
  );
}

const makeQ = (steps: number) => (v: number) => Math.round(v * steps) / steps;

/**
 * Per-cell identity used for GIF frame diffs. Two cells with the same key
 * paint pixel-identical output, so unchanged cells can be left transparent.
 */
export function cellKeys(grid: GlyphGrid, quantSteps = 64): string[] {
  const q = makeQ(quantSteps);
  const keys = new Array<string>(grid.cells.length);
  for (let i = 0; i < grid.cells.length; i++) {
    const c = grid.cells[i];
    keys[i] = `${c.char}|${q(c.color.r)},${q(c.color.g)},${q(c.color.b)}|${q(c.bg.r)},${q(c.bg.g)},${q(c.bg.b)}`;
  }
  return keys;
}

/**
 * Paints glyph grids onto a real canvas with a monospace font.
 * Shared by the PNG still renderer and the GIF encoder so previews and
 * shipped assets are pixel-identical.
 */
export class GlyphCanvas {
  canvas: Canvas;
  private ctx: SKRSContext2D;
  private readonly cw: number;
  private readonly ch: number;
  private readonly fontSize: number;
  private readonly quantSteps: number;
  private static registered = false;

  constructor(options: GlyphCanvasOptions) {
    if (!GlyphCanvas.registered) {
      const fontPath = options.fontPath ?? resolveFont();
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { GlobalFonts } = require("@napi-rs/canvas");
      GlobalFonts.registerFromPath(fontPath, "JetBrainsMonoExport");
      GlyphCanvas.registered = true;
    }
    this.cw = options.cellWidth;
    this.ch = options.cellHeight;
    this.quantSteps = options.quantSteps ?? 64;
    this.fontSize = (options.fontScale ?? 1) * this.cw / 0.6;
    this.canvas = createCanvas(this.cw * 8, this.ch * 8);
    this.ctx = this.canvas.getContext("2d");
    this.ctx.font = `${this.fontSize.toFixed(2)}px JetBrainsMonoExport`;
    this.ctx.textBaseline = "middle";
  }

  ensureSize(grid: GlyphGrid): void {
    const w = grid.width * this.cw;
    const h = grid.height * this.ch;
    if (this.canvas.width !== w || this.canvas.height !== h) {
      const fresh = createCanvas(w, h);
      const ctx = fresh.getContext("2d");
      ctx.font = this.ctx.font;
      ctx.textBaseline = "middle";
      this.canvas = fresh;
      this.ctx = ctx;
    }
  }

  /** Paint one frame; colours are quantised to batch runs. */
  drawFrame(grid: GlyphGrid): Canvas {
    this.ensureSize(grid);
    const ctx = this.ctx;
    const { width: W, height: H, cells } = grid;
    ctx.fillStyle = "#010204";
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    const q = makeQ(this.quantSteps);

    for (let y = 0; y < H; y++) {
      // background runs
      let runStart = 0;
      let runKey = "";
      for (let x = 0; x <= W; x++) {
        const cell = x < W ? cells[y * W + x] : null;
        const key = cell ? `${q(cell.bg.r)},${q(cell.bg.g)},${q(cell.bg.b)}` : "end";
        if (key !== runKey) {
          if (runKey !== "end" && x > runStart) {
            ctx.fillStyle = hexRun(runKey);
            ctx.fillRect(runStart * this.cw, y * this.ch, (x - runStart) * this.cw, this.ch);
          }
          runStart = x;
          runKey = key;
        }
      }
      // glyph runs
      let charStart = 0;
      runKey = "";
      for (let x = 0; x <= W; x++) {
        const cell = x < W ? cells[y * W + x] : null;
        const key = cell ? `${cell.char}|${q(cell.color.r)},${q(cell.color.g)},${q(cell.color.b)}` : "end";
        if (key !== runKey) {
          if (runKey !== "end" && x > charStart) {
            const colKey = runKey.split("|")[1];
            const runChar = runKey.split("|")[0];
            ctx.fillStyle = hexRun(colKey);
            ctx.fillText(runChar.repeat(x - charStart), charStart * this.cw, y * this.ch + this.ch * 0.54);
          }
          charStart = x;
          runKey = key;
        }
      }
    }
    return this.canvas;
  }

  /**
   * Paints only the cells whose key changed since the previous frame,
   * leaving everything else transparent so the GIF compositor keeps the
   * previous frame's pixels. Pass null as prevKeys for a full first frame.
   */
  drawDiff(grid: GlyphGrid, prevKeys: string[] | null): Canvas {
    this.ensureSize(grid);
    const ctx = this.ctx;
    const { width: W, height: H, cells } = grid;
    const keys = cellKeys(grid, this.quantSteps);
    const q = makeQ(this.quantSteps);
    if (!prevKeys) {
      ctx.fillStyle = "#010204";
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    } else {
      ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    }
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        if (prevKeys && keys[i] === prevKeys[i]) continue;
        const cell = cells[i];
        ctx.fillStyle = hexRun(`${q(cell.bg.r)},${q(cell.bg.g)},${q(cell.bg.b)}`);
        ctx.fillRect(x * this.cw, y * this.ch, this.cw, this.ch);
        if (cell.char !== " ") {
          ctx.fillStyle = hexRun(`${q(cell.color.r)},${q(cell.color.g)},${q(cell.color.b)}`);
          ctx.fillText(cell.char, x * this.cw, y * this.ch + this.ch * 0.54);
        }
      }
    }
    return this.canvas;
  }
}

function hexRun(key: string): string {
  const [r, g, b] = key.split(",").map(Number);
  return hex({ r, g, b });
}
