import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { validateProfileArt } from "../validate-svg.mjs";

test("all profile environments are valid animated text-based SVGs", async () => {
  const reports = await validateProfileArt();
  assert.equal(Object.keys(reports).length, 5);
  for (const [file, report] of Object.entries(reports)) {
    assert.equal(report.valid, true, file + ": " + JSON.stringify(report.checks));
    assert.ok(report.bytes > 1000, file + " unexpectedly small");
  }
});

test("nature environment is a full engine-rendered glyph grid", async () => {
  const svg = await readFile(new URL("../../nature-ascii.svg", import.meta.url), "utf8");
  const rows = (svg.match(/data-cells="128"/g) || []).length;
  assert.ok(rows >= 50, "expected >= 50 glyph rows, got " + rows);
  const palette = (svg.match(/\.c\d+\{fill:/g) || []).length;
  assert.ok(palette >= 8, "expected a rich fill palette, got " + palette);
  assert.ok(svg.includes("THE LIVING WILD"), "missing nature scene title");
});

test("deep field is a full engine-rendered glyph grid", async () => {
  const svg = await readFile(new URL("../../space-ascii.svg", import.meta.url), "utf8");
  const rows = (svg.match(/data-cells="128"/g) || []).length;
  assert.ok(rows >= 50, "expected >= 50 glyph rows, got " + rows);
  const palette = (svg.match(/\.c\d+\{fill:/g) || []).length;
  assert.ok(palette >= 8, "expected a rich fill palette, got " + palette);
  assert.ok(svg.includes("BEYOND THE VOID"), "missing space scene title");
});

test("world environment is a full engine-rendered glyph grid", async () => {
  const svg = await readFile(new URL("../../world-ascii.svg", import.meta.url), "utf8");
  const rows = (svg.match(/data-cells="128"/g) || []).length;
  assert.ok(rows >= 50, "expected >= 50 glyph rows, got " + rows);
  const palette = (svg.match(/\.c\d+\{fill:/g) || []).length;
  assert.ok(palette >= 8, "expected a rich fill palette, got " + palette);
  assert.ok(svg.includes("THE WORLD IN OUR HANDS"), "missing world scene title");
});

test("peacock environment is a full engine-rendered glyph grid", async () => {
  const svg = await readFile(new URL("../../peacock-ascii.svg", import.meta.url), "utf8");
  const rows = (svg.match(/data-cells="128"/g) || []).length;
  assert.ok(rows >= 50, "expected >= 50 glyph rows, got " + rows);
  const palette = (svg.match(/\.c\d+\{fill:/g) || []).length;
  assert.ok(palette >= 8, "expected a rich fill palette, got " + palette);
  assert.ok(svg.includes("THE COSMIC PEACOCK"), "missing peacock scene title");
});

test("neon district includes architecture, signage and transit detail", async () => {
  const svg = await readFile(new URL("../../cyber-city-ascii.svg", import.meta.url), "utf8");
  for (const marker of ["NEON DISTRICT","SYNTH DISTRICT","AUTONOMOUS TRANSIT","windows-extra","EXPRESSWAY"]) assert.ok(svg.includes(marker), "Missing city layer: " + marker);
});
