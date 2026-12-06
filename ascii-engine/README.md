# ASCII Worlds — TypeScript renderer

A procedural 3D-to-ASCII experiment for the NeonTechno GitHub profile.

## Rendering stack

- **Three.js** creates the source environment: terrain, canyon silhouettes, waterfall shader, atmospheric particles, stars, nebula and a ringed planet.
- **@sister.software/asciify** converts the live WebGL render into coloured character art. It supports WebGL rendering and a Canvas2D fallback.
- **Vite + TypeScript** provide the development and build pipeline.

Raea is deliberately not a runtime dependency. It is a separate GPU creative engine worth evaluating for authored cinematic scenes, but it does not replace the ASCII conversion stage. The existing profile Mac is an older Intel-era machine, so this first implementation avoids requiring Raea's native desktop renderer.

## Run locally

Requires Node.js 24+ (the current Asciify package requirement) and a browser with WebGL support.

```bash
cd ascii-engine
npm install
npm run dev
```

Open the local URL printed by Vite. Switch between **Nature** and **Deep Space**. The hidden Three.js canvas is rendered to the visible ASCII canvas.

## Production build

```bash
npm run typecheck
npm run build
npm run preview
```

The static site is written to `dist/`. Deploy that directory to GitHub Pages, Vercel or another static host for an interactive live demo.

## GitHub profile README constraint

GitHub README does not execute custom JavaScript, WebGL or a React app. The live renderer therefore belongs on a hosted page. For the README, export a short looping GIF or a static SVG/PNG preview from the rendered scene and embed that artifact. Do not link the README directly to this app expecting it to run inline.

## Quality roadmap

1. Benchmark ASCII cell density and colour fidelity on desktop and mobile.
2. Add deterministic seeds so exported loops are reproducible.
3. Capture frames and encode optimized GIF/WebP assets for the profile README.
4. Add a dedicated renderer/export command and visual regression snapshots.
5. Compare the same source scenes against textmode.js and Raea-authored renders before choosing a final production path.

## Notes

The scene is procedural rather than photogrammetric: it uses generated geometry and shaders, not stock footage or manually arranged SVG glyph rows. This is a stronger rendering foundation, but realistic final quality still depends on tuning geometry, lighting, composition, ASCII ramp and output resolution.
