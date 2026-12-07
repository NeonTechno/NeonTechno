import type { GlyphGrid } from "../core/types.js";

export interface WebGlyphPainterOptions {
  fontUrl?: string;
  fontFamily?: string;
}

function hex(r: number, g: number, b: number): string {
  const f = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v * 255)))
      .toString(16)
      .padStart(2, "0");
  return `#${f(r)}${f(g)}${f(b)}`;
}

/**
 * Browser-side twin of the exporter's GlyphCanvas: paints engine glyph grids
 * with per-row background and character runs so the interactive app and the
 * shipped GIF/SVG assets share one visual pipeline.
 */
export class WebGlyphPainter {
  readonly fontFamily: string;
  private fontReady: Promise<void>;

  constructor(options: WebGlyphPainterOptions = {}) {
    this.fontFamily = options.fontFamily ?? "JetBrainsMonoWeb";
    this.fontReady = options.fontUrl
      ? loadFont(options.fontUrl, this.fontFamily)
      : Promise.resolve();
  }

  async ready(): Promise<void> {
    await this.fontReady;
  }

  paint(
    ctx: CanvasRenderingContext2D,
    grid: GlyphGrid,
    cellWidth: number,
    cellHeight: number,
  ): void {
    const { width: W, height: H, cells } = grid;
    const fontSize = (cellWidth / 0.6).toFixed(2);
    ctx.textBaseline = "middle";
    ctx.font = `${fontSize}px ${this.fontFamily}, ui-monospace, monospace`;

    const q = (v: number) => Math.round(v * 64) / 64;

    for (let y = 0; y < H; y++) {
      let runStart = 0;
      let runKey = "";
      for (let x = 0; x <= W; x++) {
        const cell = x < W ? cells[y * W + x] : null;
        const key = cell
          ? `${q(cell.bg.r)},${q(cell.bg.g)},${q(cell.bg.b)}`
          : "end";
        if (key !== runKey) {
          if (runKey !== "end" && x > runStart) {
            const [r, g, b] = runKey.split(",").map(Number);
            ctx.fillStyle = hex(r, g, b);
            ctx.fillRect(
              runStart * cellWidth,
              y * cellHeight,
              (x - runStart) * cellWidth,
              cellHeight,
            );
          }
          runStart = x;
          runKey = key;
        }
      }

      let charStart = 0;
      runKey = "";
      for (let x = 0; x <= W; x++) {
        const cell = x < W ? cells[y * W + x] : null;
        const key = cell
          ? `${cell.char}|${q(cell.color.r)},${q(cell.color.g)},${q(cell.color.b)}`
          : "end";
        if (key !== runKey) {
          if (runKey !== "end" && x > charStart) {
            const sep = runKey.indexOf("|");
            const char = runKey.slice(0, sep);
            const [r, g, b] = runKey.slice(sep + 1).split(",").map(Number);
            ctx.fillStyle = hex(r, g, b);
            ctx.fillText(
              char.repeat(x - charStart),
              charStart * cellWidth,
              y * cellHeight + cellHeight * 0.54,
            );
          }
          charStart = x;
          runKey = key;
        }
      }
    }
  }
}

async function loadFont(url: string, family: string): Promise<void> {
  const face = new FontFace(family, `url(${url})`);
  await face.load();
  document.fonts.add(face);
}
