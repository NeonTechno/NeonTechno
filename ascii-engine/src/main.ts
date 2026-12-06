import * as THREE from "three";
import { createAsciify } from "@sister.software/asciify";
import "./style.css";

type SceneName = "nature" | "space";

const output = document.querySelector<HTMLCanvasElement>("#ascii-output")!;
const title = document.querySelector<HTMLElement>("#scene-title")!;
const description = document.querySelector<HTMLElement>("#scene-description")!;
const index = document.querySelector<HTMLElement>("#scene-index")!;
const asciify = createAsciify(output, { renderer: "auto" });

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
renderer.domElement.style.position = "absolute";
renderer.domElement.style.width = "1px";
renderer.domElement.style.height = "1px";
renderer.domElement.style.opacity = "0";
renderer.domElement.style.pointerEvents = "none";
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(48, 16 / 9, 0.1, 500);
camera.position.set(0, 5, 18);

const clock = new THREE.Clock();
let activeScene: SceneName = "nature";
let paused = false;
let elapsed = 0;
let resizeObserver: ResizeObserver;

const disposable: THREE.Object3D[] = [];
let waterMaterial: THREE.ShaderMaterial | null = null;
let starField: THREE.Points | null = null;
let fireflies: THREE.Points | null = null;
let planet: THREE.Mesh | null = null;
let nebula: THREE.Mesh | null = null;

function clearScene() {
  for (const object of disposable) {
    scene.remove(object);
    object.traverse((child) => {
      if (child instanceof THREE.Mesh || child instanceof THREE.Points) {
        child.geometry.dispose();
        const materials = Array.isArray(child.material) ? child.material : [child.material];
        materials.forEach((material) => material.dispose());
      }
    });
  }
  disposable.length = 0;
  waterMaterial = null;
  starField = null;
  fireflies = null;
  planet = null;
  nebula = null;
}

function add<T extends THREE.Object3D>(object: T): T {
  scene.add(object);
  disposable.push(object);
  return object;
}

function makeTerrain() {
  const geometry = new THREE.PlaneGeometry(100, 70, 100, 70);
  const positions = geometry.attributes.position;
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i);
    const y = positions.getY(i);
    const ridge = Math.sin(x * 0.12) * 1.6 + Math.cos(y * 0.16) * 1.1;
    const noise = Math.sin(x * 0.43 + y * 0.17) * Math.cos(y * 0.31) * 0.45;
    positions.setZ(i, ridge + noise);
  }
  geometry.computeVertexNormals();
  const material = new THREE.MeshStandardMaterial({ color: 0x102b29, roughness: 0.96, metalness: 0.02, flatShading: true });
  const terrain = new THREE.Mesh(geometry, material);
  terrain.rotation.x = -Math.PI / 2;
  terrain.position.set(0, -3.4, -10);
  add(terrain);
}

function makeMountain(x: number, z: number, height: number, radius: number, color: number) {
  const geometry = new THREE.ConeGeometry(radius, height, 7, 3);
  const material = new THREE.MeshStandardMaterial({ color, roughness: 1, flatShading: true });
  const mountain = new THREE.Mesh(geometry, material);
  mountain.position.set(x, height / 2 - 1.8, z);
  mountain.rotation.y = x * 0.13;
  add(mountain);
}

function makeTrees() {
  const trunkGeometry = new THREE.CylinderGeometry(0.08, 0.16, 1.5, 5);
  const leafGeometry = new THREE.ConeGeometry(0.9, 2.8, 6);
  const trunkMaterial = new THREE.MeshStandardMaterial({ color: 0x30251c, roughness: 1 });
  const leafMaterial = new THREE.MeshStandardMaterial({ color: 0x123e32, roughness: 1, flatShading: true });
  for (let i = 0; i < 44; i++) {
    const x = (Math.random() - 0.5) * 48;
    const z = -2 - Math.random() * 23;
    const scale = 0.65 + Math.random() * 1.2;
    const tree = new THREE.Group();
    const trunk = new THREE.Mesh(trunkGeometry, trunkMaterial);
    trunk.position.y = 0.7;
    trunk.scale.setScalar(scale);
    tree.add(trunk);
    const crown = new THREE.Mesh(leafGeometry, leafMaterial);
    crown.position.y = 2.2 * scale;
    crown.scale.setScalar(scale);
    tree.add(crown);
    tree.position.set(x, -2.5, z);
    add(tree);
  }
}

