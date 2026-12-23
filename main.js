import * as THREE from 'three';
import { OrbitControls } from './OrbitControls.js';
import { EffectComposer } from './EffectComposer.js';
import { RenderPass } from './RenderPass.js';
import { UnrealBloomPass } from './UnrealBloomPass.js';
import { OutputPass } from './OutputPass.js';
import { ShaderPass } from './ShaderPass.js';
import { createSky } from './sky.js';
import { createCity } from './city.js';
import { createClouds } from './clouds.js';
import { createLand } from './land.js';
import { makeGlowTexture } from './utils.js';

const params = new URLSearchParams(location.search);
const exportMode = params.has('export');
const TILED = params.has('tiles');
const EXPORT_W = parseInt(params.get('w') || (TILED ? '8664' : '2880'), 10);
const EXPORT_H = parseInt(params.get('h') || (TILED ? '5776' : '1920'), 10);
const EXPORT_TIME = parseFloat(params.get('t') || '7.4');
const CAPTURE_TIME = 7.4;

const canvas = document.getElementById('scene');
const isCoarse = window.matchMedia('(pointer: coarse)').matches;

// ---------------- renderer ----------------
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  alpha: false,
  powerPreference: 'high-performance',
  preserveDrawingBuffer: true,
});
renderer.setClearColor(0x04061a, 1);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
renderer.shadowMap.enabled = false;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(42, 1.5, 0.1, 2000);
const TARGET = new THREE.Vector3(0.85, 4.26, 0.3);
const BASE_CAM = new THREE.Vector3(0.95, 1.65, 12.4);
const BASE_FOV = 42;

// ---------------- lights ----------------
const hemi = new THREE.HemisphereLight('#6b81d8', '#1a1430', 0.82);
scene.add(hemi);

const moonLight = new THREE.DirectionalLight('#9db6ff', 2.0);
moonLight.position.set(-14, 16, -9);
moonLight.target.position.set(0.5, 2.5, 1.5);
scene.add(moonLight, moonLight.target);

const foregroundFill = new THREE.DirectionalLight('#7f96e6', 0.5);
foregroundFill.position.set(3, 6, 14);
foregroundFill.target.position.set(-1.2, 0.4, 4.4);
scene.add(foregroundFill, foregroundFill.target);

const coolRim = new THREE.PointLight('#86a7ff', 7.0, 11, 2);
coolRim.position.set(-2.7, 3.7, 2.5);
scene.add(coolRim);

// ---------------- world ----------------
const glowTex = makeGlowTexture(256);
const cityPos = new THREE.Vector3(3.45, 7.6, -6.6);
const sky = createSky({ scene, camera, enableMeteor: !exportMode });
const clouds = createClouds({ scene, glowTex, cityPos });
const city = createCity({ scene, glowTex, position: cityPos });
const land = createLand({ scene, camera });

