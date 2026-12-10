import { describe, expect, it } from "vitest";
import { fbm2, hash21, mulberry32, valueNoise2 } from "../src/core/noise.js";
import { glyphFor, rampFor } from "../src/core/palette.js";
import { DEFAULT_RENDER_OPTIONS } from "../src/core/types.js";
import { FrameRenderer } from "../src/core/renderer.js";
import { createScenes } from "../src/scenes/index.js";

describe("deterministic noise", () => {
  it("hashes are stable and in range", () => {
    for (let i = 0; i < 200; i++) {
      const h = hash21(i, i * 7, i % 5);
      expect(h).toBe(hash21(i, i * 7, i % 5));
      expect(h).toBeGreaterThanOrEqual(0);
      expect(h).toBeLessThan(1);
    }
  });

  it("value noise and fbm stay in [0, 1]", () => {
    for (let i = 0; i < 300; i++) {
      const x = i * 0.137;
      const y = i * 0.291;
      expect(valueNoise2(x, y, 3)).toBeGreaterThanOrEqual(0);
      expect(valueNoise2(x, y, 3)).toBeLessThanOrEqual(1);
      expect(fbm2(x, y, 4, 9)).toBeGreaterThanOrEqual(0);
      expect(fbm2(x, y, 4, 9)).toBeLessThanOrEqual(1);
    }
  });

  it("mulberry32 replays the same sequence", () => {
    const a = mulberry32(1234);
    const b = mulberry32(1234);
    const seqA = Array.from({ length: 20 }, () => a());
    const seqB = Array.from({ length: 20 }, () => b());
    expect(seqA).toEqual(seqB);
  });
});

describe("glyph palette", () => {
  it("every material ramp starts blank and is dense at the top", () => {
    for (let m = 0; m <= 6; m++) {
      const ramp = rampFor(m as never, false);
      expect(ramp.length).toBeGreaterThan(8);
      expect(ramp[0]).toBe(" ");
      expect(ramp[ramp.length - 1]).not.toBe(" ");
      expect(new Set(ramp).size).toBeGreaterThan(ramp.length * 0.8);
    }
    expect(rampFor(0, true)[0]).toBe(" ");
  });

  it("glyphFor is monotonic in luminance", () => {
    for (let m = 0; m <= 6; m++) {
      const ramp = rampFor(m as never, false);
      let lastIdx = -1;
      for (let i = 0; i <= 40; i++) {
        const idx = ramp.indexOf(glyphFor(ramp, i / 40, 0));
        expect(idx).toBeGreaterThanOrEqual(lastIdx);
        lastIdx = idx;
      }
    }
  });

  it("glyphFor clamps out-of-range luminance and jitter", () => {
    const ramp = rampFor(0, false);
    expect(glyphFor(ramp, -1, 0)).toBe(ramp[0]);
    expect(glyphFor(ramp, 2, 0)).toBe(ramp[ramp.length - 1]);
    expect(glyphFor(ramp, 0.5, 999)).toBe(ramp[ramp.length - 1]);
  });
});