function makeNature() {
  scene.background = new THREE.Color(0x071523);
  scene.fog = new THREE.FogExp2(0x102b32, 0.018);
  camera.position.set(0, 4.2, 19);
  camera.lookAt(0, 1, -8);
  add(new THREE.HemisphereLight(0xb9e8ff, 0x14251b, 1.55));
  const moon = new THREE.DirectionalLight(0xbceaff, 2.4);
  moon.position.set(-8, 15, 5);
  add(moon);
  makeMountain(-19, -24, 17, 10, 0x172c39);
  makeMountain(-7, -27, 21, 12, 0x1d3941);
  makeMountain(12, -29, 18, 11, 0x18343b);
  makeMountain(25, -22, 13, 9, 0x112b32);
  makeTerrain();
  makeTrees();

  const waterfallGeometry = new THREE.PlaneGeometry(5.2, 12, 1, 30);
  waterMaterial = new THREE.ShaderMaterial({
    transparent: true,
    uniforms: { uTime: { value: 0 }, uTint: { value: new THREE.Color(0x79e6ed) } },
    vertexShader: `varying vec2 vUv; uniform float uTime; void main(){vUv=uv;vec3 p=position;p.x+=sin(uv.y*18.0+uTime*2.2)*0.08;gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.0);}`,
    fragmentShader: `varying vec2 vUv;uniform float uTime;uniform vec3 uTint;void main(){float flow=sin(vUv.y*65.0-uTime*8.0+sin(vUv.x*18.0)*2.0);float streak=smoothstep(0.15,0.9,flow);float edge=smoothstep(0.0,0.12,vUv.x)*(1.0-smoothstep(0.88,1.0,vUv.x));float alpha=(0.18+streak*0.42)*edge;gl_FragColor=vec4(uTint*(0.72+streak*0.55),alpha);}`
  });
  const falls = new THREE.Mesh(waterfallGeometry, waterMaterial);
  falls.position.set(0.2, 2.3, -11);
  add(falls);

  const pool = new THREE.Mesh(new THREE.CircleGeometry(4.5, 64), new THREE.MeshStandardMaterial({ color: 0x126078, roughness: 0.2, metalness: 0.35, transparent: true, opacity: 0.86 }));
  pool.rotation.x = -Math.PI / 2;
  pool.position.set(0, -2.9, -7.2);
  add(pool);

  const count = 280;
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = (Math.random() - 0.5) * 42;
    positions[i * 3 + 1] = Math.random() * 12 - 2;
    positions[i * 3 + 2] = -2 - Math.random() * 28;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  fireflies = new THREE.Points(geometry, new THREE.PointsMaterial({ color: 0x9affc5, size: 0.075, transparent: true, opacity: 0.8, sizeAttenuation: true }));
  add(fireflies);

  const mist = new THREE.Mesh(new THREE.PlaneGeometry(55, 12), new THREE.MeshBasicMaterial({ color: 0x9bdde0, transparent: true, opacity: 0.075, depthWrite: false }));
  mist.position.set(0, -0.2, -5);
  add(mist);
}

