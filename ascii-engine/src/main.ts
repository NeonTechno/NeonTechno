import "./style.css";
// @vite-ignore handled by Vite asset pipeline
import fontUrl from "@expo-google-fonts/jetbrains-mono/400Regular/JetBrainsMono_400Regular.ttf?url";
import { FrameRenderer } from "./core/renderer.js";
import { createScenes } from "./scenes/index.js";
import { WebGlyphPainter } from "./web/painter.js";

interface QualityPreset {
  label: string;
  gridWidth: number;
  gridHeight: number;
  supersample: number;
}

const QUALITY: Record<string, QualityPreset> = {
  low: { label: "LOW", gridWidth: 96, gridHeight: 42, supersample: 2 },
  medium: { label: "MEDIUM", gridWidth: 128, gridHeight: 56, supersample: 2 },
  high: { label: "HIGH", gridWidth: 160, gridHeight: 70, supersample: 2 },
};

const output = document.querySelector<HTMLCanvasElement>("#ascii-output")!;
const ctx = output.getContext("2d")!;
const title = document.querySelector<HTMLElement>("#scene-title")!;
const description = document.querySelector<HTMLElement>("#scene-description")!;
const index = document.querySelector<HTMLElement>("#scene-index")!;
const fpsLabel = document.querySelector<HTMLElement>("#fps-label")!;

const scenes = createScenes();
const painter = new WebGlyphPainter({ fontUrl });

// Scene buttons are generated from the shared scene registry so the web app
// always offers exactly the scenes the README assets were exported from.
const sceneButtonsHost = document.querySelector<HTMLElement>("#scene-buttons")!;
scenes.forEach((scene, i) => {
  const button = document.createElement("button");
  button.dataset.scene = scene.id;
  button.textContent = `${String(i + 1).padStart(2, "0")} · ${scene.title}`;
  if (i === 0) button.classList.add("active");
  sceneButtonsHost.appendChild(button);
});
const renderers = new Map<string, FrameRenderer>();

let activeScene: string = "nature";
let qualityKey: keyof typeof QUALITY = "medium";
let paused = false;
let mono = false;
let elapsed = 0;
let lastFrameTime = performance.now();
let fpsAccum = 0;
let fpsCount = 0;
let fpsSinceUpdate = 0;

function rendererFor(id: string): FrameRenderer {
  let r = renderers.get(id);
  if (!r) {
    const scene = scenes.find((s) => s.id === id)!;
    r = new FrameRenderer(scene, {
      gridWidth: 128,
      gridHeight: 56,
      supersample: 2,
    });
    renderers.set(id, r);
  }
  return r;
}

function configureRenderer(): void {
  const preset = QUALITY[qualityKey];
  for (const r of renderers.values()) {
    r.setOptions({
      gridWidth: preset.gridWidth,
      gridHeight: preset.gridHeight,
      supersample: preset.supersample,
      mono,
    });
  }
}

function resizeCanvas(): void {
  const rect = output.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio, 2);
  output.width = Math.max(2, Math.round(rect.width * dpr));
  output.height = Math.max(2, Math.round(rect.height * dpr));
}

function frame(now: number): void {
  const dt = Math.min(0.1, (now - lastFrameTime) / 1000);
  lastFrameTime = now;
  fpsAccum += dt;
  fpsCount++;
  fpsSinceUpdate += dt;
  if (fpsSinceUpdate > 0.5) {
    fpsLabel.textContent = `${Math.round(fpsCount / fpsAccum)} FPS · ${QUALITY[qualityKey].label}`;
    fpsAccum = 0;
    fpsCount = 0;
    fpsSinceUpdate = 0;
  }
  if (!paused) {
    const scene = scenes.find((s) => s.id === activeScene)!;
    elapsed = (elapsed + dt) % scene.loopDuration;
  }
  const scene = scenes.find((s) => s.id === activeScene)!;
  const r = rendererFor(activeScene);
  const grid = r.renderFrame(elapsed);
  const cellW = output.width / grid.width;
  const cellH = output.height / grid.height;
  ctx.fillStyle = "#010204";
  ctx.fillRect(0, 0, output.width, output.height);
  painter.paint(ctx, grid, cellW, cellH);
  requestAnimationFrame(frame);
}

function selectScene(id: string): void {
  activeScene = id;
  const scene = scenes.find((s) => s.id === id)!;
  title.textContent = scene.title;
  description.textContent = scene.description;
  index.textContent = `${scenes.findIndex((s) => s.id === id) + 1} / ${scenes.length}`;
  document.querySelectorAll<HTMLButtonElement>("[data-scene]").forEach((b) => {
    b.classList.toggle("active", b.dataset.scene === id);
  });
}

document.querySelectorAll<HTMLButtonElement>("[data-scene]").forEach((b) => {
  b.addEventListener("click", () => selectScene(b.dataset.scene!));
});

const motionToggle = document.querySelector<HTMLButtonElement>("#motion-toggle")!;
motionToggle.addEventListener("click", () => {
  paused = !paused;
  motionToggle.textContent = paused ? "RESUME MOTION" : "PAUSE MOTION";
  motionToggle.setAttribute("aria-pressed", String(!paused));
});

const monoToggle = document.querySelector<HTMLButtonElement>("#mono-toggle")!;
monoToggle.addEventListener("click", () => {
  mono = !mono;
  monoToggle.textContent = mono ? "COLOUR" : "MONOCHROME";
  monoToggle.setAttribute("aria-pressed", String(mono));
  configureRenderer();
});

const qualitySelect = document.querySelector<HTMLSelectElement>("#quality")!;
qualitySelect.addEventListener("change", () => {
  qualityKey = qualitySelect.value as keyof typeof QUALITY;
  configureRenderer();
});

const ro = new ResizeObserver(resizeCanvas);
ro.observe(output);
resizeCanvas();
selectScene("nature");
painter.ready().then(() => requestAnimationFrame(frame));
