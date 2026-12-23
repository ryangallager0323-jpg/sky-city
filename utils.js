import * as THREE from 'three';

// ---------- deterministic randomness & noise ----------
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeRng(seed) {
  return mulberry32(seed);
}

export function hash2(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

export function valueNoise(x, y) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi);
  const b = hash2(xi + 1, yi);
  const c = hash2(xi, yi + 1);
  const d = hash2(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export function fbm(x, y, octaves = 4, lacunarity = 2.0, gain = 0.5) {
  let amp = 0.5;
  let freq = 1.0;
  let sum = 0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * valueNoise(x * freq, y * freq);
    norm += amp;
    amp *= gain;
    freq *= lacunarity;
  }
  return sum / norm;
}

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// linear-space HDR color helper
export function hdr(hex, intensity = 1) {
  const c = new THREE.Color(hex);
  c.multiplyScalar(intensity);
  return c;
}

// ---------- canvas generated textures ----------
export function makeGlowTexture(size = 256, power = 2.0) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const c = (size - 1) / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x - c) / c;
      const dy = (y - c) / c;
      const r = Math.min(1, Math.hypot(dx, dy));
      let a = Math.exp(-r * r * 5.0) * 0.75 + Math.pow(1 - r, 3.0) * 0.35;
      a *= smoothstep(1.0, 0.72, r);
      a = Math.max(0, Math.min(1, a));
      const i = (y * size + x) * 4;
      img.data[i] = 255;
      img.data[i + 1] = 255;
      img.data[i + 2] = 255;
      img.data[i + 3] = Math.round(255 * a);
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  return tex;
}

export function makeStarTexture(size = 128) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const c = (size - 1) / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x - c) / c;
      const dy = (y - c) / c;
      const r = Math.hypot(dx, dy);
      let a = Math.exp(-r * r * 22) + Math.exp(-r * r * 5) * 0.25;
      a *= smoothstep(1.0, 0.7, r);
      const i = (y * size + x) * 4;
      img.data[i] = 255;
      img.data[i + 1] = 255;
      img.data[i + 2] = 255;
      img.data[i + 3] = Math.round(255 * Math.max(0, Math.min(1, a)));
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  return tex;
}

// soft, painterly cumulus texture (white with alpha, tint with material color)
export function makeCloudTexture(seed = 1) {
  const W = 512;
  const H = 256;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(W, H);
  const rand = mulberry32(seed * 977 + 13);
  const blobs = [];
  // broad base
  blobs.push({ x: 0.5, y: 0.64, r: 0.36, sy: 0.5, w: 0.55 });
  for (let i = 0; i < 16; i++) {
    const t = (i + rand()) / 16;
    blobs.push({
      x: 0.14 + 0.72 * t,
      y: 0.56 - 0.28 * Math.pow(rand(), 1.4) - 0.08 * Math.sin(t * Math.PI),
      r: 0.07 + 0.13 * rand(),
      sy: 0.55 + 0.25 * rand(),
      w: 0.55 + 0.45 * rand(),
    });
  }
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const u = x / W;
      const v = y / H;
      let density = 0;
      for (const b of blobs) {
        const dx = (u - b.x) / b.r;
        const dy = (v - b.y) / (b.r * b.sy);
        density += Math.exp(-(dx * dx + dy * dy) * 1.9) * b.w;
      }
      const n1 = fbm(u * 3.4 + seed * 7.3, v * 3.4 + seed * 2.1, 5) - 0.5;
      const n2 = fbm(u * 10.0 + seed, v * 9.0 + 5.7, 4) - 0.5;
      const n3 = fbm(u * 24.0 + 3.3, v * 20.0 + seed, 2) - 0.5;
      let d = density * 0.42 + n1 * 1.15 + n2 * 0.42 + n3 * 0.12;
      let a = smoothstep(0.34, 0.72, d);
      // fade bottom & sides
      a *= smoothstep(1.0, 0.78, v);
      a *= smoothstep(0.0, 0.1, u) * smoothstep(1.0, 0.9, u);
      a *= smoothstep(0.0, 0.05, v);
      // soft shading baked into brightness (top lighter)
      const shade = 0.78 + 0.26 * fbm(u * 5.0 + 1.1, v * 5.0 + seed * 3.0, 3) - 0.12 * smoothstep(0.45, 0.9, v);
      const c = Math.max(0, Math.min(1, shade));
      const i = (y * W + x) * 4;
      img.data[i] = Math.round(255 * c);
      img.data[i + 1] = Math.round(255 * c);
      img.data[i + 2] = Math.round(255 * c);
      img.data[i + 3] = Math.round(255 * Math.max(0, Math.min(1, a * 0.95)));
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  return tex;
}

// small streak texture for shooting stars
export function makeStreakTexture() {
  const W = 256;
  const H = 32;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, W, 0);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.72, 'rgba(255,255,255,0.35)');
  g.addColorStop(0.94, 'rgba(255,255,255,1)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // fade vertical edges
  const fade = ctx.createLinearGradient(0, 0, 0, H);
  fade.addColorStop(0, 'rgba(0,0,0,1)');
  fade.addColorStop(0.5, 'rgba(0,0,0,0)');
  fade.addColorStop(1, 'rgba(0,0,0,1)');
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, W, H);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