// ---------------- post-processing ----------------
const renderTarget = new THREE.WebGLRenderTarget(1, 1, {
  type: THREE.HalfFloatType,
  samples: isCoarse ? 2 : 4,
});
const composer = new EffectComposer(renderer, renderTarget);
const renderPass = new RenderPass(scene, camera);
const bloomPass = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.25, 0.5, 0.9);
const outputPass = new OutputPass();
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uRes: { value: new THREE.Vector2(1, 1) },
    uOffset: { value: new THREE.Vector2(0, 0) },
    uScale: { value: new THREE.Vector2(1, 1) },
    uVignette: { value: 1.0 },
    uGrain: { value: 0.034 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    precision highp float;
    uniform sampler2D tDiffuse;
    uniform float uTime, uVignette, uGrain;
    uniform vec2 uRes;
    uniform vec2 uOffset;
    uniform vec2 uScale;
    varying vec2 vUv;
    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453123);
    }
    void main() {
      vec2 uv = vUv;
      // global coordinates inside the final frame (a tile may only cover a part of it)
      vec2 guv = uOffset + uv * uScale;
      vec2 c = guv - 0.5;
      float r2 = dot(c, c);
      vec2 ca = c * r2 * 0.003;
      vec2 localCA = ca / uScale;
      vec3 col;
      col.r = texture2D(tDiffuse, uv + localCA).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, uv - localCA).b;

      // gentle s-curve contrast
      col = clamp(col, 0.0, 1.0);
      col = mix(col, col * col * (3.0 - 2.0 * col), 0.16);

      // split tone: cool shadows, warm highlights
      float luma = dot(col, vec3(0.299, 0.587, 0.114));
      col = mix(col, col * vec3(0.9, 0.97, 1.1), smoothstep(0.22, 0.0, luma) * 0.55);
      col = mix(col, col * vec3(1.06, 1.0, 0.94), smoothstep(0.55, 1.0, luma) * 0.35);

      // vignette
      vec2 vc = c * vec2(1.0, 0.92);
      float vig = smoothstep(0.82, 0.22, length(vc));
      col *= mix(1.0, 0.48 + 0.52 * vig, uVignette * 0.9);

      // film grain, a little stronger in the shadows
      float g = hash(guv * uRes + fract(uTime) * vec2(13.1, 71.7)) - 0.5;
      col += g * uGrain * (1.0 - 0.5 * luma);
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `,
};
const gradePass = new ShaderPass(GradeShader);
composer.addPass(renderPass);
composer.addPass(bloomPass);
composer.addPass(outputPass);
composer.addPass(gradePass);

// ---------------- camera & controls ----------------
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.enablePan = false;
controls.rotateSpeed = 0.45;
controls.zoomSpeed = 0.6;
controls.minDistance = 6;
controls.maxDistance = 34;
controls.minPolarAngle = Math.PI * 0.28;
controls.maxPolarAngle = Math.PI * 0.56;
controls.minAzimuthAngle = -0.75;
controls.maxAzimuthAngle = 0.95;

let hasInteracted = false;
let currentAspect = 1.5;
let currentW = 1;
let currentH = 1;
let currentPR = 1;

// portrait framing: a lower, closer camera looking up past the watchers to the city
const PORTRAIT_CAM = new THREE.Vector3(1.45, 2.7, 19.5);
const PORTRAIT_TARGET = new THREE.Vector3(1.35, 4.98, 0.3);
const PORTRAIT_FOV = 48;

function layoutCamera(aspect) {
  currentAspect = aspect;
  const t = THREE.MathUtils.clamp((1.15 - aspect) / (1.15 - 0.62), 0, 1);

  camera.fov = THREE.MathUtils.lerp(BASE_FOV, PORTRAIT_FOV, t);
  camera.aspect = aspect;
  camera.updateProjectionMatrix();

  const target = new THREE.Vector3().lerpVectors(TARGET, PORTRAIT_TARGET, t);
  camera.position.lerpVectors(BASE_CAM, PORTRAIT_CAM, t);
  controls.target.copy(target);
  camera.lookAt(target);
  controls.update();
}

function applySize(w, h, pr) {
  currentW = w; currentH = h; currentPR = pr;
  renderer.setPixelRatio(pr);
  renderer.setSize(w, h, false);
  composer.setPixelRatio(pr);
  composer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  sky.setScale(Math.floor(h * pr));
  gradePass.uniforms.uRes.value.set(Math.floor(w * pr), Math.floor(h * pr));
  gradePass.uniforms.uOffset.value.set(0, 0);
  gradePass.uniforms.uScale.value.set(1, 1);
}

function isPortraitLayout() {
  return window.innerWidth / window.innerHeight < 1.15;
}

function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const pr = Math.min(window.devicePixelRatio || 1, 2);
  applySize(w, h, pr);
  if (!hasInteracted) {
    layoutCamera(w / h);
  } else {
    currentAspect = w / h;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
}

function resetView() {
  hasInteracted = false;
  layoutCamera(window.innerWidth / window.innerHeight);
  if (isPortraitLayout()) {
    // layoutCamera reads currentAspect but uses fixed target; fine
  }
}

// ---------------- animation ----------------
let time = 0;
let last = performance.now();

function stepFrame(t, dt) {
  sky.setTime(t, dt);
  clouds.update(t);
  city.update(t, dt);
  land.update(t, dt);
  gradePass.uniforms.uTime.value = t;
  controls.update();
  composer.render();
}

function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  time += dt;
  stepFrame(time, dt);
}

// ---------------- capture ----------------
function renderForCapture(w, h, t) {
  const saved = {
    pr: currentPR,
    w: currentW,
    h: currentH,
    pos: camera.position.clone(),
    quat: camera.quaternion.clone(),
    fov: camera.fov,
    aspect: camera.aspect,
    target: controls.target.clone(),
  };
  applySize(w, h, 1);
  // frame with the landscape composition regardless of the window shape
  camera.fov = BASE_FOV;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  camera.position.copy(BASE_CAM);
  controls.target.copy(TARGET);
  camera.lookAt(TARGET);
  controls.update();

  // a few warm-up frames so every shader is compiled and temporally stable
  for (let i = 0; i < 3; i++) stepFrame(t + i * 0.016, 0.016);
  const url = renderer.domElement.toDataURL('image/png');

  // restore
  renderer.setPixelRatio(saved.pr);
  renderer.setSize(saved.w, saved.h, false);
  composer.setPixelRatio(saved.pr);
  composer.setSize(saved.w, saved.h);
  camera.fov = saved.fov;
  camera.aspect = saved.aspect;
  camera.position.copy(saved.pos);
  camera.quaternion.copy(saved.quat);
  controls.target.copy(saved.target);
  camera.updateProjectionMatrix();
  sky.setScale(Math.floor(saved.h * saved.pr));
  gradePass.uniforms.uRes.value.set(Math.floor(saved.w * saved.pr), Math.floor(saved.h * saved.pr));
  return url;
}

async function downloadImage() {
  const btn = document.getElementById('save');
  if (btn) {
    btn.disabled = true;
    btn.textContent = '正在冲洗…';
  }
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const url = renderForCapture(2880, 1920, CAPTURE_TIME);
  const a = document.createElement('a');
  a.href = url;
  a.download = '空中之城.png';
  document.body.appendChild(a);
  a.click();
  a.remove();
  if (btn) {
    btn.disabled = false;
    btn.textContent = '保存画面';
  }
}

// ---------------- 50 MP tiled export ----------------
// Renders the frame in overlapping tiles at full pixel scale, then uploads each
// tile to the local helper server, which stitches them into one big JPG.
async function runTiledExport(W, H, cols, rows, pad, onlyRow = -1) {
  const tileCanvas = document.createElement('canvas');
  const ctx = tileCanvas.getContext('2d');

  camera.fov = BASE_FOV;
  camera.aspect = W / H;
  camera.position.copy(BASE_CAM);
  controls.target.copy(TARGET);
  camera.lookAt(TARGET);
  controls.update();
  sky.setScale(H);
  gradePass.uniforms.uRes.value.set(W, H);
  gradePass.uniforms.uOffset.value.set(0, 0);
  gradePass.uniforms.uScale.value.set(1, 1);

  const total = cols * rows;
  let done = 0;
  for (let r = 0; r < rows; r++) {
    if (onlyRow >= 0 && r !== onlyRow) continue;
    for (let c = 0; c < cols; c++) {
      const x0 = Math.round((W * c) / cols);
      const x1 = Math.round((W * (c + 1)) / cols);
      const y0 = Math.round((H * r) / rows);
      const y1 = Math.round((H * (r + 1)) / rows);
      const tw = x1 - x0;
      const th = y1 - y0;
      const pw = tw + pad * 2;
      const ph = th + pad * 2;

      renderer.setPixelRatio(1);
      renderer.setSize(pw, ph, false);
      composer.setPixelRatio(1);
      composer.setSize(pw, ph);

      camera.fov = BASE_FOV;
      camera.aspect = W / H;
      camera.position.copy(BASE_CAM);
      controls.target.copy(TARGET);
      camera.lookAt(TARGET);
      camera.setViewOffset(W, H, x0 - pad, y0 - pad, pw, ph);
      camera.updateProjectionMatrix();
      controls.update();

      gradePass.uniforms.uOffset.value.set((x0 - pad) / W, (H - (y0 - pad) - ph) / H);
      gradePass.uniforms.uScale.value.set(pw / W, ph / H);

      stepFrame(EXPORT_TIME, 0);

      tileCanvas.width = tw;
      tileCanvas.height = th;
      ctx.drawImage(renderer.domElement, pad, pad, tw, th, 0, 0, tw, th);
      const url = tileCanvas.toDataURL('image/png');
      const name = 'tile_' + r + '_' + c + '.png';
      const res = await fetch('/save?name=' + encodeURIComponent(name), {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain' },
        body: url,
      });
      if (!res.ok) throw new Error('tile upload failed: ' + r + ',' + c);
      done++;
      document.title = 'TILING ' + done + '/' + total;
      await new Promise((res2) => setTimeout(res2, 20));
    }
  }
  window.__exported = true;
  document.title = 'EXPORTED';
}

// ---------------- boot ----------------
async function boot() {
  if (exportMode) {
    document.documentElement.classList.add('export');
    if (params.has('tiles')) {
      const cols = Math.max(1, parseInt(params.get('cols') || '4', 10));
      const rows = Math.max(1, parseInt(params.get('rows') || '4', 10));
      const pad = Math.max(0, parseInt(params.get('pad') || '192', 10));
      const onlyRow = params.has('tileRow') ? parseInt(params.get('tileRow'), 10) : -1;
      try {
        await runTiledExport(EXPORT_W, EXPORT_H, cols, rows, pad, onlyRow);
      } catch (e) {
        window.__exportError = String(e);
        document.title = 'EXPORT FAILED';
      }
      return;
    }
    applySize(EXPORT_W, EXPORT_H, 1);
    layoutCamera(EXPORT_W / EXPORT_H);
    // deterministic camera framing for the export frame
    camera.fov = BASE_FOV;
    camera.aspect = EXPORT_W / EXPORT_H;
    camera.updateProjectionMatrix();
    camera.position.copy(BASE_CAM);
    controls.target.copy(TARGET);
    camera.lookAt(TARGET);
    controls.update();
    sky.setScale(EXPORT_H);
    for (let i = 0; i < 4; i++) stepFrame(EXPORT_TIME + i * 0.016, 0.016);
    await new Promise((r) => setTimeout(r, 120));
    const url = renderer.domElement.toDataURL('image/png');
    try {
      const name = params.get('name') || 'sky-city.png';
      const res = await fetch('/save?name=' + encodeURIComponent(name), {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain' },
        body: url,
      });
      window.__exported = (await res.json()).ok === true;
    } catch (e) {
      window.__exportError = String(e);
    }
    document.title = 'EXPORTED';
    return;
  }

  resize();
  window.addEventListener('resize', resize);
  controls.addEventListener('start', () => {
    hasInteracted = true;
    document.body.classList.add('interacted');
  });

  const resetBtn = document.getElementById('reset');
  if (resetBtn) resetBtn.addEventListener('click', resetView);
  const saveBtn = document.getElementById('save');
  if (saveBtn) saveBtn.addEventListener('click', downloadImage);

  // first frame, then reveal
  stepFrame(0, 0.016);
  requestAnimationFrame((now) => {
    last = now;
    requestAnimationFrame(animate);
    document.body.classList.add('ready');
  });
}

boot();