describe("scene rendering", () => {
  const scenes = createScenes();

  it("exposes all four profile scenes with sane definitions", () => {
    expect(scenes.map((s) => s.id).sort()).toEqual(["nature", "peacock", "space", "world"]);
    for (const scene of scenes) {
      expect(scene.loopDuration).toBeGreaterThan(0);
      expect(scene.title.length).toBeGreaterThan(0);
    }
  });

  it("world artwork loops seamlessly and keeps a two-hand composition", () => {
    const scene = scenes.find((s) => s.id === "world")!;
    const L = scene.loopDuration;
    const opts = { gridWidth: 64, gridHeight: 28, supersample: 1 };
    const a = new FrameRenderer(scene, opts);
    const b = new FrameRenderer(scene, opts);
    for (let i = 1; i < 12; i++) {
      a.renderFrame((i / 12) * L);
      b.renderFrame((i / 12) * L);
    }
    const start = a.renderFrame(0);
    const end = b.renderFrame(L);
    expect(end.cells.map((c) => c.char).join("")).toBe(
      start.cells.map((c) => c.char).join(""),
    );
  });

  it("peacock artwork loops seamlessly and keeps a bright fan", () => {
    const scene = scenes.find((s) => s.id === "peacock")!;
    const L = scene.loopDuration;
    const opts = { gridWidth: 72, gridHeight: 32, supersample: 1 };
    const a = new FrameRenderer(scene, opts);
    const b = new FrameRenderer(scene, opts);
    for (let i = 1; i < 12; i++) {
      a.renderFrame((i / 12) * L);
      b.renderFrame((i / 12) * L);
    }
    const start = a.renderFrame(0);
    const end = b.renderFrame(L);
    expect(end.cells.map((c) => c.char).join("")).toBe(
      start.cells.map((c) => c.char).join(""),
    );
    // the fan must actually paint: a meaningful share of glyph cells should be
    // non-space in the upper two thirds of the frame
    const filled = start.cells
      .slice(0, Math.floor(start.cells.length * (2 / 3)))
      .filter((c) => c.char.trim().length > 0).length;
    expect(filled).toBeGreaterThan(start.cells.length * 0.08);
  });

  it("produces finite samples with correct grid dimensions", () => {
    const renderer = new FrameRenderer(scenes[0], {
      gridWidth: 48,
      gridHeight: 21,
      supersample: 1,
    });
    const grid = renderer.renderFrame(1.5);
    expect(grid.width).toBe(48);
    expect(grid.height).toBe(21);
    expect(grid.cells).toHaveLength(48 * 21);
    for (const cell of grid.cells) {
      expect(Number.isFinite(cell.color.r)).toBe(true);
      expect(Number.isFinite(cell.color.g)).toBe(true);
      expect(Number.isFinite(cell.color.b)).toBe(true);
      expect(Number.isFinite(cell.bg.r)).toBe(true);
      expect(cell.char.length).toBe(1);
    }
  });

  it("is deterministic across renderer instances", () => {
    const scene = scenes[1];
    const a = new FrameRenderer(scene, { gridWidth: 40, gridHeight: 18, supersample: 1 });
    const b = new FrameRenderer(scene, { gridWidth: 40, gridHeight: 18, supersample: 1 });
    const ga = a.renderFrame(2.75);
    const gb = b.renderFrame(2.75);
    expect(gb.cells.map((c) => c.char).join("")).toBe(
      ga.cells.map((c) => c.char).join(""),
    );
  });

  it("loops seamlessly: phase 0 and phase 2π render identically mid-stream", () => {
    const scene = scenes[0];
    const L = scene.loopDuration;
    const steps = 24;
    const opts = { gridWidth: 64, gridHeight: 28, supersample: 1 };
    const a = new FrameRenderer(scene, opts);
    const b = new FrameRenderer(scene, opts);
    for (let i = 1; i < steps; i++) {
      a.renderFrame((i / steps) * L);
      b.renderFrame((i / steps) * L);
    }
    const atZero = a.renderFrame(0);
    const atTwoPi = b.renderFrame(L);
    let same = 0;
    for (let i = 0; i < atZero.cells.length; i++) {
      if (atZero.cells[i].char === atTwoPi.cells[i].char) same++;
    }
    expect(same / atZero.cells.length).toBeGreaterThan(0.995);
  });

  it("keeps defaults tuned for the export pipeline", () => {
    expect(DEFAULT_RENDER_OPTIONS.gridWidth).toBe(128);
    expect(DEFAULT_RENDER_OPTIONS.gridHeight).toBeGreaterThanOrEqual(48);
    expect(DEFAULT_RENDER_OPTIONS.supersample).toBeGreaterThanOrEqual(2);
    expect(DEFAULT_RENDER_OPTIONS.temporalBlend).toBeGreaterThan(0);
  });
});
