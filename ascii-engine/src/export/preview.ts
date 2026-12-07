import { writeFileSync } from "node:fs";
import { FrameRenderer } from "../core/renderer.js";
import { createScenes, getScene } from "../scenes/index.js";
import { GlyphCanvas } from "./glyphs.js";
import type { SceneSample } from "../core/types.js";
import { createCanvas } from "@napi-rs/canvas";

/**
 * Renders preview stills.
 *   tsx src/export/preview.ts <scene|all> <t,t,...> <outPrefix> [--raw] [ss]
 * Default output is the actual glyph rendering (what GIF/SVG export shows);
 * --raw renders the pre-glyph colour buffer for composition work.
 */
const args = process.argv.slice(2);
const sceneId = args[0] ?? "nature";
const times = (args[1] ?? "0").split(",").map(Number);
const outPrefix = args[2] ?? "preview";
const raw = args.includes("--raw");
const ssArg = args[args.indexOf("--raw") + 1];
const ss = raw ? Number(ssArg ?? 3) : 3;

if (raw) {
  const scene = getScene(sceneId);
  const W = 384;
  const H = 288;
  const cell = 1 / ss;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");
  const img = ctx.createImageData(W, H);
  const sample: SceneSample = { color: { r: 0, g: 0, b: 0 }, material: 0 };
  const c = { r: 0, g: 0, b: 0 };
  for (const t of times) {
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        let r = 0, g = 0, b = 0;
        for (let sy = 0; sy < ss; sy++) {
          for (let sx = 0; sx < ss; sx++) {
            scene.sample((x + (sx + 0.5) * cell) / W, (y + (sy + 0.5) * cell) / H, t, sample);
            r += sample.color.r; g += sample.color.g; b += sample.color.b;
          }
        }
        c.r = r / (ss * ss); c.g = g / (ss * ss); c.b = b / (ss * ss);
        const tm = (v: number) => Math.pow(Math.min(1, v * 1.25), 1 / 2.2);
        const i = (y * W + x) * 4;
        img.data[i] = tm(c.r) * 255;
        img.data[i + 1] = tm(c.g) * 255;
        img.data[i + 2] = tm(c.b) * 255;
        img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    const file = `${outPrefix}-${sceneId}-raw-t${t}.png`;
    writeFileSync(file, canvas.toBuffer("image/png"));
    console.log("wrote", file);
  }
} else {
  for (const scene of sceneId === "all" ? createScenes() : [getScene(sceneId)]) {
    const renderer = new FrameRenderer(scene, { gridWidth: 128, gridHeight: 56, supersample: 3 });
    const painter = new GlyphCanvas({ cellWidth: 7, cellHeight: 12 });
    for (const t of times) {
      const grid = renderer.renderFrame(t);
      const canvas = painter.drawFrame(grid);
      const file = `${outPrefix}-${scene.id}-glyph-t${t}.png`;
      writeFileSync(file, canvas.toBuffer("image/png"));
      console.log("wrote", file, `${canvas.width}x${canvas.height}`);
    }
  }
}
