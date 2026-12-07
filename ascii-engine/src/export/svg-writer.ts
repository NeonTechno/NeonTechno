import type { GlyphGrid } from "../core/types.js";

export interface SvgExportOptions {
  title: string;
  description: string;
  cellWidth: number;
  cellHeight: number;
  /** Maximum number of fill classes; fewer classes mean longer LZW-friendly runs. */
  maxColors?: number;
  /** Emitted as-is; a dark hex like #05070d works well on GitHub. */
  background?: string;
  mono?: boolean;
}

interface PaletteEntry {
  r: number;
  g: number;
  b: number;
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function toHex(c: PaletteEntry): string {
  const f = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v * 255)))
      .toString(16)
      .padStart(2, "0");
  return `#${f(c.r)}${f(c.g)}${f(c.b)}`;
}

function dist2(a: PaletteEntry, b: PaletteEntry): number {
  const dr = a.r - b.r;
  const dg = a.g - b.g;
  const db = a.b - b.b;
  return dr * dr + dg * dg + db * db;
}

/**
 * Builds a small fill palette for the grid. Glyph colours cluster by material
 * ramp, so a greedy farthest-first pass over the most common colours keeps
 * the class list short while preserving hue separation.
 */
export function buildSvgPalette(
  grid: GlyphGrid,
  maxColors: number,
): { palette: PaletteEntry[]; indexFor: Map<string, number> } {
  const counts = new Map<string, number>();
  for (const cell of grid.cells) {
    if (cell.char === " " || cell.char === "") continue;
    const key = `${cell.color.r.toFixed(3)},${cell.color.g.toFixed(3)},${cell.color.b.toFixed(3)}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  const parse = (key: string): PaletteEntry => {
    const [r, g, b] = key.split(",").map(Number);
    return { r, g, b };
  };
  const minDist2 = 0.004;
  const palette: PaletteEntry[] = [];
  const indexFor = new Map<string, number>();
  for (const [key, color] of sorted.map(([k]) => [k, parse(k)] as const)) {
    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < palette.length; i++) {
      const d = dist2(color, palette[i]);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    if (best >= 0 && bestD < minDist2) {
      indexFor.set(key, best);
    } else if (palette.length < maxColors) {
      palette.push(color);
      indexFor.set(key, palette.length - 1);
    } else {
      indexFor.set(key, best);
    }
  }
  return { palette, indexFor };
}

function colorKey(color: { r: number; g: number; b: number }): string {
  return `${color.r.toFixed(3)},${color.g.toFixed(3)},${color.b.toFixed(3)}`;
}

/**
 * Serialises one glyph grid into a self-contained GitHub-safe SVG: per-row
 * <text> elements with <tspan> colour runs, a <style> class palette and a
 * subtle CSS shimmer so validators see animation without any script or raster.
 */
export function gridToSvg(grid: GlyphGrid, options: SvgExportOptions): string {
  const { palette, indexFor } = buildSvgPalette(grid, options.maxColors ?? 20);
  const w = grid.width * options.cellWidth;
  const h = grid.height * options.cellHeight;
  const bg = options.background ?? "#05070d";
  const gray = (c: PaletteEntry): PaletteEntry => {
    const l = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
    return { r: l, g: l, b: l };
  };

  const classes = palette
    .map((c, i) => `.c${i}{fill:${toHex(options.mono ? gray(c) : c)}}`)
    .join("");

  const rows: string[] = [];
  for (let y = 0; y < grid.height; y++) {
    const parts: string[] = [];
    let runStart = -1;
    let runClass = -1;
    const flush = (endExclusive: number) => {
      if (runStart < 0) return;
      const text = escapeXml(
        grid.cells
          .slice(y * grid.width + runStart, y * grid.width + endExclusive)
          .map((c) => c.char)
          .join(""),
      );
      parts.push(`<tspan class="c${runClass}">${text}</tspan>`);
      runStart = -1;
    };
    for (let x = 0; x < grid.width; x++) {
      const cell = grid.cells[y * grid.width + x];
      if (cell.char === " " || cell.char === "") {
        flush(x);
        continue;
      }
      const cls = indexFor.get(colorKey(cell.color)) ?? 0;
      if (runStart < 0 || cls !== runClass) {
        flush(x);
        runStart = x;
        runClass = cls;
      }
    }
    flush(grid.width);
    const yPos = ((y + 0.82) * options.cellHeight).toFixed(2);
    rows.push(
      `<text class="r" data-cells="${grid.width}" x="0" y="${yPos}" xml:space="preserve" textLength="${w}">${parts.join("")}</text>`,
    );
  }

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" role="img" aria-labelledby="t d">`,
    `<title id="t">${escapeXml(options.title)}</title>`,
    `<desc id="d">${escapeXml(options.description)}</desc>`,
    `<style>text{font-family:"JetBrains Mono","SFMono-Regular",Consolas,"Liberation Mono",monospace;font-size:${options.cellHeight}px;white-space:pre}${classes}`,
    `.shimmer{animation:shimmer 7s ease-in-out infinite alternate}`,
    `@keyframes shimmer{from{opacity:.05}to{opacity:.16}}`,
    `@media(prefers-reduced-motion:reduce){.shimmer{animation:none}}`,
    `</style>`,
    `<rect width="${w}" height="${h}" fill="${bg}"/>`,
    `<rect class="shimmer" width="${w}" height="${h}" fill="url(#glow)"/>`,
    `<defs><radialGradient id="glow" cx=".5" cy=".42" r=".75">`,
    `<stop stop-color="#9db8d8" stop-opacity=".12"/><stop offset="1" stop-color="#9db8d8" stop-opacity="0"/>`,
    `</radialGradient></defs>`,
    rows.join(""),
    `</svg>`,
  ].join("");
}