function makeSpace() {
  scene.background = new THREE.Color(0x03040f);
  scene.fog = null;
  camera.position.set(0, 2.5, 19);
  camera.lookAt(0, 0, 0);
  add(new THREE.AmbientLight(0x8aa4ff, 0.45));
  const key = new THREE.PointLight(0xffa7ed, 180, 70);
  key.position.set(-8, 7, 8);
  add(key);

  const nebulaGeometry = new THREE.PlaneGeometry(45, 28);
  const nebulaMaterial = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uTime: { value: 0 } },
    vertexShader: `varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
    fragmentShader: `varying vec2 vUv;uniform float uTime;float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}void main(){vec2 p=(vUv-.5)*vec2(2.0,1.2);float n=noise(p*5.0+uTime*.018)+.5*noise(p*11.0-uTime*.025);float cloud=smoothstep(.48,.98,n);vec3 c=mix(vec3(.025,.08,.22),vec3(.45,.12,.62),cloud);c=mix(c,vec3(.08,.65,.72),smoothstep(.72,1.0,noise(p*8.0+3.0)));gl_FragColor=vec4(c,cloud*.52);}`
  });
  nebula = new THREE.Mesh(nebulaGeometry, nebulaMaterial);
  nebula.position.set(-2, 1, -14);
  add(nebula);

  const sphere = new THREE.SphereGeometry(3.2, 96, 64);
  const planetMaterial = new THREE.MeshStandardMaterial({ color: 0x2b6d91, roughness: 0.65, metalness: 0.18 });
  planet = new THREE.Mesh(sphere, planetMaterial);
  planet.position.set(5.5, -0.5, -2.5);
  add(planet);
  const ring = new THREE.Mesh(new THREE.RingGeometry(4.0, 6.0, 128), new THREE.MeshBasicMaterial({ color: 0xbda6f2, side: THREE.DoubleSide, transparent: true, opacity: 0.58 }));
  ring.position.copy(planet.position);
  ring.rotation.set(1.15, -0.25, 0.12);
  add(ring);
  const atmosphere = new THREE.Mesh(new THREE.SphereGeometry(3.28, 64, 48), new THREE.MeshBasicMaterial({ color: 0x56c9ff, transparent: true, opacity: 0.12, side: THREE.BackSide }));
  atmosphere.position.copy(planet.position);
  add(atmosphere);

  const count = 2400;
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const radius = 12 + Math.random() * 65;
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    positions[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = radius * Math.cos(phi);
    positions[i * 3 + 2] = radius * Math.sin(phi) * Math.sin(theta) - 18;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  starField = new THREE.Points(geometry, new THREE.PointsMaterial({ color: 0xd9e8ff, size: 0.085, transparent: true, opacity: 0.9 }));
  add(starField);

  const sun = new THREE.Mesh(new THREE.SphereGeometry(0.28, 24, 24), new THREE.MeshBasicMaterial({ color: 0xffe7bd }));
  sun.position.set(-8, 5, -5);
  add(sun);
}

function setScene(name: SceneName) {
  activeScene = name;
  clearScene();
  if (name === "nature") {
    makeNature();
    title.textContent = "THE LIVING WILD";
    description.textContent = "A procedural study of water, atmosphere and light.";
    index.textContent = "01 / 02";
  } else {
    makeSpace();
    title.textContent = "BEYOND THE VOID";
    description.textContent = "A drifting field of stars, plasma and distant worlds.";
    index.textContent = "02 / 02";
  }
  document.querySelectorAll<HTMLButtonElement>("[data-scene]").forEach((button) => {
    button.classList.toggle("active", button.dataset.scene === name);
  });
}

function resize() {
  const bounds = output.getBoundingClientRect();
  const width = Math.max(320, Math.floor(bounds.width));
  const height = Math.max(240, Math.floor(bounds.height));
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  // Keep the ASCII grid intentionally dense without overwhelming README-sized screens.
  const fontSize = Math.max(5, Math.min(9, Math.round(width / 145)));
  asciify.setSize(width, height, renderer);
  void fontSize;
}

function animate() {
  requestAnimationFrame(animate);
  const delta = Math.min(clock.getDelta(), 0.05);
  if (!paused) elapsed += delta;
  if (waterMaterial) waterMaterial.uniforms.uTime.value = elapsed;
  if (nebula) (nebula.material as THREE.ShaderMaterial).uniforms.uTime.value = elapsed;
  if (planet) planet.rotation.y = elapsed * 0.045;
  if (starField) starField.rotation.y = elapsed * 0.002;
  if (fireflies) {
    fireflies.position.y = Math.sin(elapsed * 0.7) * 0.16;
    fireflies.rotation.y = Math.sin(elapsed * 0.12) * 0.04;
  }
  if (!paused && activeScene === "nature") camera.position.x = Math.sin(elapsed * 0.12) * 0.35;
  renderer.render(scene, camera);
  asciify.rasterizeWebGLRenderer(renderer);
}

document.querySelectorAll<HTMLButtonElement>("[data-scene]").forEach((button) => {
  button.addEventListener("click", () => setScene(button.dataset.scene as SceneName));
});
document.querySelector<HTMLButtonElement>("#motion-toggle")!.addEventListener("click", (event) => {
  paused = !paused;
  const button = event.currentTarget as HTMLButtonElement;
  button.textContent = paused ? "RESUME MOTION" : "PAUSE MOTION";
  button.setAttribute("aria-pressed", String(!paused));
});

resizeObserver = new ResizeObserver(resize);
resizeObserver.observe(output);
setScene("nature");
resize();
animate();

window.addEventListener("beforeunload", () => {
  resizeObserver.disconnect();
  renderer.dispose();
});
