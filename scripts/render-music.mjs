#!/usr/bin/env node
/**
 * 星河渐起 · Where the Stars Rise
 * Original procedural score for 空中之城 / sky-city.
 * Pure Node.js synthesis — no samples, no third-party audio libraries.
 *
 *   node scripts/render-music.mjs
 *
 * Writes a 48 kHz / 24-bit stereo master to assets/audio/sky-city-music.wav.
 * The musical material is original: a repeating 8th-note glass/felt-piano figure,
 * an 8-bar modal theme, and a carefully layered orchestral arch in D minor.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'assets', 'audio');
fs.mkdirSync(OUT_DIR, { recursive: true });

// ───────────────────────────── constants & utilities ─────────────────────────────
const SR = 48000;
const BPM = 72;
const BEAT = 60 / BPM;
const EIGHTH = BEAT / 2;
const BAR = 4 * BEAT;                 // 3.333333 s
const TOTAL_BARS = 48;
const DURATION = TOTAL_BARS * BAR;    // 160.0 s
const N = Math.round(DURATION * SR);
const PI = Math.PI;
const TAU = Math.PI * 2;

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const midiHz = (m) => 440 * Math.pow(2, (m - 69) / 12);
const rms = (arr) => {
  let s = 0;
  for (let i = 0; i < arr.length; i++) s += arr[i] * arr[i];
  return Math.sqrt(s / Math.max(1, arr.length));
};
const db = (v) => 20 * Math.log10(Math.max(1e-12, v));

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function piecewise(pts, x) {
  if (x <= pts[0][0]) return pts[0][1];
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[i + 1];
    if (x <= x1) return lerp(y0, y1, (x - x0) / (x1 - x0));
  }
  return pts[pts.length - 1][1];
}

// ───────────────────────────── mixer & bus routing ─────────────────────────────
const dryL = new Float32Array(N), dryR = new Float32Array(N);
const revBusL = new Float32Array(N), revBusR = new Float32Array(N);
const dlyBusL = new Float32Array(N), dlyBusR = new Float32Array(N);

function mixMono(buf, startSec, gain, pan = 0, rev = 0, dly = 0) {
  if (gain <= 0 || Math.abs(gain) < 1e-6) return;
  const start = Math.round(startSec * SR);
  const i0 = Math.max(0, -start);
  const i1 = Math.min(buf.length, N - start);
  if (i1 <= i0) return;
  const ang = (clamp(pan, -1, 1) + 1) * PI * 0.25;
  const gl = Math.cos(ang), gr = Math.sin(ang);
  const gL = gain * gl, gR = gain * gr;
  for (let i = i0, j = start + i0; i < i1; i++, j++) {
    const v = buf[i];
    dryL[j] += v * gL;
    dryR[j] += v * gR;
    if (rev) { revBusL[j] += v * gL * rev; revBusR[j] += v * gR * rev; }
    if (dly) { dlyBusL[j] += v * gL * dly; dlyBusR[j] += v * gR * dly; }
  }
}

function mixStereo(L, R, startSec, gain, rev = 0, dly = 0, pan = 0) {
  if (gain <= 0 || Math.abs(gain) < 1e-6) return;
  const start = Math.round(startSec * SR);
  const i0 = Math.max(0, -start);
  const i1 = Math.min(L.length, N - start);
  if (i1 <= i0) return;
  const ang = (clamp(pan, -1, 1) + 1) * PI * 0.25;
  const pL = Math.cos(ang) * Math.SQRT2, pR = Math.sin(ang) * Math.SQRT2;
  for (let i = i0, j = start + i0; i < i1; i++, j++) {
    const l = L[i] * gain * pL, r = R[i] * gain * pR;
    dryL[j] += l; dryR[j] += r;
    if (rev) { revBusL[j] += l * rev; revBusR[j] += r * rev; }
    if (dly) { dlyBusL[j] += l * dly; dlyBusR[j] += r * dly; }
  }
}

// ───────────────────────────── biquad filters ─────────────────────────────
function biquad(arr, type, f0, Q = 0.707, gainDb = 0) {
  f0 = clamp(f0, 15, SR * 0.46);
  const w0 = TAU * f0 / SR;
  const cw = Math.cos(w0), sw = Math.sin(w0);
  const alpha = sw / (2 * Q);
  let b0, b1, b2, a0, a1, a2;
  if (type === 'lp') {
    b0 = (1 - cw) / 2; b1 = 1 - cw; b2 = (1 - cw) / 2;
    a0 = 1 + alpha; a1 = -2 * cw; a2 = 1 - alpha;
  } else if (type === 'hp') {
    b0 = (1 + cw) / 2; b1 = -(1 + cw); b2 = (1 + cw) / 2;
    a0 = 1 + alpha; a1 = -2 * cw; a2 = 1 - alpha;
  } else if (type === 'bp') {
    b0 = alpha; b1 = 0; b2 = -alpha;
    a0 = 1 + alpha; a1 = -2 * cw; a2 = 1 - alpha;
  } else { // high shelf
    const A = Math.pow(10, gainDb / 40);
    const s2 = 2 * Math.sqrt(A) * alpha;
    b0 = A * ((A + 1) + (A - 1) * cw + s2);
    b1 = -2 * A * ((A - 1) + (A + 1) * cw);
    b2 = A * ((A + 1) + (A - 1) * cw - s2);
    a0 = (A + 1) - (A - 1) * cw + s2;
    a1 = 2 * ((A - 1) - (A + 1) * cw);
    a2 = (A + 1) - (A - 1) * cw - s2;
  }
  b0 /= a0; b1 /= a0; b2 /= a0; a1 /= a0; a2 /= a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < arr.length; i++) {
    const x = arr[i];
    const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    arr[i] = y;
  }
}

// ───────────────────────────── oscillators ─────────────────────────────
function polyBlep(t, dt) {
  if (t < dt) { t /= dt; return t + t - t * t - 1; }
  if (t > 1 - dt) { t = (t - 1) / dt; return t * t + t + t + 1; }
  return 0;
}

function makeTable(harmonics, size = 2048) {
  const tab = new Float32Array(size + 1);
  let peak = 0;
  for (let i = 0; i < size; i++) {
    const p = TAU * i / size;
    let s = 0;
    for (let h = 0; h < harmonics.length; h++) s += harmonics[h] * Math.sin((h + 1) * p);
    tab[i] = s; peak = Math.max(peak, Math.abs(s));
  }
  for (let i = 0; i < size; i++) tab[i] /= peak;
  tab[size] = tab[0];
  return tab;
}

function tableRead(tab, p) {
  const x = p * (tab.length - 1);
  const i = x | 0;
  const f = x - i;
  return tab[i] + (tab[i + 1] - tab[i]) * f;
}

// ───────────────────────────── felt piano ─────────────────────────────
const pianoCache = new Map();
function makePiano(midi, vel = 0.8) {
  const bucket = Math.round(clamp(vel, 0.25, 1) * 4) / 4;
  const key = midi + ':' + bucket;
  if (pianoCache.has(key)) return pianoCache.get(key);
  const f = midiHz(midi);
  const dur = 3.6;
  const len = Math.floor(dur * SR);
  const out = new Float32Array(len);
  const B = 0.00018;
  const baseTau = clamp(3.2 - (midi - 36) * 0.027, 1.55, 3.2) * (0.84 + 0.25 * bucket);
  for (let n = 1; n <= 9; n++) {
    const ratio = n * Math.sqrt(1 + B * n * n);
    const fh = f * ratio;
    if (fh > 7600) break;
    const softness = (1.08 - bucket);
    const amp = Math.pow(n, -1.55) * Math.exp(-(n - 1) * 0.19 * softness) * (n === 1 ? 1 : 0.92);
    const tau = baseTau / (1 + 0.42 * (n - 1));
    const dec = Math.exp(-1 / (tau * SR));
    const w = TAU * fh / SR;
    let e = amp;
    for (let i = 0; i < len; i++) {
      out[i] += e * Math.sin(w * i);
      e *= dec;
    }
  }
  const attack = 0.004 + 0.009 * (1 - bucket);
  const r = rng(1000 + midi);
  let lp = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    let x = r() * 2 - 1;
    lp += 0.045 * (x - lp);
    const thump = lp * Math.exp(-t / 0.022) * 0.055;
    const env = (1 - Math.exp(-t / attack)) * (0.5 + 0.5 * Math.exp(-t / (baseTau * 2.3)));
    const rel = 1 - smooth(dur - 0.28, dur, t);
    out[i] = (out[i] * env + thump) * rel;
  }
  biquad(out, 'lp', Math.min(7600, 2150 + bucket * 3600 + f * 2.8), 0.7);
  let peak = 1e-9;
  for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(out[i]));
  for (let i = 0; i < len; i++) out[i] *= 0.86 / peak;
  pianoCache.set(key, out);
  return out;
}

// ───────────────────────────── glass celesta / star bells ─────────────────────────────
const glassCache = new Map();
function makeGlass(midi, vel = 0.8) {
  const bucket = Math.round(clamp(vel, 0.3, 1) * 4) / 4;
  const key = midi + ':' + bucket;
  if (glassCache.has(key)) return glassCache.get(key);
  const f = midiHz(midi);
  const dur = 3.1;
  const len = Math.floor(dur * SR);
  const out = new Float32Array(len);
  const ratios = [1, 2.003, 2.76, 4.07, 5.41, 8.93, 11.2];
  const amps = [1, 0.3, 0.17, 0.085, 0.05, 0.02, 0.01];
  const baseTau = clamp(1.85 - (midi - 72) * 0.022, 0.8, 1.85);
  for (let p = 0; p < ratios.length; p++) {
    const fh = f * ratios[p];
    if (fh > 10500) break;
    const amp = amps[p] * (0.45 + bucket * 0.55);
    const tau = baseTau / (1 + 0.48 * p);
    const dec = Math.exp(-1 / (tau * SR));
    const w = TAU * fh / SR;
    let e = amp;
    for (let i = 0; i < len; i++) {
      out[i] += e * Math.sin(w * i);
      e *= dec;
    }
  }
  const attack = 0.004;
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    out[i] *= (1 - Math.exp(-t / attack)) * (1 - smooth(dur - 0.3, dur, t));
  }
  biquad(out, 'lp', 8800, 0.7);
  let peak = 1e-9;
  for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(out[i]));
  for (let i = 0; i < len; i++) out[i] *= 0.85 / peak;
  glassCache.set(key, out);
  return out;
}

// ───────────────────────────── bowed string ensemble ─────────────────────────────
function synthStrings(midi, durSec, opts = {}) {
  const {
    gain = 0.1, attack = 0.5, release = 0.75, cutoff,
    width = 0.42, voices = 3, detune = 7, vib = 0.0032, pan = 0,
  } = opts;
  const f = midiHz(midi);
  const att = Math.min(attack, durSec * 0.65);
  const rel = release;
  const len = Math.floor((durSec + rel) * SR);
  const outL = new Float32Array(len), outR = new Float32Array(len);
  const pans = voices === 3 ? [-width, 0, width] : [-width, -width * 0.35, width * 0.35, width];
  const r = rng(Math.round(midi * 97 + durSec * 13 + width * 1000));
  const phase = new Float32Array(voices), inc = new Float32Array(voices);
  const vphase = new Float32Array(voices), vrate = new Float32Array(voices);
  const gl = new Float32Array(voices), gr = new Float32Array(voices);
  const cents = voices === 3 ? [-detune, 0.6, detune] : [-detune, -detune * 0.35, detune * 0.4, detune];
  const norm = 1 / Math.sqrt(voices);
  for (let v = 0; v < voices; v++) {
    phase[v] = r();
    inc[v] = f * Math.pow(2, cents[v] / 1200) / SR;
    vphase[v] = r() * TAU;
    vrate[v] = 4.6 + r() * 0.75;
    const a = (pans[v] + 1) * PI * 0.25;
    gl[v] = Math.cos(a) * norm; gr[v] = Math.sin(a) * norm;
  }
  const drift = 0.2 + r() * 0.18;
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    let l = 0, rr = 0;
    for (let v = 0; v < voices; v++) {
      let p = phase[v];
      const dt = inc[v] * (1 + vib * Math.sin(TAU * vrate[v] * t + vphase[v]) + 0.0011 * Math.sin(TAU * drift * t + v * 1.7));
      let s = 2 * p - 1 - polyBlep(p, dt);
      p += dt; if (p >= 1) p -= 1; phase[v] = p;
      l += s * gl[v]; rr += s * gr[v];
    }
    let e;
    if (t < att) e = smooth(0, 1, t / att);
    else if (t < durSec) e = 1;
    else e = 1 - smooth(0, 1, (t - durSec) / rel);
    const expr = 0.92 + 0.08 * Math.sin(TAU * 0.095 * t + midi * 0.31);
    e *= expr;
    outL[i] = l * e; outR[i] = rr * e;
  }
  let fc = cutoff ?? clamp(f * 5.4 + 640, 850, 4900);
  biquad(outL, 'lp', fc, 0.68); biquad(outR, 'lp', fc, 0.68);
  biquad(outL, 'hp', 32, 0.707); biquad(outR, 'hp', 32, 0.707);
  const normL = gain * Math.cos((clamp(pan, -1, 1) + 1) * PI * 0.25) * Math.SQRT2;
  const normR = gain * Math.sin((clamp(pan, -1, 1) + 1) * PI * 0.25) * Math.SQRT2;
  for (let i = 0; i < len; i++) { outL[i] *= normL; outR[i] *= normR; }
  return [outL, outR];
}

function synthSpiccato(midi, opts = {}) {
  const { gain = 0.1, width = 0.16, cutoff = 1350, pan = 0 } = opts;
  const f = midiHz(midi);
  const dur = 0.62;
  const len = Math.floor(dur * SR);
  const L = new Float32Array(len), R = new Float32Array(len);
  const r = rng(Math.round(midi * 53 + 17));
  const voices = 3;
  const pans = [-width, 0, width], cents = [-6, 0.5, 6];
  const phase = new Float32Array(voices), inc = new Float32Array(voices), gl = new Float32Array(voices), gr = new Float32Array(voices);
  for (let v = 0; v < voices; v++) {
    phase[v] = r(); inc[v] = f * Math.pow(2, cents[v] / 1200) / SR;
    const a = (pans[v] + 1) * PI * 0.25;
    gl[v] = Math.cos(a) / Math.sqrt(voices); gr[v] = Math.sin(a) / Math.sqrt(voices);
  }
  const tau = clamp(0.085 + f * 0.00032, 0.085, 0.19);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    let l = 0, rr = 0;
    for (let v = 0; v < voices; v++) {
      let p = phase[v]; const dt = inc[v];
      const s = 2 * p - 1 - polyBlep(p, dt);
      p += dt; if (p >= 1) p -= 1; phase[v] = p;
      l += s * gl[v]; rr += s * gr[v];
    }
    const e = (1 - Math.exp(-t / 0.006)) * Math.exp(-t / tau) * (1 - smooth(dur - 0.12, dur, t));
    L[i] = l * e; R[i] = rr * e;
  }
  biquad(L, 'lp', cutoff, 0.75); biquad(R, 'lp', cutoff, 0.75);
  biquad(L, 'hp', 45, 0.707); biquad(R, 'hp', 45, 0.707);
  const gL = gain * Math.cos((pan + 1) * PI * 0.25) * Math.SQRT2;
  const gR = gain * Math.sin((pan + 1) * PI * 0.25) * Math.SQRT2;
  for (let i = 0; i < len; i++) { L[i] *= gL; R[i] *= gR; }
  return [L, R];
}

// ───────────────────────────── warm French horn ─────────────────────────────
const hornTable = makeTable([1, 0.5, 0.25, 0.12, 0.055, 0.022, 0.01]);
function synthHorn(midi, durSec, opts = {}) {
  const { gain = 0.1, attack = 0.24, release = 0.5, cutoff, width = 0.28, pan = 0, swell = 0.16 } = opts;
  const f = midiHz(midi);
  const att = Math.min(attack, durSec * 0.55);
  const rel = release;
  const len = Math.floor((durSec + rel) * SR);
  const L = new Float32Array(len), R = new Float32Array(len);
  const r = rng(Math.round(midi * 181 + durSec * 31 + 9));
  const voices = 3, detune = [5, 0.4, -6], pans = [-width, 0, width];
  const phase = new Float32Array(voices), inc = new Float32Array(voices), vphase = new Float32Array(voices), vrate = new Float32Array(voices);
  const gl = new Float32Array(voices), gr = new Float32Array(voices);
  for (let v = 0; v < voices; v++) {
    phase[v] = r(); inc[v] = f * Math.pow(2, detune[v] / 1200) / SR;
    vphase[v] = r() * TAU; vrate[v] = 4.55 + r() * 0.4;
    const a = (pans[v] + 1) * PI * 0.25;
    gl[v] = Math.cos(a) / Math.sqrt(voices); gr[v] = Math.sin(a) / Math.sqrt(voices);
  }
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    let l = 0, rr = 0;
    for (let v = 0; v < voices; v++) {
      let p = phase[v];
      const dt = inc[v] * (1 + 0.0024 * Math.sin(TAU * vrate[v] * t + vphase[v]));
      const s = tableRead(hornTable, p);
      p += dt; if (p >= 1) p -= 1; phase[v] = p;
      l += s * gl[v]; rr += s * gr[v];
    }
    let e;
    if (t < att) e = smooth(0, 1, t / att);
    else if (t < durSec) e = 1;
    else e = 1 - smooth(0, 1, (t - durSec) / rel);
    if (t < durSec) e *= 0.9 + swell * smooth(att, Math.min(durSec, att + 1.8), t);
    L[i] = l * e; R[i] = rr * e;
  }
  const fc = cutoff ?? clamp(f * 4.1 + 320, 520, 2700);
  biquad(L, 'lp', fc, 0.78); biquad(R, 'lp', fc, 0.78);
  biquad(L, 'hp', 55, 0.707); biquad(R, 'hp', 55, 0.707);
  const gL = gain * Math.cos((pan + 1) * PI * 0.25) * Math.SQRT2;
  const gR = gain * Math.sin((pan + 1) * PI * 0.25) * Math.SQRT2;
  for (let i = 0; i < len; i++) { L[i] *= gL; R[i] *= gR; }
  return [L, R];
}

// ───────────────────────────── wordless choir pad ─────────────────────────────
const choirTableCache = new Map();
function makeChoirTable(midi) {
  if (choirTableCache.has(midi)) return choirTableCache.get(midi);
  const f = midiHz(midi);
  const maxH = Math.min(28, Math.floor(6200 / f));
  const harmonics = [];
  const G = (x, c, bw) => Math.exp(-0.5 * Math.pow((x - c) / bw, 2));
  for (let n = 1; n <= maxH; n++) {
    const x = f * n;
    let w = Math.pow(n, -1.05) * 0.10;
    w += Math.pow(n, -0.85) * (1.0 * G(x, 640, 125) + 0.55 * G(x, 1080, 170) + 0.27 * G(x, 2650, 250) + 0.10 * G(x, 3450, 330));
    harmonics.push(w);
  }
  const tab = makeTable(harmonics, 4096);
  choirTableCache.set(midi, tab);
  return tab;
}

function synthChoir(midi, durSec, opts = {}) {
  const { gain = 0.1, attack = 0.75, release = 0.95, width = 0.62, pan = 0 } = opts;
  const tab = makeChoirTable(midi);
  const f = midiHz(midi);
  const att = Math.min(attack, durSec * 0.55);
  const rel = release;
  const len = Math.floor((durSec + rel) * SR);
  const L = new Float32Array(len), R = new Float32Array(len);
  const r = rng(Math.round(midi * 211 + durSec * 7 + 3));
  const voices = 5;
  const detune = [-11, -5, 0.2, 5.4, 10.5];
  const pans = [-width, -width * 0.45, 0, width * 0.45, width];
  const phase = new Float32Array(voices), inc = new Float32Array(voices), vphase = new Float32Array(voices), vrate = new Float32Array(voices);
  const gl = new Float32Array(voices), gr = new Float32Array(voices);
  for (let v = 0; v < voices; v++) {
    phase[v] = r(); inc[v] = f * Math.pow(2, detune[v] / 1200) / SR;
    vphase[v] = r() * TAU; vrate[v] = 4.4 + r() * 0.8;
    const a = (pans[v] + 1) * PI * 0.25;
    gl[v] = Math.cos(a) / Math.sqrt(voices); gr[v] = Math.sin(a) / Math.sqrt(voices);
  }
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    let l = 0, rr = 0;
    for (let v = 0; v < voices; v++) {
      let p = phase[v];
      const dt = inc[v] * (1 + 0.0058 * Math.sin(TAU * vrate[v] * t + vphase[v]) + 0.0015 * Math.sin(0.19 * TAU * t + v));
      const s = tableRead(tab, p);
      p += dt; if (p >= 1) p -= 1; phase[v] = p;
      l += s * gl[v]; rr += s * gr[v];
    }
    let e;
    if (t < att) e = smooth(0, 1, t / att);
    else if (t < durSec) e = 1;
    else e = 1 - smooth(0, 1, (t - durSec) / rel);
    const breath = 0.9 + 0.1 * Math.sin(TAU * 0.11 * t + midi * 0.2);
    L[i] = l * e * breath; R[i] = rr * e * breath;
  }
  biquad(L, 'lp', 4800, 0.7); biquad(R, 'lp', 4800, 0.7);
  biquad(L, 'hp', 85, 0.707); biquad(R, 'hp', 85, 0.707);
  const gL = gain * Math.cos((pan + 1) * PI * 0.25) * Math.SQRT2;
  const gR = gain * Math.sin((pan + 1) * PI * 0.25) * Math.SQRT2;
  for (let i = 0; i < len; i++) { L[i] *= gL; R[i] *= gR; }
  return [L, R];
}

// ───────────────────────────── bass, pulse, timpani ─────────────────────────────
function synthSub(midi, durSec, attack = 0.16, release = 0.35) {
  const f = midiHz(midi);
  const len = Math.floor((durSec + release) * SR);
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    let e = t < attack ? smooth(0, 1, t / attack) : 1;
    if (t > durSec) e *= 1 - smooth(0, 1, (t - durSec) / release);
    const lfo = 0.92 + 0.08 * Math.sin(TAU * 0.13 * t);
    out[i] = (Math.sin(TAU * f * t) + 0.11 * Math.sin(TAU * 2 * f * t + 0.3)) * e * lfo;
  }
  return out;
}

function synthHeartbeat(midi, strength = 1) {
  const f0 = midiHz(midi);
  const dur = 1.15, len = Math.floor(dur * SR);
  const out = new Float32Array(len);
  const r = rng(Math.round(midi * 37 + 19));
  let phase = 0, noiseLp = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const f = f0 * (1 + 1.05 * Math.exp(-t / 0.032));
    phase += TAU * f / SR;
    const env = (1 - Math.exp(-t / 0.004)) * Math.exp(-t / 0.22);
    noiseLp += 0.028 * ((r() * 2 - 1) - noiseLp);
    const thump = noiseLp * Math.exp(-t / 0.03) * 1.35;
    out[i] = (Math.sin(phase) * 0.94 + 0.07 * Math.sin(2 * phase) + thump) * env * strength;
  }
  for (let i = 0; i < len; i++) out[i] *= 1 - smooth(dur - 0.12, dur, i / SR);
  let peak = 1e-9;
  for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(out[i]));
  for (let i = 0; i < len; i++) out[i] *= 0.94 / peak;
  return out;
}

function synthTimpani(midi, strength = 1) {
  const f0 = midiHz(midi);
  const dur = 2.4, len = Math.floor(dur * SR);
  const out = new Float32Array(len);
  const r = rng(Math.round(midi * 71 + 3));
  let lp = 0;
  const ratios = [1, 1.503, 1.98, 2.44, 2.94];
  const amps = [1, 0.42, 0.25, 0.12, 0.055];
  const phases = ratios.map(() => 0);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const glide = 1 + 0.018 * Math.exp(-t / 0.07);
    let s = 0;
    for (let p = 0; p < ratios.length; p++) {
      phases[p] += TAU * f0 * ratios[p] * glide / SR;
      const tau = 0.62 / (1 + 0.35 * p);
      s += amps[p] * Math.exp(-t / tau) * Math.sin(phases[p]);
    }
    let x = r() * 2 - 1; lp += 0.055 * (x - lp);
    const hit = lp * Math.exp(-t / 0.022) * 0.85;
    const env = 1 - Math.exp(-t / 0.008);
    out[i] = (s + hit) * env * (1 - smooth(dur - 0.25, dur, t));
  }
  biquad(out, 'lp', 1600, 0.7);
  let peak = 1e-9;
  for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(out[i]));
  for (let i = 0; i < len; i++) out[i] *= strength / peak;
  return out;
}

// ───────────────────────────── air, risers, impacts ─────────────────────────────
function makeSwell(durSec, seed = 1) {
  const len = Math.floor((durSec + 0.32) * SR);
  const L = new Float32Array(len), R = new Float32Array(len);
  const rL = rng(seed * 131 + 1), rR = rng(seed * 131 + 2);
  for (let i = 0; i < len; i++) { L[i] = rL() * 2 - 1; R[i] = rR() * 2 - 1; }
  biquad(L, 'hp', 650, 0.707); biquad(R, 'hp', 650, 0.707);
  biquad(L, 'lp', 7200, 0.707); biquad(R, 'lp', 7200, 0.707);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    let e;
    if (t < durSec) {
      const x = t / durSec;
      e = Math.pow(x, 3.4) * (0.85 + 0.15 * Math.sin(TAU * (2.0 + 2.0 * x) * t));
    } else e = 1 - smooth(durSec, durSec + 0.32, t);
    L[i] *= e * 0.38; R[i] *= e * 0.38;
  }
  return [L, R];
}

function makeImpact(seed = 1) {
  const dur = 3.2, len = Math.floor(dur * SR);
  const L = new Float32Array(len), R = new Float32Array(len);
  const rL = rng(seed * 313 + 5), rR = rng(seed * 313 + 9);
  for (let i = 0; i < len; i++) { L[i] = rL() * 2 - 1; R[i] = rR() * 2 - 1; }
  biquad(L, 'hp', 120, 0.707); biquad(R, 'hp', 120, 0.707);
  biquad(L, 'lp', 5200, 0.7); biquad(R, 'lp', 5200, 0.7);
  let boomPhase = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const bf = 44 + 28 * Math.exp(-t / 0.08);
    boomPhase += TAU * bf / SR;
    const boom = Math.sin(boomPhase) * Math.exp(-t / 0.72) * (1 - Math.exp(-t / 0.004)) * 0.55;
    const wash = Math.exp(-t / 1.15) * (1 - Math.exp(-t / 0.018));
    L[i] = L[i] * wash * 0.22 + boom;
    R[i] = R[i] * wash * 0.22 + boom;
  }
  let peak = 1e-9;
  for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
  for (let i = 0; i < len; i++) { L[i] *= 0.85 / peak; R[i] *= 0.85 / peak; }
  return [L, R];
}

// ───────────────────────────── composition data ─────────────────────────────
const CHORDS = {
  Dm: {
    name: 'Dm(add9)', bass: 38,
    arp: [50, 57, 64, 65, 69, 65, 64, 57],
    low: [38, 45, 50, 57], high: [62, 65, 69, 76],
    horn: [50, 57, 62, 69], choir: [50, 57, 65, 69], bell: [74, 81, 88],
  },
  Bb: {
    name: 'Bbmaj9', bass: 34,
    arp: [46, 53, 60, 62, 65, 62, 60, 53],
    low: [34, 41, 46, 53], high: [57, 62, 65, 69],
    horn: [46, 53, 58, 62], choir: [46, 53, 58, 65], bell: [74, 77, 84],
  },
  F: {
    name: 'Fmaj9', bass: 41,
    arp: [41, 48, 55, 57, 60, 57, 55, 48],
    low: [41, 48, 53, 57], high: [60, 64, 67, 69],
    horn: [53, 57, 60, 64], choir: [53, 57, 64, 69], bell: [72, 77, 79, 84],
  },
  C: {
    name: 'C(add9)', bass: 36,
    arp: [48, 55, 62, 64, 67, 64, 62, 55],
    low: [36, 43, 48, 55], high: [60, 62, 67, 72],
    horn: [48, 55, 60, 64], choir: [48, 55, 64, 67], bell: [72, 74, 79, 84],
  },
  Gm: {
    name: 'Gm9', bass: 43,
    arp: [43, 50, 57, 58, 62, 58, 57, 50],
    low: [43, 50, 55, 58], high: [62, 65, 69, 70],
    horn: [50, 55, 58, 62], choir: [50, 55, 58, 65], bell: [74, 77, 79, 86],
  },
  Asus: {
    name: 'Asus4', bass: 45,
    arp: [45, 52, 57, 62, 64, 62, 57, 52],
    low: [45, 52, 57, 62], high: [62, 64, 69, 74],
    horn: [45, 52, 57, 62], choir: [52, 57, 62, 69], bell: [74, 76, 81, 88],
  },
};

const CYCLE16 = ['Dm', 'Bb', 'F', 'C', 'Dm', 'Bb', 'Gm', 'Asus', 'Dm', 'Bb', 'F', 'C', 'Dm', 'Bb', 'F', 'C'];
const SEQ = [...CYCLE16, ...CYCLE16, ...CYCLE16.slice(0, 12), 'Bb', 'F', 'Gm', 'Dm'];
const chordAt = (bar) => CHORDS[SEQ[clamp(Math.floor(bar), 0, TOTAL_BARS - 1)]];

// Theme A (8 bars, begins at cycle bar 0) — Dm Bb F C | Dm Bb Gm Asus
const THEME_A = [
  [[0, 2, 69], [2, 1.5, 74], [3.5, 0.5, 72]],
  [[0, 1.5, 70], [1.5, 0.5, 69], [2, 2, 65]],
  [[0, 1, 67], [1, 1, 69], [2, 1, 72], [3, 1, 69]],
  [[0, 2, 74], [2, 1, 76], [3, 1, 72]],
  [[0, 1, 69], [1, 1, 72], [2, 2, 74]],
  [[0, 1.5, 77], [1.5, 0.5, 76], [2, 1, 74], [3, 1, 72]],
  [[0, 1.5, 70], [1.5, 0.5, 69], [2, 1, 67], [3, 1, 65]],
  [[0, 3, 69]],
];
// Theme B (8 bars, begins at cycle bar 8) — Dm Bb F C | Dm Bb F C
const THEME_B = [
  [[0, 2, 69], [2, 1.5, 74], [3.5, 0.5, 76]],
  [[0, 1.5, 77], [1.5, 1.5, 74], [3, 1, 72]],
  [[0, 1, 69], [1, 1, 72], [2, 2, 77]],
  [[0, 2, 76], [2, 1, 74], [3, 1, 72]],
  [[0, 1, 74], [1, 1, 77], [2, 2, 81]],
  [[0, 1.5, 77], [1.5, 0.5, 79], [2, 1, 77], [3, 1, 74]],
  [[0, 1.5, 72], [1.5, 0.5, 74], [2, 1, 76], [3, 1, 77]],
  [[0, 1, 76], [1, 1, 74], [2, 2, 72]],
];
// Theme C (8 bars, climax, cycle bar 0) — a wider, rising variant over Dm Bb F C Dm Bb Gm Asus
const THEME_C = [
  [[0, 1.5, 69], [1.5, 0.5, 72], [2, 1, 74], [3, 1, 77]],
  [[0, 1.5, 77], [1.5, 1.5, 74], [3, 1, 72]],
  [[0, 1, 69], [1, 1, 72], [2, 2, 77]],
  [[0, 2, 76], [2, 1, 74], [3, 1, 72]],
  [[0, 1, 74], [1, 1, 77], [2, 1.5, 81], [3.5, 0.5, 79]],
  [[0, 1.5, 77], [1.5, 0.5, 79], [2, 1, 77], [3, 1, 74]],
  [[0, 1, 70], [1, 1, 74], [2, 1.5, 79], [3.5, 0.5, 77]],
  [[0, 1.5, 76], [1.5, 0.5, 74], [2, 2, 76]],
];
const INTRO_CALL = [
  [[0, 1.5, 69], [2, 2, 74]],
  [[0, 1.5, 70], [2, 2, 77]],
  [[0, 1.5, 74], [2, 1.5, 70]],
  [[0, 3, 69]],
];
const OUTRO_MELODY = [
  [[0, 1.5, 74], [1.5, 0.5, 72], [2, 2, 70]],
  [[0, 1.5, 69], [1.5, 0.5, 72], [2, 2, 74]],
  [[0, 1.5, 74], [1.5, 0.5, 70], [2, 2, 67]],
  [[0, 1.5, 69], [1.5, 0.5, 65], [2, 2, 62]],
];

// Layer dynamics across 48 bars (bar 0 = opening, bar 32 = climax)
const ENV = {
  lowPad: [[0, .16], [4, .3], [8, .45], [12, .55], [16, .82], [20, .86], [24, .9], [28, .38], [29, .32], [30, .42], [31, .58], [32, .95], [36, .95], [39, .92], [40, .78], [42, .5], [44, .36], [46, .22], [47, .14]],
  highPad: [[0, .06], [4, .2], [8, .3], [12, .36], [16, .58], [20, .68], [24, .82], [28, .36], [29, .3], [30, .38], [31, .55], [32, .95], [36, .98], [39, .9], [40, .62], [42, .4], [44, .26], [47, .1]],
  horns: [[10, 0], [12, .2], [16, .5], [20, .58], [24, .72], [28, .05], [29, .05], [30, .15], [31, .3], [32, .86], [36, .9], [39, .82], [40, .5], [42, .3], [44, .22], [47, .1]],
  choir: [[22, 0], [24, .28], [27, .55], [28, .12], [29, .08], [30, .18], [31, .36], [32, .94], [36, .98], [39, .88], [40, .62], [43, .42], [44, .25], [45, .15], [46, 0], [47, 0]],
  pianoArp: [[0, .58], [2, .68], [4, .76], [8, .7], [12, .72], [16, .6], [20, .6], [24, .66], [28, .56], [30, .58], [31, .6], [32, .55], [36, .55], [39, .6], [40, .72], [43, .7], [44, .66], [46, .56], [47, .45]],
  pulse: [[11, 0], [12, .22], [15, .48], [16, .55], [23, .62], [24, .68], [27, .72], [28, 0], [30, 0], [31, .25], [32, .8], [39, .85], [40, .48], [42, .22], [43, 0], [47, 0]],
  subDrone: [[0, 0], [4, .05], [8, .09], [16, .12], [24, .15], [32, .19], [39, .2], [40, .15], [43, .09], [47, .06]],
  heartbeat: [[8, 0], [9, .08], [12, .13], [16, .2], [24, .25], [27, .3], [28, 0], [31.5, 0], [32, .3], [39, .34], [40, .15], [41, .08], [42, 0], [47, 0]],
  timpani: [[15, 0], [16, .35], [17, .14], [23, .16], [24, .34], [27, .4], [28, 0], [30.5, 0], [32, .55], [39, .6], [40, .4], [41, .16], [43, .08], [44, .05], [47, .15]],
  bells: [[1, 0], [2, .04], [4, .055], [8, .06], [16, .065], [24, .075], [28, .045], [30, .05], [31, .06], [32, .08], [39, .075], [40, .065], [44, .07], [46, .085], [47, .075]],
  halo: [[19, 0], [24, .3], [28, .45], [31, .55], [32, .95], [39, .95], [40, .65], [43, .35], [45, 0], [47, 0]],
};
const e = (name, bar) => piecewise(ENV[name], bar);

const jitter = (bar, k, amt = 0.006) => Math.sin(bar * 127.1 + k * 311.7) * amt;
const timeAt = (bar, beat = 0) => (bar * 4 + beat) * BEAT;

// ───────────────────────────── arrangement ─────────────────────────────

// 1) Felt-piano ostinato — the steady heartbeat of the whole piece
const ARP_ACCENT = [1.0, 0.62, 0.72, 0.83, 0.96, 0.76, 0.62, 0.55];
for (let bar = 0; bar < TOTAL_BARS; bar++) {
  const ch = chordAt(bar);
  const base = e('pianoArp', bar) * 0.148;
  for (let k = 0; k < 8; k++) {
    const midi = ch.arp[k];
    const g = base * ARP_ACCENT[k] * (bar >= 0 && bar < 2 ? 0.88 : 1);
    const pan = clamp(-0.10 + (midi - 57) * 0.021 + (k % 2 ? 0.075 : -0.075), -0.66, 0.66);
    mixMono(makePiano(midi, 0.55 + 0.35 * ARP_ACCENT[k]), timeAt(bar, k * 0.5) + jitter(bar, k), g, pan, 0.36, 0.10);
  }
}

// 2) Piano: foreshadowing call, theme statements, closing lullaby
function schedulePianoMelody(bars, startBar, transpose, gain, rev = 0.5, dly = 0.22) {
  for (let b = 0; b < bars.length; b++) {
    for (const [beat, dur, baseMidi] of bars[b]) {
      const midi = baseMidi + transpose;
      const bar = startBar + b;
      mixMono(makePiano(midi, 0.72), timeAt(bar, beat) + jitter(bar, beat + 91, 0.003), gain + (beat === 0 ? 0.012 : 0), clamp(-0.06 + (midi - 69) * 0.012, -0.3, 0.3), rev, dly);
    }
  }
}
for (let b = 0; b < 4; b++) {
  for (const [beat, dur, midi] of INTRO_CALL[b]) {
    mixMono(makePiano(midi, 0.64), timeAt(4 + b, beat), (0.076 + b * 0.012), clamp((midi - 69) * 0.012, -0.25, 0.25), 0.55, 0.25);
  }
}
schedulePianoMelody(THEME_A.slice(0, 4), 8, 0, 0.15);
schedulePianoMelody(THEME_B.slice(4, 8), 28, 0, 0.115, 0.55, 0.26);
schedulePianoMelody(OUTRO_MELODY, 44, 0, 0.15, 0.55, 0.28);

// 3) String chords — low celli/basses and high violas/violins, gently re-bowed each bar
for (let bar = 0; bar < TOTAL_BARS; bar++) {
  const ch = chordAt(bar);
  const lowG = e('lowPad', bar), hiG = e('highPad', bar);
  const lowPans = [-0.34, -0.12, 0.12, 0.34];
  for (let i = 0; i < ch.low.length; i++) {
    const midi = ch.low[i];
    const g = lowG * (i === 0 ? 0.068 : 0.06);
    const [L, R] = synthStrings(midi, 4 * BEAT * 0.985, {
      gain: g, attack: 0.52, release: 0.72, cutoff: clamp(midiHz(midi) * 4.8 + 560, 760, 2400), width: 0.32, pan: (lowPans[i] ?? 0) * 1.25,
    });
    mixStereo(L, R, timeAt(bar, -0.03), 1, 0.36, 0);
  }
  for (let i = 0; i < ch.high.length; i++) {
    const midi = ch.high[i];
    const g = hiG * (i === ch.high.length - 1 ? 0.041 : 0.05);
    const [L, R] = synthStrings(midi, 4 * BEAT * 0.985, {
      gain: g, attack: 0.58, release: 0.78, cutoff: clamp(midiHz(midi) * 6.4 + 1100, 1850, 6100), width: 0.46, pan: (lowPans[i] ?? 0) * 1.35,
    });
    mixStereo(L, R, timeAt(bar, -0.035), 1, 0.43, 0);
  }
}

// 4) String melodies
function scheduleStringTheme(bars, startBar, transpose, kind, gainFn, opts = {}) {
  for (let b = 0; b < bars.length; b++) {
    const bar = startBar + b;
    for (const [beat, durBeats, baseMidi] of bars[b]) {
      const midi = baseMidi + transpose;
      const g = gainFn(bar, beat, durBeats);
      const dur = durBeats * BEAT * 1.015;
      const cfg = kind === 'cello'
        ? { gain: g, attack: 0.13, release: 0.34, cutoff: 2250, width: 0.18, detune: 6, vib: 0.0045, pan: -0.08 }
        : { gain: g, attack: 0.16, release: 0.38, cutoff: 5100, width: 0.38, detune: 8, vib: 0.0047, pan: 0.05 };
      const [L, R] = synthStrings(midi, dur, { ...cfg, ...opts });
      mixStereo(L, R, timeAt(bar, beat) + jitter(bar, beat + 7, 0.003), 1, 0.43, 0);
    }
  }
}
scheduleStringTheme(THEME_A.slice(4, 8), 12, -12, 'cello', (bar) => lerp(0.10, 0.135, (bar - 12) / 3));
scheduleStringTheme(THEME_A, 16, 0, 'high', (bar, beat) => 0.132 + (bar >= 20 ? 0.008 : 0));
scheduleStringTheme(THEME_B.slice(0, 4), 24, 0, 'high', () => 0.072, { cutoff: 4300 });
scheduleStringTheme(THEME_B.slice(4, 8), 28, 0, 'high', (bar) => lerp(0.058, 0.118, clamp((bar - 28) / 3, 0, 1)), { attack: 0.22, cutoff: 4400 });
scheduleStringTheme(THEME_C, 32, 0, 'high', (bar, beat) => 0.152 + 0.012 * smooth(32, 36, bar) + (beat === 0 ? 0.006 : 0), { cutoff: 5300 });
// an octave-higher violin shimmer lifts the final four climax bars into the stars
scheduleStringTheme(THEME_C.slice(4, 8), 36, 12, 'high', (bar, beat, dur) => dur >= 1 ? 0.038 : 0.03, { cutoff: 4600, width: 0.46, attack: 0.2 });
scheduleStringTheme(THEME_B.slice(0, 4), 40, 0, 'high', (bar) => lerp(0.122, 0.09, (bar - 40) / 3), { cutoff: 4400 });

// 5) Horns — sustained harmony from bar 12, horn lead statements, then octave support in the climax
for (let bar = 12; bar < TOTAL_BARS; bar++) {
  const ch = chordAt(bar);
  const gBase = e('horns', bar);
  if (gBase <= 0.015) continue;
  const pans = [-0.3, -0.1, 0.14, 0.32];
  const padScale = (bar >= 24 && bar < 28) || (bar >= 32 && bar < 40) ? 0.75 : 1;
  for (let i = 0; i < ch.horn.length; i++) {
    const midi = ch.horn[i];
    const [L, R] = synthHorn(midi, 4 * BEAT * 0.98, {
      gain: 0.052 * gBase * padScale * (i === 0 ? 1.06 : 0.92), attack: 0.28, release: 0.55, width: 0.3, pan: (pans[i] ?? 0) * 1.25,
    });
    mixStereo(L, R, timeAt(bar, -0.02), 1, 0.45, 0);
  }
}
function scheduleHornTheme(bars, startBar, transpose, gainFn, opts = {}) {
  for (let b = 0; b < bars.length; b++) {
    const bar = startBar + b;
    for (const [beat, durBeats, baseMidi] of bars[b]) {
      const midi = baseMidi + transpose;
      const g = gainFn(bar, beat, durBeats);
      const [L, R] = synthHorn(midi, durBeats * BEAT * 0.97, {
        gain: g, attack: 0.15, release: 0.36, width: 0.25, pan: -0.1, cutoff: clamp(midiHz(midi) * 3.9 + 280, 550, 2200), swell: 0.12, ...opts,
      });
      mixStereo(L, R, timeAt(bar, beat), 1, 0.46, 0);
    }
  }
}
scheduleHornTheme(THEME_B.slice(0, 4), 24, -12, (bar) => lerp(0.118, 0.14, (bar - 24) / 3));
scheduleHornTheme(THEME_C, 32, -12, (bar) => 0.098 + 0.01 * smooth(32, 36, bar), { cutoff: 2000 });

// 6) Wordless choir — enters softly at bar 24, opens up for the climax, lingers into the release
for (let bar = 24; bar < 46; bar++) {
  const gBase = e('choir', bar);
  if (gBase <= 0.015) continue;
  const ch = chordAt(bar);
  const pans = [-0.42, -0.12, 0.14, 0.4];
  for (let i = 0; i < ch.choir.length; i++) {
    const midi = ch.choir[i];
    const [L, R] = synthChoir(midi, 4 * BEAT * 0.99, {
      gain: 0.048 * gBase * (i === 0 ? 0.92 : 1), attack: 0.78, release: 0.95, width: 0.56, pan: pans[i] ?? 0,
    });
    mixStereo(L, R, timeAt(bar, -0.05), 1, 0.55, 0);
  }
}

// 6b) High open-fifth halo — a luminous D/A shimmer that floats over the harmony
for (let bar = 20; bar < 45; bar++) {
  const hg = e('halo', bar);
  if (hg <= 0.012) continue;
  for (const [midi, amp, pan] of [[81, 0.03, -0.24], [86, 0.024, 0.26]]) {
    const [L, R] = synthStrings(midi, 4 * BEAT * 0.99, {
      gain: amp * hg, attack: 0.85, release: 1.05, cutoff: 6800, width: 0.48, detune: 6, vib: 0.0034, pan,
    });
    mixStereo(L, R, timeAt(bar, -0.06), 1, 0.56, 0);
  }
}

// 7) Sub bass drone
for (let bar = 4; bar < TOTAL_BARS; bar++) {
  const g = e('subDrone', bar);
  if (g <= 0.006) continue;
  const ch = chordAt(bar);
  const buf = synthSub(ch.bass, 4 * BEAT * 0.99, 0.16, 0.3);
  mixMono(buf, timeAt(bar, 0), g * 0.62, 0, 0, 0);
}

// 8) Low-string spiccato pulse — 3+3+2 accents give the repeating build its forward lean
const PULSE_ACCENT = [1.15, 0.62, 0.72, 1.0, 0.62, 0.72, 1.1, 0.62];
for (let bar = 12; bar < 43; bar++) {
  const gBase = e('pulse', bar);
  if (gBase <= 0.015) continue;
  const ch = chordAt(bar);
  const b = ch.bass;
  const notes = [b + 12, b + 12, b + 19, b + 12, b + 12, b + 19, b + 24, b + 19];
  for (let k = 0; k < 8; k++) {
    const g = gBase * PULSE_ACCENT[k] * 0.16;
    const [L, R] = synthSpiccato(notes[k], { gain: g, cutoff: 1320 + (bar >= 32 ? 320 : 0), width: 0.16, pan: -0.06 });
    mixStereo(L, R, timeAt(bar, k * 0.5) + jitter(bar, k + 31, 0.003), 1, 0.25, 0);
  }
}

// 9) Sub pulse / heartbeat
function scheduleHeart(bar, beat, strength) {
  const gBase = e('heartbeat', bar);
  if (gBase <= 0.006) return;
  const ch = chordAt(bar);
  const buf = synthHeartbeat(ch.bass, strength);
  mixMono(buf, timeAt(bar, beat), gBase * 0.92, 0, 0.03, 0);
}
for (let bar = 9; bar <= 43; bar++) {
  const g = e('heartbeat', bar);
  if (g <= 0.006) continue;
  if (bar <= 11) {
    scheduleHeart(bar, 0, 0.85);
  } else if (bar <= 27) {
    scheduleHeart(bar, 0, 1.0);
    scheduleHeart(bar, 2, 0.64);
    if (bar % 2 === 1 && bar >= 20) scheduleHeart(bar, 3.5, 0.38);
  } else if (bar === 28 || bar === 29) {
    // intentional breath
  } else if (bar <= 31) {
    // breath
  } else if (bar <= 39) {
    scheduleHeart(bar, 0, 1.0);
    scheduleHeart(bar, 1.5, 0.62);
    scheduleHeart(bar, 3, 0.82);
  } else if (bar <= 41) {
    scheduleHeart(bar, 0, bar === 40 ? 0.9 : 0.6);
  }
}

// 10) Timpani — hall-filling low drums, always restrained and tuned to the harmony
function scheduleTimp(bar, beat, strength, extra = 1) {
  const gBase = e('timpani', bar);
  if (gBase <= 0.004) return;
  const ch = chordAt(bar);
  const buf = synthTimpani(ch.bass, strength);
  mixMono(buf, timeAt(bar, beat), gBase * 0.42 * extra, -0.04, 0.32, 0);
}
for (let bar = 16; bar <= 44; bar++) {
  const g = e('timpani', bar);
  if (g <= 0.004) continue;
  if (bar <= 23) {
    scheduleTimp(bar, 0, 0.9);
    if (bar === 20 || bar === 22) scheduleTimp(bar, 3.5, 0.38);
  } else if (bar <= 27) {
    scheduleTimp(bar, 0, 1.0);
    if (bar % 2 === 1) scheduleTimp(bar, 3.5, 0.48);
  } else if (bar === 28 || bar === 29) {
    // silent
  } else if (bar === 30) {
    scheduleTimp(bar, 3.5, 0.38);
  } else if (bar === 31) {
    const ch = chordAt(bar);
    for (const [beat, st, extra] of [[0, 0.35, 0.3], [1.5, 0.5, 0.45], [2.5, 0.7, 0.65], [3.0, 0.85, 1.0], [3.5, 0.95, 1.6], [3.75, 1.0, 2.0]]) {
      mixMono(synthTimpani(ch.bass, st), timeAt(bar, beat), 0.42 * extra * 0.42, -0.04, 0.32, 0);
    }
  } else if (bar <= 39) {
    scheduleTimp(bar, 0, 1.0);
    scheduleTimp(bar, 3.0, 0.5);
    if (bar === 36 || bar === 38) scheduleTimp(bar, 1.5, 0.4);
  } else if (bar <= 41) {
    scheduleTimp(bar, 0, bar === 40 ? 0.9 : 0.55);
    if (bar === 40) scheduleTimp(bar, 2.5, 0.35);
  } else if (bar <= 44) {
    scheduleTimp(bar, 0, 0.75);
  }
}

// 11) Glass celesta / star bells — a few points of light hovering above the ostinato
for (let bar = 2; bar < TOTAL_BARS; bar++) {
  const gBase = e('bells', bar);
  if (gBase <= 0.006) continue;
  const ch = chordAt(bar);
  const b = ch.bell;
  const schedule = [];
  if (bar < 8) {
    schedule.push([1.5, b[0], 0.8, -0.28], [3.25, b[b.length - 1], 0.55, 0.3]);
  } else if (bar < 44) {
    schedule.push([0, b[0], 0.95, -0.32], [1.5, b[1], 0.7, 0.28], [2.75, b[2], 0.82, -0.12]);
    if (b.length > 3) schedule.push([3.5, b[3], 0.54, 0.38]);
    if (bar >= 28) schedule.push([1.25, b[1] + 12, 0.44, 0.24]);
  } else {
    schedule.push([0.5, b[0], 0.9, -0.3], [2.25, b[2], 0.7, 0.3]);
    if (bar === 47) schedule.push([3.1, b[1], 0.55, 0.12]);
  }
  for (const [beat, midi, strength, pan] of schedule) {
    mixMono(makeGlass(midi, 0.7), timeAt(bar, beat) + jitter(bar, beat + 55, 0.004), gBase * strength * 1.9, pan * 1.15, 0.52, 0.32);
  }
}

// 12) Risers, hall impacts — the arrivals at bars 16, 24, 32, 40, 44
for (const [endBar, durBars, gain] of [[16, 1.6, 0.15], [24, 1.0, 0.12], [32, 2.0, 0.25], [40, 1.0, 0.18], [44, 0.8, 0.08]]) {
  const [L, R] = makeSwell(durBars * BAR, Math.round(endBar * 3 + 1));
  mixStereo(L, R, timeAt(endBar, 0) - durBars * BAR, gain, 0.35, 0);
}
for (const [bar, gain] of [[16, 0.20], [24, 0.17], [32, 0.34], [40, 0.26], [44, 0.12]]) {
  const [L, R] = makeImpact(bar);
  mixStereo(L, R, timeAt(bar, 0), gain, 0.18, 0);
}

// A breath of night air — extremely quiet, decorrelated stereo noise at the edge of hearing
{
  const rL = rng(817), rR = rng(991);
  const airL = new Float32Array(N), airR = new Float32Array(N);
  for (let i = 0; i < N; i++) { airL[i] = rL() * 2 - 1; airR[i] = rR() * 2 - 1; }
  biquad(airL, 'hp', 1100, 0.6); biquad(airR, 'hp', 1100, 0.6);
  biquad(airL, 'lp', 9800, 0.6); biquad(airR, 'lp', 9800, 0.6);
  for (let i = 0; i < N; i++) {
    const t = i / SR;
    const bar = t / BAR;
    const sw = 0.6 + 0.4 * Math.sin(TAU * 0.031 * t + 0.7);
    const g = 0.0090 * (0.12 + 0.88 * smooth(8, 32, bar)) * sw;
    dryL[i] += airL[i] * g; dryR[i] += airR[i] * g;
  }
}

console.log('Arrangement mixed. dry RMS:', rms(dryL).toFixed(5), rms(dryR).toFixed(5));

// ───────────────────────────── stereo hall reverb (12-line FDN) ─────────────────────────────
function fdnReverb(inL, inR, opts = {}) {
  const { rt60 = 4.3, damp = 0.26, preDelayMs = 34, highpass = 110 } = opts;
  const sendL = new Float32Array(inL);
  const sendR = new Float32Array(inR);
  biquad(sendL, 'hp', highpass, 0.707); biquad(sendR, 'hp', highpass, 0.707);
  biquad(sendL, 'lp', 9600, 0.7); biquad(sendR, 'lp', 9600, 0.7);
  const outL = new Float32Array(N), outR = new Float32Array(N);
  const pre = Math.round(preDelayMs * SR / 1000);
  const M = 12;
  const delaysMs = [31.7, 37.1, 41.9, 47.3, 53.9, 59.3, 67.1, 71.9, 79.7, 83.3, 93.1, 103.7];
  const lines = delaysMs.map((ms) => ({
    buf: new Float32Array(Math.round(ms * SR / 1000)), pos: 0, lp: 0,
    gain: Math.pow(10, -3 * (ms / 1000) / rt60),
  }));
  const c = new Float32Array(M), s = new Float32Array(M);
  const norm = 1 / Math.sqrt(M / 2);
  for (let j = 0; j < M; j++) { c[j] = Math.cos(TAU * j / M) * norm; s[j] = Math.sin(TAU * j / M) * norm; }
  const y = new Float32Array(M);
  const twoOverM = 2 / M;
  const gWet = 0.8;
  for (let n = 0; n < N; n++) {
    const src = n - pre;
    const inl = src >= 0 ? sendL[src] : 0;
    const inr = src >= 0 ? sendR[src] : 0;
    let sum = 0, ol = 0, or = 0;
    for (let j = 0; j < M; j++) {
      const line = lines[j];
      const x = line.buf[line.pos];
      line.lp += damp * (x - line.lp);
      const yy = line.lp * line.gain;
      y[j] = yy; sum += yy;
      ol += yy * c[j]; or += yy * s[j];
    }
    outL[n] = ol * gWet; outR[n] = or * gWet;
    for (let j = 0; j < M; j++) {
      const line = lines[j];
      const input = (inl * c[j] + inr * s[j]);
      const fb = y[j] - twoOverM * sum;
      line.buf[line.pos] = input + fb;
      line.pos++; if (line.pos >= line.buf.length) line.pos = 0;
    }
  }
  // early reflections
  const taps = [
    [0.029, 0.13, -0.55], [0.043, 0.11, 0.62], [0.061, 0.09, -0.28], [0.079, 0.08, 0.45],
    [0.101, 0.065, -0.68], [0.127, 0.055, 0.7], [0.163, 0.042, 0.2],
  ];
  for (const [sec, amp, pan] of taps) {
    const d = Math.round(sec * SR);
    const a = (pan + 1) * PI * 0.25;
    const gl = Math.cos(a) * Math.SQRT2 * amp, gr = Math.sin(a) * Math.SQRT2 * amp;
    for (let n = d; n < N; n++) {
      const l = sendL[n - d], r = sendR[n - d];
      outL[n] += (l * 0.8 + r * 0.2) * gl;
      outR[n] += (r * 0.8 + l * 0.2) * gr;
    }
  }
  return [outL, outR];
}

// Two independent 8-line feedback delay networks (one per ear) give the hall a
// genuinely wide, decorrelated tail while keeping the mono sum intact.
function fdnReverbStereo(inL, inR, opts = {}) {
  const { rt60 = 4.3, damp = 0.25, preDelayMs = 34, highpass = 115 } = opts;
  const sendL = new Float32Array(inL), sendR = new Float32Array(inR);
  biquad(sendL, 'hp', highpass, 0.707); biquad(sendR, 'hp', highpass, 0.707);
  biquad(sendL, 'lp', 9600, 0.7); biquad(sendR, 'lp', 9600, 0.7);
  const outL = new Float32Array(N), outR = new Float32Array(N);
  const pre = Math.round(preDelayMs * SR / 1000);
  const makeBank = (delaysMs) => {
    const M = delaysMs.length;
    const lines = delaysMs.map((ms) => ({
      buf: new Float32Array(Math.round(ms * SR / 1000)), pos: 0, lp: 0,
      gain: Math.pow(10, -3 * (ms / 1000) / rt60),
    }));
    const signs = new Float32Array(M);
    for (let j = 0; j < M; j++) signs[j] = j % 2 === 0 ? 1 : -1;
    return { lines, signs, y: new Float32Array(M), M, twoOverM: 2 / M };
  };
  const bankL = makeBank([31.7, 41.9, 53.9, 67.1, 79.7, 93.1, 109.1, 127.7]);
  const bankR = makeBank([33.1, 43.3, 55.7, 69.1, 83.3, 97.9, 113.3, 131.9]);
  const stepBank = (bank, input, isLeft, n) => {
    let sum = 0;
    for (let j = 0; j < bank.M; j++) {
      const line = bank.lines[j];
      const x = line.buf[line.pos];
      line.lp += damp * (x - line.lp);
      const yy = line.lp * line.gain;
      bank.y[j] = yy; sum += yy;
    }
    let out = 0;
    for (let j = 0; j < bank.M; j++) out += bank.y[j] * bank.signs[j];
    out *= 1 / Math.sqrt(bank.M);
    for (let j = 0; j < bank.M; j++) {
      const line = bank.lines[j];
      line.buf[line.pos] = input * bank.signs[j] + bank.y[j] - bank.twoOverM * sum;
      line.pos++; if (line.pos >= line.buf.length) line.pos = 0;
    }
    return out;
  };
  for (let n = 0; n < N; n++) {
    const src = n - pre;
    const l = src >= 0 ? sendL[src] : 0, r = src >= 0 ? sendR[src] : 0;
    const wl = stepBank(bankL, l + r * 0.1, true, n);
    const wr = stepBank(bankR, r + l * 0.1, false, n);
    outL[n] = (wl * 0.94 + wr * 0.06) * 0.86;
    outR[n] = (wr * 0.94 + wl * 0.06) * 0.86;
  }
  const taps = [
    [0.029, 0.13, -0.58], [0.043, 0.11, 0.66], [0.061, 0.09, -0.3], [0.079, 0.08, 0.48],
    [0.101, 0.065, -0.72], [0.127, 0.055, 0.74], [0.163, 0.042, 0.22],
  ];
  for (const [sec, amp, pan] of taps) {
    const d = Math.round(sec * SR);
    const a = (pan + 1) * PI * 0.25;
    const gl = Math.cos(a) * Math.SQRT2 * amp, gr = Math.sin(a) * Math.SQRT2 * amp;
    for (let n = d; n < N; n++) {
      const l = sendL[n - d], r = sendR[n - d];
      outL[n] += (l * 0.85 + r * 0.15) * gl;
      outR[n] += (r * 0.85 + l * 0.15) * gr;
    }
  }
  return [outL, outR];
}

console.time('reverb');
const [revWetL, revWetR] = fdnReverbStereo(revBusL, revBusR);
console.timeEnd('reverb');
{
  let c = 0, ml = 0, mr = 0;
  for (let i = 0; i < N; i++) { c += revWetL[i] * revWetR[i]; ml += revWetL[i] ** 2; mr += revWetR[i] ** 2; }
  console.log('Reverb stereo correlation:', (c / Math.sqrt(ml * mr + 1e-20)).toFixed(3));
}

// ───────────────────────────── ping-pong delay for piano & bells ─────────────────────────────
function pingPong(inL, inR, delaySec = 0.625, feedback = 0.3) {
  const sL = new Float32Array(inL), sR = new Float32Array(inR);
  biquad(sL, 'hp', 230, 0.707); biquad(sR, 'hp', 230, 0.707);
  biquad(sL, 'lp', 4200, 0.7); biquad(sR, 'lp', 4200, 0.7);
  const d = Math.round(delaySec * SR);
  const bufL = new Float32Array(d), bufR = new Float32Array(d);
  const outL = new Float32Array(N), outR = new Float32Array(N);
  let pos = 0, fbL = 0, fbR = 0;
  for (let n = 0; n < N; n++) {
    const rl = bufL[pos], rr = bufR[pos];
    outL[n] = rr * 0.75;
    outR[n] = rl * 0.75;
    fbL += 0.28 * (rl - fbL); fbR += 0.28 * (rr - fbR);
    bufL[pos] = sL[n] * 0.55 + fbR * feedback;
    bufR[pos] = sR[n] * 0.55 + fbL * feedback;
    pos++; if (pos >= d) pos = 0;
  }
  return [outL, outR];
}
const [dlyWetL, dlyWetR] = pingPong(dlyBusL, dlyBusR);

// ───────────────────────────── balance, master EQ, fades & normalisation ─────────────────────────────
const dryRms = Math.sqrt((rms(dryL) ** 2 + rms(dryR) ** 2) / 2);
const revRms = Math.sqrt((rms(revWetL) ** 2 + rms(revWetR) ** 2) / 2);
const dlyRms = Math.sqrt((rms(dlyWetL) ** 2 + rms(dlyWetR) ** 2) / 2);
const revReturn = (dryRms * 0.42) / Math.max(1e-9, revRms);
const dlyReturn = (dryRms * 0.085) / Math.max(1e-9, dlyRms);
console.log('RMS dry / revWet / dlyWet:', dryRms.toFixed(5), revRms.toFixed(5), dlyRms.toFixed(5), 'returns', revReturn.toFixed(4), dlyReturn.toFixed(4));

const mixL = new Float32Array(N), mixR = new Float32Array(N);
for (let i = 0; i < N; i++) {
  mixL[i] = dryL[i] + revWetL[i] * revReturn + dlyWetL[i] * dlyReturn;
  mixR[i] = dryR[i] + revWetR[i] * revReturn + dlyWetR[i] * dlyReturn;
}

// gentle master bus tone shaping
biquad(mixL, 'hp', 24, 0.707); biquad(mixR, 'hp', 24, 0.707);
biquad(mixL, 'hs', 8500, 0.707, 0.8); biquad(mixR, 'hs', 8500, 0.707, 0.8);

// opening / closing fades (zero at both edges → click-free loop point)
const fadeIn = 0.7, fadeOut = 3.1;
for (let i = 0; i < N; i++) {
  const t = i / SR;
  let f = 1;
  if (t < fadeIn) f *= smooth(0, 1, t / fadeIn);
  if (t > DURATION - fadeOut) f *= 1 - smooth(0, 1, (t - (DURATION - fadeOut)) / fadeOut);
  mixL[i] *= f; mixR[i] *= f;
}

let peak = 0;
for (let i = 0; i < N; i++) peak = Math.max(peak, Math.abs(mixL[i]), Math.abs(mixR[i]));
const masterGain = Math.pow(10, -1.1 / 20) / peak;
for (let i = 0; i < N; i++) { mixL[i] *= masterGain; mixR[i] *= masterGain; }
peak *= masterGain;
console.log('Master peak:', db(peak).toFixed(2), 'dBFS, master gain', masterGain.toFixed(3));

// ───────────────────────────── EBU R128 integrated loudness (BS.1770) ─────────────────────────────
function integratedLoudness(L, R) {
  const kL = new Float32Array(L), kR = new Float32Array(R);
  const shelfB = [1.53512485958697, -2.69169618940638, 1.19839281085285];
  const shelfA = [1, -1.69065929318241, 0.73248077421585];
  const hpB = [1, -2, 1], hpA = [1, -1.99004745483398, 0.99007225036621];
  const filt = (arr, b, a) => {
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < arr.length; i++) {
      const x = arr[i], y = b[0] * x + b[1] * x1 + b[2] * x2 - a[1] * y1 - a[2] * y2;
      x2 = x1; x1 = x; y2 = y1; y1 = y; arr[i] = y;
    }
  };
  filt(kL, shelfB, shelfA); filt(kR, shelfB, shelfA);
  filt(kL, hpB, hpA); filt(kR, hpB, hpA);
  const block = Math.round(0.4 * SR), step = Math.round(0.1 * SR);
  const powers = [];
  for (let s = 0; s + block <= kL.length; s += step) {
    let sum = 0;
    for (let i = s; i < s + block; i++) sum += kL[i] * kL[i] + kR[i] * kR[i];
    powers.push(sum / block);
  }
  const loud = (p) => -0.691 + 10 * Math.log10(Math.max(1e-15, p));
  const absGate = powers.filter((p) => loud(p) > -70);
  const ungated = loud(absGate.reduce((a, b) => a + b, 0) / absGate.length);
  const relGate = absGate.filter((p) => loud(p) > ungated - 10);
  return loud(relGate.reduce((a, b) => a + b, 0) / relGate.length);
}
const lufs = integratedLoudness(mixL, mixR);
console.log('Integrated loudness:', lufs.toFixed(2), 'LUFS');

// section diagnostics (4-bar blocks)
for (let b = 0; b < TOTAL_BARS; b += 4) {
  const i0 = Math.round((b * 4 * BEAT) * SR), i1 = Math.round(((b + 4) * 4 * BEAT) * SR);
  let s = 0, p = 0, corr = 0, ml = 0, mr = 0;
  for (let i = i0; i < i1; i++) {
    const l = mixL[i], r = mixR[i]; s += l * l + r * r; p = Math.max(p, Math.abs(l), Math.abs(r)); corr += l * r; ml += l * l; mr += r * r;
  }
  const rr = Math.sqrt(s / (2 * (i1 - i0)));
  console.log(`bars ${String(b + 1).padStart(2)}–${String(b + 4).padStart(2)}  RMS ${db(rr).toFixed(1)} dBFS  peak ${db(p).toFixed(1)} dBFS  L/R corr ${(corr / Math.sqrt(ml * mr + 1e-20)).toFixed(2)}`);
}

// stereo correlation overall
{
  let corr = 0, ml = 0, mr = 0;
  for (let i = 0; i < N; i++) { corr += mixL[i] * mixR[i]; ml += mixL[i] * mixL[i]; mr += mixR[i] * mixR[i]; }
  console.log('Overall stereo correlation:', (corr / Math.sqrt(ml * mr + 1e-20)).toFixed(3), 'L/R RMS:', rms(mixL).toFixed(4), rms(mixR).toFixed(4), Math.sqrt((rms(mixL) ** 2 + rms(mixR) ** 2) / 2).toFixed(4));
}

// ───────────────────────────── write 24-bit WAV ─────────────────────────────
function writeWav24(file, L, R, sampleRate) {
  const bytesPerSample = 3, channels = 2;
  const dataBytes = L.length * channels * bytesPerSample;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + dataBytes, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(channels, 22);
  buf.writeUInt32LE(sampleRate, 24); buf.writeUInt32LE(sampleRate * channels * bytesPerSample, 28);
  buf.writeUInt16LE(channels * bytesPerSample, 32); buf.writeUInt16LE(24, 34);
  buf.write('data', 36); buf.writeUInt32LE(dataBytes, 40);
  let off = 44;
  const dither = rng(20261223);
  for (let i = 0; i < L.length; i++) {
    for (const x of [L[i], R[i]]) {
      const v = clamp(x + (dither() - dither()) / 8388608, -1, 0.9999999);
      const n = Math.round(v * 8388607);
      buf.writeIntLE(n, off, 3); off += 3;
    }
  }
  fs.writeFileSync(file, buf);
}
const wavPath = path.join(OUT_DIR, 'sky-city-music.wav');
writeWav24(wavPath, mixL, mixR, SR);
console.log('Wrote', wavPath, (fs.statSync(wavPath).size / 1048576).toFixed(1), 'MiB, duration', DURATION.toFixed(2), 's');

const report = {
  title: '星河渐起 · Where the Stars Rise',
  composer: 'Original procedural score for 空中之城',
  bpm: BPM, key: 'D minor', bars: TOTAL_BARS, duration: DURATION, sampleRate: SR,
  lufs: Number(lufs.toFixed(2)), peakDb: Number(db(peak).toFixed(2)),
  layout: 'bars 1–4 prelude / 5–8 piano call / 9–12 Theme A piano / 13–16 cello + horns + pulse / 17–24 high strings swell / 25–28 horn lead + choir / 29–32 breath + piano theme / 33–40 full climax / 41–44 release / 45–48 piano outro',
  motif: 'Original 8th-note ostinato and A/B/C melodies; no quoted or sampled material.',
  layers: ['felt piano ostinato', 'string ensemble', 'horn', 'wordless choir', 'sub bass', 'low-string spiccato pulse', 'timpani', 'glass celesta', 'noise risers & impacts'],
};
fs.writeFileSync(path.join(OUT_DIR, 'sky-city-music.report.json'), JSON.stringify(report, null, 2) + '\n');
