# ASCII Render Engine

A deterministic, procedural ASCII animation engine in TypeScript. It renders
cinematic animated scenes as glyph grids and exports them as the README-ready
GIF/SVG assets in this repository — and it powers the interactive browser
renderer from the same code.

```
SceneDefinition (procedural, periodic in loopDuration)
        │  sample(u, v, t) → colour + material
        ▼
FrameRenderer ── supersample ▸ temporal blend ▸ tonemap ▸ dither ▸ glyph ramp ▸ hysteresis
        │  GlyphGrid (char + colour + background per cell)
        ├──────────────▶ WebGlyphPainter  ── Canvas2D, interactive app
        └── Node export ▸ GlyphCanvas ─┬─ GIF (gifenc, diff frames)
                                       ├─ SVG (per-row <text>, class palette)
                                       └─ PNG posters
```

## Scenes

| Scene | Loop | Grid | What is inside |
| --- | --- | --- | --- |
| `nature` — THE LIVING WILD | 12 s | 128 × 56 | Layered lunar ridges, pine silhouettes, moonlit waterfall with scrolling flow texture, reflective pool (recursive reflection, ripple rings, foam, moon glint), drifting clouds and fog, two aurora curtains, 42 deterministic fireflies, one meteor per loop |
| `space` — BEYOND THE VOID | 14 s | 128 × 56 | Banded gas giant with storm spot, ringed planet with Cassini gaps and planet shadow, three domain-warped nebulae, three star layers with twinkle subset, orbiting moon with occlusion, galactic dust band, cosmic dust motes, one comet pass per loop |
| `world` — THE WORLD IN OUR HANDS | 16 s | 128 × 56 | Procedural Earth (fbm continents, polar ice, drifting cloud layer, ocean specular, night-side city lights) cradled by two bezier-built hands (individual fingers, joints, nails, ink outlines, Earth bounce light), pulsing atmosphere, orbiting motes, twinkling stars, golden ornamental frame |
| `peacock` — THE COSMIC PEACOCK | 12 s | 128 × 56 | 38-feather two-layer fan (19 front + 19 back) with per-feather ocelli (dark core, sapphire, bronze-gold, emerald rings, cyan glint, dark corona), barb chevrons, travelling gold shimmer, iridescent body/neck/head with crest tufts, legs on a bark-textured branch, floating dust motes |

Every time term is **periodic in `loopDuration`**: oscillations use
`sin(ph·k)` with integer `k`, and scrolling textures sample a **noise
cylinder** (`fbm3(cos(a·2π), sin(a·2π), …)`) so a texture can scroll forever
and still return to its start. This is what makes the exports loop seamlessly.

## Rendering pipeline (`src/core`)

1. **Supersampled sampling** — each glyph cell averages an S×S block of
   `scene.sample(u, v, t)`; the highest-luminance sub-sample decides the
   material so thin bright features (stars, waterfall lip) survive.
2. **Temporal blend** — continuous colours are blended with the previous
   frame (default 0.3) *before* quantisation, which suppresses flicker
   without smearing motion.
3. **Grading** — vignette ▸ ACES-inspired tonemap ▸ contrast ▸ saturation ▸
   gamma. Defaults: exposure 1.25, gamma 0.52, contrast 1.06, saturation 1.15.
4. **Glyph selection** — per-material character ramps (water, foliage, rock,
   sky, nebula, emissive), ordered dark→bright, e.g. the generic ramp
   `" .':;irsXA253hMHGS#9B&@"`. A static Bayer 4×4 dither adds ±0.35 ramp
   steps of texture, and glyph **hysteresis** (±1 index, 0.05 threshold)
   stops characters flickering between similar densities.
5. **Cell background** — a colour glow floor (`0.14 + lum²·0.2`) tints each
   cell so dark regions still carry scene colour.

## Export pipeline (`src/export`)

`npm run export -- --scenes all --fps 8 --quant 12 --colors 96 --cell 6x10`

* **GIF** (`gif.ts` + `gifenc`): one global palette sampled from ~6 frames
  (temporally stable colour), then **glyph-cell diff frames** — every frame
  after the first only paints cells whose (char, colour, background) key
  changed; unchanged cells are transparent with `dispose = keep`. Static
  regions cost ~nothing per frame. Colours are quantised to `--quant` steps
  per channel so sub-threshold drift does not create diffs, which also
  lengthens LZW runs.
* **SVG** (`svg-writer.ts`): per-row `<text xml:space="preserve"
  textLength=…>` with `<tspan>` colour runs into a ≤20-class fill palette,
  `data-cells` attributes for density validation, plus a CSS-only shimmer
  (no script, no raster, GitHub-safe).
* **PNG posters**: stills for previews/evidence (`assets/previews/`).

Rendering the font: JetBrains Mono (OFL) via
`@expo-google-fonts/jetbrains-mono`, registered from `node_modules` at export
time and bundled as a Vite asset in the browser app. It is not committed.

### Measured results (128×56 grid, ss=3, quant 12, 96 colours, cell 6×10 → 768×560)

| Asset | Frames | Size |
| --- | --- | --- |
| `assets/nature-ascii.gif` | 96 @ 8 fps | 3.3 MB |
| `assets/space-ascii.gif` | 84 @ 6 fps | 4.3 MB |
| `assets/world-ascii.gif` | 128 @ 8 fps | 2.4 MB |
| `assets/peacock-ascii.gif` | 96 @ 8 fps | 3.9 MB |
| `nature-ascii.svg` (static fallback) | — | 80 KB |
| `space-ascii.svg` (static fallback) | — | 114 KB |
| `world-ascii.svg` (static fallback) | — | 54 KB |
| `peacock-ascii.svg` (static fallback) | — | 65 KB |

Frame-diff rates at export settings: nature ≈ 36 % of cells per frame,
space ≈ 50 % (twinkle subset + planet rotation + comet), which the diff-frame
encoder compresses efficiently. The vitest suite asserts GIF header/loop
bytes, SVG safety (no `<script>`/`<image>`), deterministic noise, palette
monotonicity and the seamless-loop property (phase 0 vs phase 2π renders
identically mid-stream).

## Interactive app

`npm run dev` (Vite) → scene switching, pause, colour/monochrome toggle and
three quality presets (96×42 / 128×56 / 160×70). The browser painter mirrors
the exporter's painter, so the interactive view matches the shipped assets.

## Technology decisions

* **Three.js / WebGL — removed.** The engine must be deterministic and run
  headless in CI to produce the README assets; GPU rasterisation adds a
  non-deterministic sampler and a browser-only runtime without improving
  glyph-grid quality. All "3D" (sphere mapping, ring shadows, lighting) is
  done analytically per sample instead.
* **`@sister.software/asciify` — removed.** It converts raster images to
  ASCII; the engine now samples scenes *per glyph cell* directly, which gives
  per-material ramps, temporal blending and hysteresis that a post-process
  converter cannot express.
* **Raea (Rust/Bevy GPU renderer) — evaluated, not integrated.** It requires
  a local GPU/Vulkan toolchain, cannot run in CI, and produces frames that
  would still need conversion to glyph grids — no measurable benefit here.
* **`gifenc` + `@napi-rs/canvas` — added.** Fast, dependency-light GIF89a
  encoding and real font rasterisation for the shared painter.
