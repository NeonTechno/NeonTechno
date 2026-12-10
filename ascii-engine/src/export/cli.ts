import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FrameRenderer } from "../core/renderer.js";
import { createScenes } from "../scenes/index.js";
import { GlyphCanvas } from "./glyphs.js";
import { encodeGif, writeGif } from "./gif.js";
import { gridToSvg } from "./svg-writer.js";

interface CliArgs {
  supersample: number;
  quantSteps: number;
  maxColors: number;
  outDir: string;
  mono: boolean;
  scenes: string[];
  /** Explicit CLI overrides; unset values fall back to per-scene presets. */
  grid?: string;
  cell?: string;
  fps?: number;
}

/**
 * Per-scene export presets. Each scene gets the grid resolution, cell aspect
 * and frame rate that suit its composition (e.g. the peacock needs a taller,
 * denser grid so the head and feather eyes stay legible; the hands read best
 * on a wider cell).
 */
const SCENE_PRESETS: Record<string, { grid: string; cell: string; fps: number }> = {
  world: { grid: "128x56", cell: "6x10", fps: 8 },
  nature: { grid: "128x56", cell: "7x12", fps: 8 },
  peacock: { grid: "144x64", cell: "5x9", fps: 6 },
  space: { grid: "128x56", cell: "7x12", fps: 8 },
};

function parseArgs(argv: string[]): CliArgs {
  const get = (flag: string): string | undefined => {
    const i = argv.indexOf(flag);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const sceneArg = get("--scenes") ?? "all";
  const all = Object.keys(SCENE_PRESETS);
  return {
    supersample: Number(get("--ss") ?? 3),
    quantSteps: Number(get("--quant") ?? 64),
    maxColors: Number(get("--colors") ?? 255),
    outDir: get("--out") ?? "../../assets",
    mono: argv.includes("--mono"),
    scenes: sceneArg === "all" ? all : sceneArg.split(","),
    grid: get("--grid"),
    cell: get("--cell"),
    fps: get("--fps") ? Number(get("--fps")) : undefined,
  };
}

const args = parseArgs(process.argv.slice(2));
mkdirSync(args.outDir, { recursive: true });

for (const id of args.scenes) {
  const scene = createScenes().find((s) => s.id === id);
  if (!scene) {
    console.error(`unknown scene: ${id}`);
    process.exit(1);
  }
  const preset = SCENE_PRESETS[id] ?? { grid: "128x56", cell: "7x12", fps: 8 };
  const grid = (args.grid ?? preset.grid).split("x").map(Number);
  const cell = (args.cell ?? preset.cell).split("x").map(Number);
  const gridWidth = grid[0];
  const gridHeight = grid[1];
  const cellWidth = cell[0];
  const cellHeight = cell[1];
  const fps = args.fps ?? preset.fps;
  const painter = new GlyphCanvas({
    cellWidth,
    cellHeight,
  });
  const frameCount = Math.round(scene.loopDuration * fps);
  const started = Date.now();
  const renderer = new FrameRenderer(scene, {
    gridWidth,
    gridHeight,
    supersample: args.supersample,
    mono: args.mono,
  });
  const grids = [];
  for (let i = 0; i < frameCount; i++) {
    grids.push(renderer.renderFrame((i / frameCount) * scene.loopDuration));
  }
  const renderMs = Date.now() - started;

  const gifBytes = encodeGif(grids, {
    cellWidth,
    cellHeight,
    fps,
    quantSteps: args.quantSteps,
    maxColors: args.maxColors,
  });
  const gifPath = join(args.outDir, `${id}-ascii.gif`);
  writeGif(gifPath, gifBytes);

  const posterGrid = grids[Math.floor(grids.length * 0.25)];
  const poster = painter.drawFrame(posterGrid);
  const posterPath = join(args.outDir, `${id}-ascii-poster.png`);
  writeFileSync(posterPath, poster.toBuffer("image/png"));

  const svgGrid = grids[Math.floor(grids.length * 0.1)];
  const svg = gridToSvg(svgGrid, {
    title: `${scene.title} — animated ASCII artwork`,
    description: scene.description,
    cellWidth: cellWidth * 10,
    cellHeight: cellHeight * 10,
    background: "#05070d",
    mono: args.mono,
  });
  const svgPath = join(args.outDir, `${id}-ascii.svg`);
  writeFileSync(svgPath, svg);

  const kb = (n: number) => `${(n / 1024).toFixed(0)}KB`;
  console.log(
    `${scene.id}: ${frameCount} frames @ ${fps}fps, ` +
      `${gridWidth}x${gridHeight} grid, render ${renderMs}ms | ` +
      `gif ${kb(gifBytes.length)} (${gifPath}) | poster ${kb(poster.toBuffer("image/png").length)} | svg ${kb(Buffer.byteLength(svg))}`,
  );
}
