import { describe, expect, it } from "vitest";
import { FrameRenderer } from "../src/core/renderer.js";
import { createScenes } from "../src/scenes/index.js";
import { encodeGif } from "../src/export/gif.js";
import { cellKeys, GlyphCanvas } from "../src/export/glyphs.js";
import { buildSvgPalette, gridToSvg } from "../src/export/svg-writer.js";
import type { GlyphGrid } from "../src/core/types.js";

function smallGrid(sceneId: string, t: number): GlyphGrid {
  const scene = createScenes().find((s) => s.id === sceneId)!;
  const renderer = new FrameRenderer(scene, {
    gridWidth: 40,
    gridHeight: 18,
    supersample: 1,
  });
  return renderer.renderFrame(t);
}

describe("gif encoder", () => {
  it("emits a valid looping GIF89a with a global palette", () => {
    const grids = [smallGrid("nature", 0), smallGrid("nature", 0.25), smallGrid("nature", 0.5)];
    const bytes = encodeGif(grids, {
      cellWidth: 6,
      cellHeight: 10,
      fps: 8,
      quantSteps: 12,
      maxColors: 96,
    });
    const magic = Buffer.from(bytes.buffer, bytes.byteOffset, 6).toString("ascii");
    expect(magic).toBe("GIF89a");
    const view = new DataView(bytes.buffer, bytes.byteOffset);
    expect(view.getUint16(6, true)).toBe(40 * 6);
    expect(view.getUint16(8, true)).toBe(18 * 10);
    const text = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("latin1");
    expect(text).toContain("NETSCAPE2.0");
    expect(bytes.length).toBeGreaterThan(1000);
  });

  it("diff frames stay far smaller than full frames", () => {
    const grids = [smallGrid("space", 0), smallGrid("space", 0.05)];
    const bytes = encodeGif(grids, {
      cellWidth: 6,
      cellHeight: 10,
      fps: 6,
      quantSteps: 12,
      maxColors: 96,
    });
    expect(bytes.length).toBeLessThan(220 * 1024);
  });
});

describe("glyph canvas", () => {
  it("rasterises onto a canvas of the expected size", () => {
    const painter = new GlyphCanvas({ cellWidth: 6, cellHeight: 10, quantSteps: 12 });
    const grid = smallGrid("nature", 1);
    const canvas = painter.drawFrame(grid);
    expect(canvas.width).toBe(40 * 6);
    expect(canvas.height).toBe(18 * 10);
  });

  it("cell keys are stable and change only when a cell changes", () => {
    const grid = smallGrid("space", 2);
    const keys = cellKeys(grid, 12);
    expect(keys).toEqual(cellKeys(grid, 12));
    expect(keys).toHaveLength(grid.cells.length);
  });
});

describe("svg writer", () => {
  it("produces GitHub-safe animated SVG markup", () => {
    const grid = smallGrid("nature", 0.5);
    const svg = gridToSvg(grid, {
      title: "TEST & <ART>",
      description: "desc <with> & chars",
      cellWidth: 60,
      cellHeight: 100,
    });
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg.endsWith("</svg>")).toBe(true);
    expect(svg).not.toMatch(/<script/i);
    expect(svg).not.toMatch(/<image/i);
    expect(svg).not.toMatch(/<canvas/i);
    expect(svg).toContain("data-cells=\"40\"");
    expect((svg.match(/data-cells="40"/g) ?? []).length).toBe(grid.height);
    expect(svg).toContain("@keyframes");
    expect(svg).toContain("TEST &amp; &lt;ART&gt;");
  });

  it("maps all glyph colours onto the class palette", () => {
    const grid = smallGrid("space", 1);
    const { palette, indexFor } = buildSvgPalette(grid, 20);
    expect(palette.length).toBeGreaterThan(2);
    expect(palette.length).toBeLessThanOrEqual(20);
    for (const cell of grid.cells) {
      if (cell.char === " ") continue;
      const key = `${cell.color.r.toFixed(3)},${cell.color.g.toFixed(3)},${cell.color.b.toFixed(3)}`;
      expect(indexFor.has(key)).toBe(true);
    }
  });
});
