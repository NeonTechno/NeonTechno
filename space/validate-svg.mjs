import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve, dirname, join } from "node:path";

export async function validateProfileArt() {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const files = ["nature-ascii.svg", "space-ascii.svg", "cyber-city-ascii.svg", "world-ascii.svg", "peacock-ascii.svg"];
  const reports = {};
  for (const file of files) {
    const svg = await readFile(join(root, file), "utf8");
    const checks = {
      svgRoot: /^<svg\b/.test(svg),
      svgClosed: /<\/svg>\s*$/.test(svg),
      hasTextGlyphs: /<text[ >]/.test(svg),
      hasAnimation: /animation|<animate/i.test(svg),
      noRasterImage: !/<image\b/i.test(svg),
      noCanvasOrScript: !/<(canvas|script)\b/i.test(svg)
    };
    if (file === "nature-ascii.svg") {
      // Engine-generated twilight valley: one <text> row per glyph row,
      // a rich fill palette and the scene title.
      checks.fullGlyphGrid = (svg.match(/data-cells="128"/g) || []).length >= 50;
      checks.richPalette = (svg.match(/\.c\d+\{fill:/g) || []).length >= 8;
      checks.sceneTitle = /THE LIVING WILD/.test(svg);
    }
    if (file === "space-ascii.svg") {
      checks.fullGlyphGrid = (svg.match(/data-cells="128"/g) || []).length >= 50;
      checks.richPalette = (svg.match(/\.c\d+\{fill:/g) || []).length >= 8;
      checks.sceneTitle = /BEYOND THE VOID/.test(svg);
    }
    if (file === "cyber-city-ascii.svg") {
      checks.cityLayers = /NEON DISTRICT/.test(svg) && /AUTONOMOUS TRANSIT/.test(svg) && /windows-extra/.test(svg);
    }
    if (file === "world-ascii.svg") {
      // Engine-generated hands-and-globe artwork: 56 glyph rows of 128 cells,
      // a rich fill palette and the scene title.
      checks.fullGlyphGrid = (svg.match(/data-cells="128"/g) || []).length >= 50;
      checks.richPalette = (svg.match(/\.c\d+\{fill:/g) || []).length >= 8;
      checks.sceneTitle = /WORLD IN OUR HANDS/.test(svg);
    }
    if (file === "peacock-ascii.svg") {
      // Engine-generated peacock artwork: 64 glyph rows of 144 cells (denser
      // grid so the head and feather eyes stay legible), rich palette, title.
      checks.fullGlyphGrid = (svg.match(/data-cells="144"/g) || []).length >= 60;
      checks.richPalette = (svg.match(/\.c\d+\{fill:/g) || []).length >= 8;
      checks.sceneTitle = /COSMIC PEACOCK/.test(svg);
    }
    reports[file] = {valid:Object.values(checks).every(Boolean),checks,bytes:Buffer.byteLength(svg)};
  }
  return reports;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  validateProfileArt().then(reports => {
    for (const [file,report] of Object.entries(reports)) {
      if (!report.valid) throw new Error(file + " validation failed: " + JSON.stringify(report.checks));
      console.log("SVG valid:",file,report.bytes,"bytes");
    }
  }).catch(error => { console.error(error); process.exitCode = 1; });
}
