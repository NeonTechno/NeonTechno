import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FrameRenderer } from "../core/renderer.js";
import { createScenes } from "../scenes/index.js";
import { GlyphCanvas } from "./glyphs.js";
import { encodeGif, writeGif } from "./gif.js";
import { gridToSvg } from "./svg-writer.js";

interface CliArgs {
  gridWidth: number;
  gridHeight: number;
  supersample: number;
  fps: number;
  cellWidth: number;
  cellHeight: number;
  quantSteps: number;
  maxColors: number;
  outDir: string;
  mono: boolean;
  scenes: string[];
}

function parseArgs(argv: string[]): CliArgs {
  const get = (flag: string): string | undefined => {
    const i = argv.indexOf(flag);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const grid = (get("--grid") ?? "128x56").split("x").map(Number);
  const cell = (get("--cell") ?? "7x12").split("x").map(Number);
  const sceneArg = get("--scenes") ?? "all";
  const all = ["nature", "space", "world", "peacock"];
  return {
    gridWidth: grid[0],
    gridHeight: grid[1],
    supersample: Number(get("--ss") ?? 3),
    fps: Number(get("--fps") ?? 10),
    cellWidth: cell[0],
    cellHeight: cell[1],
    quantSteps: Number(get("--quant") ?? 64),
    maxColors: Number(get("--colors") ?? 255),
    outDir: get("--out") ?? "../../assets",
    mono: argv.includes("--mono"),
    scenes: sceneArg === "all" ? all : sceneArg.split(","),
  };
}

const args = parseArgs(process.argv.slice(2));
mkdirSync(args.outDir, { recursive: true });
const painter = new GlyphCanvas({
  cellWidth: args.cellWidth,
  cellHeight: args.cellHeight,
});

for (const id of args.scenes) {
  const scene = createScenes().find((s) => s.id === id);
  if (!scene) {
    console.error(`unknown scene: ${id}`);
    process.exit(1);
  }
  const frameCount = Math.round(scene.loopDuration * args.fps);
  const started = Date.now();
  const renderer = new FrameRenderer(scene, {
    gridWidth: args.gridWidth,
    gridHeight: args.gridHeight,
    supersample: args.supersample,
    mono: args.mono,
  });
  const grids = [];
  for (let i = 0; i < frameCount; i++) {
    grids.push(renderer.renderFrame((i / frameCount) * scene.loopDuration));
  }
  const renderMs = Date.now() - started;

  const gifBytes = encodeGif(grids, {
    cellWidth: args.cellWidth,
    cellHeight: args.cellHeight,
    fps: args.fps,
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
    cellWidth: args.cellWidth * 10,
    cellHeight: args.cellHeight * 10,
    background: "#05070d",
    mono: args.mono,
  });
  const svgPath = join(args.outDir, `${id}-ascii.svg`);
  writeFileSync(svgPath, svg);

  const kb = (n: number) => `${(n / 1024).toFixed(0)}KB`;
  console.log(
    `${scene.id}: ${frameCount} frames @ ${args.fps}fps, ` +
      `${args.gridWidth}x${args.gridHeight} grid, render ${renderMs}ms | ` +
      `gif ${kb(gifBytes.length)} (${gifPath}) | poster ${kb(poster.toBuffer("image/png").length)} | svg ${kb(Buffer.byteLength(svg))}`,
  );
}
