import * as THREE from 'three';
import { makeRng, makeGlowTexture, makeStreakTexture, fbm, hdr } from './utils.js';

export const BAND_NORMAL = new THREE.Vector3(-0.611, -0.746, -0.262).normalize();
export const CORE_DIR = new THREE.Vector3(0.023, 0.314, -0.949).normalize();
export const MOON_DIR = new THREE.Vector3(-0.4, 0.39, -0.83).normalize();

export function createSky({ scene, camera, enableMeteor = true }) {
  const group = new THREE.Group();
  group.name = 'sky';
  scene.add(group);

  const uniforms = {
    uTime: { value: 0 },
    uZenith: { value: new THREE.Color('#03051a') },
    uMid: { value: new THREE.Color('#0a1140') },
    uHorizon: { value: new THREE.Color('#241f52') },
    uGlowA: { value: new THREE.Color('#bd6181') },
    uGlowB: { value: new THREE.Color('#2c6b88') },
    uBandNormal: { value: BAND_NORMAL.clone() },
    uCoreDir: { value: CORE_DIR.clone() },
  };

  // ---------------- sky dome ----------------
  const skyMat = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform vec3 uZenith, uMid, uHorizon, uGlowA, uGlowB, uBandNormal, uCoreDir;
      uniform float uTime;
      varying vec3 vDir;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }
      float noise2(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
                   mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x), u.y);
      }
      float fbm(vec2 p) {
        float s = 0.0, a = 0.5;
        mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
        for (int i = 0; i < 5; i++) {
          s += a * noise2(p);
          p = m * p + 2.7;
          a *= 0.5;
        }
        return s;
      }

      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        float az = atan(d.x, -d.z);

        vec3 col = mix(uHorizon, uMid, smoothstep(-0.03, 0.26, h));
        col = mix(col, uZenith, smoothstep(0.10, 0.80, h));

        // warm twilight remnant on the left horizon
        float gl = exp(-pow((az + 0.85) / 0.60, 2.0)) * exp(-max(h, 0.0) * 9.0);
        col += uGlowA * gl * 0.55;
        // cool counter glow on the right
        float gr = exp(-pow((az - 0.95) / 0.75, 2.0)) * exp(-max(h, 0.0) * 8.0);
        col += uGlowB * gr * 0.45;
        // thin low haze band
        col += uGlowA * 0.035 * exp(-max(h, 0.0) * 20.0);

        // ---------------- milky way ----------------
        vec3 bn = normalize(uBandNormal);
        vec3 bu = normalize(cross(bn, vec3(0.0, 1.0, 0.0)));
        vec3 bv = cross(bu, bn);
        float lat = dot(d, bn);
        vec2 bp = vec2(dot(d, bu), dot(d, bv));
        vec3 coreD = normalize(uCoreDir);
        float coreSpot = exp(-pow(distance(d, coreD) / 0.33, 2.0));

        float w1 = fbm(bp * 2.2 + 3.7);
        float w2 = fbm(bp * 5.1 + 8.2);
        float latW = lat + (w1 - 0.5) * 0.09 + (w2 - 0.5) * 0.025;
        float width = mix(0.038, 0.095, coreSpot);
        float band = exp(-pow(latW / width, 2.0));
        float outer = exp(-pow(latW / (width * 2.8), 2.0));

        float cloudA = fbm(bp * 2.3 + 13.1);
        float cloudB = fbm(bp * 5.6 + 4.2);
        float cloudC = fbm(bp * 12.0 + 8.8);
        float cloudD = fbm(bp * 26.0 + 1.3);
        float f1 = cloudA * 0.44 + cloudB * 0.30 + cloudC * 0.18 + cloudD * 0.08;
        float structure = smoothstep(0.40, 0.60, f1);
        float fine = smoothstep(0.42, 0.62, cloudC * 0.55 + cloudD * 0.45);

        // dark dust lanes / great rift
        float laneOff = (1.0 - coreSpot) * 0.045 - 0.015;
        float rift1 = smoothstep(0.50, 0.62, fbm(bp * 3.8 + vec2(7.3, 1.9) + (w1 - 0.5) * 1.2));
        float rift2 = smoothstep(0.55, 0.66, fbm(bp * 7.2 + vec2(1.7, 9.2)));
        float lane1 = exp(-pow((latW - laneOff) / (width * 0.36), 2.0));
        float lane2 = exp(-pow((latW + 0.045 + (cloudC - 0.5) * 0.05) / (width * 0.22), 2.0));
        float dust = clamp(1.0 - 0.78 * rift1 * lane1 * (0.55 + 0.45 * cloudD)
                              - 0.55 * rift2 * lane2, 0.16, 1.0);

        float mw = band * (0.10 + 1.05 * structure) * (0.65 + 0.55 * fine) * dust;
        mw *= 1.0 + 1.3 * coreSpot;

        vec3 mwCool = vec3(0.10, 0.20, 0.62);
        vec3 mwMid  = vec3(0.34, 0.22, 0.62);
        vec3 mwWarm = vec3(0.80, 0.48, 0.36);
        vec3 mwCol = mix(mwCool, mwMid, smoothstep(0.15, 0.65, structure));
        mwCol = mix(mwCol, mwWarm, clamp(coreSpot * 1.15 + (cloudB - 0.48) * 0.8, 0.0, 1.0));
        float knots = smoothstep(0.55, 0.75, fbm(bp * 9.0 + 21.0)) * band * dust;
        mwCol = mix(mwCol, vec3(0.95, 0.42, 0.50), knots * 0.45);

        float horizonFade = smoothstep(-0.02, 0.12, h);
        col += mwCol * mw * (0.32 + 0.62 * coreSpot) * horizonFade * 0.86;
        col += mix(vec3(0.05, 0.08, 0.24), vec3(0.18, 0.13, 0.24), coreSpot * 0.5)
             * outer * (0.15 + 0.35 * cloudA) * horizonFade * 0.45;

        col += (hash21(gl_FragCoord.xy + uTime) - 0.5) * 0.0012;
        gl_FragColor = vec4(max(col, 0.0), 1.0);
      }
    `,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(520, 72, 48), skyMat);
  dome.renderOrder = -100;
  dome.frustumCulled = false;
  group.add(dome);

  // ---------------- stars ----------------
  const starUniforms = {
    uTime: { value: 0 },
    uScale: { value: 1.0 },
  };
  const starVert = /* glsl */ `
    attribute float aSize;
    attribute float aPhase;
    attribute vec3 aColor;
    attribute float aSpike;
    uniform float uTime;
    uniform float uScale;
    varying vec3 vColor;
    varying float vPhase;
    varying float vSpike;
    void main() {
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * mv;
      float tw = 0.82 + 0.18 * sin(uTime * 1.2 + aPhase * 41.0);
      gl_PointSize = aSize * uScale * tw;
      vColor = aColor;
      vPhase = aPhase;
      vSpike = aSpike;
    }
  `;
  const starFrag = /* glsl */ `
    precision highp float;
    uniform float uTime;
    varying vec3 vColor;
    varying float vPhase;
    varying float vSpike;
    void main() {
      vec2 p = gl_PointCoord * 2.0 - 1.0;
      float r = length(p);
      if (r > 1.0) discard;
      float core = exp(-r * r * 16.0);
      float halo = exp(-r * r * 3.5) * 0.22;
      float spikes = 0.0;
      if (vSpike > 0.0) {
        float sx = exp(-abs(p.x) * 38.0) * exp(-abs(p.y) * 4.5);
        float sy = exp(-abs(p.y) * 38.0) * exp(-abs(p.x) * 4.5);
        spikes = (sx + sy) * vSpike * 0.85;
      }
      float a = core + halo + spikes;
      float tw = 0.84 + 0.16 * sin(uTime * 2.1 + vPhase * 57.0);
      gl_FragColor = vec4(vColor * a * tw, 1.0);
    }
  `;
  const starMat = new THREE.ShaderMaterial({
    uniforms: starUniforms,
    vertexShader: starVert,
    fragmentShader: starFrag,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: true,
    fog: false,
  });

  {
    const rand = makeRng(2024);
    const N = 2600;
    const pos = new Float32Array(N * 3);
    const col = new Float32Array(N * 3);
    const size = new Float32Array(N);
    const phase = new Float32Array(N);
    const spike = new Float32Array(N);
    const palettes = [
      [0.72, 0.82, 1.0],
      [0.86, 0.9, 1.0],
      [1.0, 0.96, 0.88],
      [1.0, 0.84, 0.68],
      [1.0, 0.76, 0.72],
    ];
    for (let i = 0; i < N; i++) {
      const y = -0.06 + rand() * 1.08;
      const phi = rand() * Math.PI * 2;
      const rr = Math.sqrt(Math.max(0, 1 - y * y));
      const R = 460;
      pos[i * 3] = rr * Math.cos(phi) * R;
      pos[i * 3 + 1] = y * R;
      pos[i * 3 + 2] = rr * Math.sin(phi) * R;

      const pal = palettes[Math.floor(rand() * palettes.length)];
      const bright = rand();
      const isBright = bright > 0.78;
      const intensity = isBright ? 1.5 + rand() * 1.2 : 0.55 + rand() * 0.95;
      col[i * 3] = pal[0] * intensity;
      col[i * 3 + 1] = pal[1] * intensity;
      col[i * 3 + 2] = pal[2] * intensity;
      size[i] = isBright ? 4.6 + rand() * 5.6 : 1.4 + rand() * 2.6;
      spike[i] = isBright ? 0.5 + rand() * 0.6 : 0.0;
      phase[i] = rand();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
    geo.setAttribute('aSpike', new THREE.BufferAttribute(spike, 1));
    const pts = new THREE.Points(geo, starMat);
    pts.frustumCulled = false;
    pts.renderOrder = -90;
    group.add(pts);
  }

  // ---------------- fine star dust along the milky way ----------------
  {
    const rand = makeRng(771);
    const N = 9000;
    const pos = new Float32Array(N * 3);
    const col = new Float32Array(N * 3);
    const size = new Float32Array(N);
    const phase = new Float32Array(N);
    const spike = new Float32Array(N);
    const bn = BAND_NORMAL.clone();
    const bu = new THREE.Vector3().crossVectors(bn, new THREE.Vector3(0, 1, 0)).normalize();
    const bv = new THREE.Vector3().crossVectors(bu, bn).normalize();
    const d = new THREE.Vector3();
    let count = 0;
    let guard = 0;
    while (count < N && guard < N * 40) {
      guard++;
      const theta = rand() * Math.PI * 2;
      // denser toward the core of the galaxy (upper right of the band)
      const lat = (rand() + rand() + rand() + rand() - 2.0) * 0.075;
      d.copy(bu).multiplyScalar(Math.cos(theta))
        .addScaledVector(bv, Math.sin(theta))
        .addScaledVector(bn, lat)
        .normalize();
      if (d.y < -0.04) continue;
      const core = Math.exp(-Math.pow(d.distanceTo(CORE_DIR) / 0.42, 2));
      if (rand() > 0.3 + 0.7 * core) continue;
      const R = 450;
      pos[count * 3] = d.x * R;
      pos[count * 3 + 1] = d.y * R;
      pos[count * 3 + 2] = d.z * R;
      const t = rand();
      const warm = 0.35 + 0.55 * core;
      const intensity = (0.38 + rand() * 0.7) * (0.75 + 0.7 * core);
      col[count * 3] = (0.68 + 0.3 * warm) * intensity;
      col[count * 3 + 1] = (0.78 + 0.08 * warm) * intensity;
      col[count * 3 + 2] = (1.0 - 0.16 * warm) * intensity;
      size[count] = 0.9 + rand() * 1.6 + (rand() < 0.1 ? 1.5 : 0);
      spike[count] = 0;
      phase[count] = rand();
      count++;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
    geo.setAttribute('aSpike', new THREE.BufferAttribute(spike, 1));
    geo.setDrawRange(0, count);
    const pts = new THREE.Points(geo, starMat);
    pts.frustumCulled = false;
    pts.renderOrder = -88;
    group.add(pts);
  }

  // ---------------- crescent moon ----------------
  const glowTex = makeGlowTexture(256);
  const moonPos = MOON_DIR.clone().multiplyScalar(430);
  const moonSize = 46;
  const moonUniforms = {
    uColor: { value: new THREE.Color(1.0, 0.94, 0.8) },
  };
  const moonMat = new THREE.ShaderMaterial({
    uniforms: moonUniforms,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: true,
    fog: false,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform vec3 uColor;
      varying vec2 vUv;
      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        float disc = 1.0 - smoothstep(0.292, 0.300, r);
        vec2 q = p - vec2(0.125, 0.080);
        float cut = smoothstep(0.287, 0.295, length(q));
        float crescent = disc * cut;
        // subtle maria / shading along the lit limb
        float limb = 1.0 - smoothstep(0.20, 0.30, r);
        float shade = 0.72 + 0.28 * limb;
        float m = 0.90 + 0.10 * sin(p.x * 30.0 + p.y * 12.0);
        float earthshine = disc * 0.045;
        vec3 col = uColor * crescent * shade * m * 1.32 + vec3(0.22, 0.3, 0.58) * earthshine;
        // faint halo close to the disc
        float halo = exp(-r * r * 9.0) * 0.02 * smoothstep(0.292, 0.32, r);
        col += vec3(0.6, 0.7, 1.0) * halo;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const moon = new THREE.Mesh(new THREE.PlaneGeometry(moonSize, moonSize), moonMat);
  moon.position.copy(moonPos);
  moon.renderOrder = -80;
  moon.frustumCulled = false;
  group.add(moon);

  const haloMat = new THREE.SpriteMaterial({
    map: glowTex,
    color: hdr('#8ea6ff', 0.42),
    transparent: true,
    opacity: 0.11,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: true,
    fog: false,
  });
  const halo = new THREE.Sprite(haloMat);
  halo.position.copy(moonPos);
  halo.scale.setScalar(72);
  halo.renderOrder = -85;
  group.add(halo);

  // ---------------- shooting star ----------------
  const streakTex = makeStreakTexture();
  const meteorMat = new THREE.MeshBasicMaterial({
    map: streakTex,
    color: new THREE.Color(1.5, 1.7, 2.2),
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: true,
    fog: false,
  });
  const meteor = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), meteorMat);
  meteor.renderOrder = -70;
  meteor.visible = false;
  meteor.frustumCulled = false;
  group.add(meteor);

  let meteorState = { active: false, t: 0, dur: 1.1, from: new THREE.Vector3(), to: new THREE.Vector3(), next: 5 + Math.random() * 5 };
  const tmpDir = new THREE.Vector3();
  const tmpQ = new THREE.Quaternion();
  const zAxis = new THREE.Vector3(0, 0, 1);

  function spawnMeteor() {
    // pick a random direction in the upper sky near the milky way's left half
    const az = (-0.9 + Math.random() * 1.5);
    const el = 0.25 + Math.random() * 0.55;
    tmpDir.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
    const from = tmpDir.clone().multiplyScalar(440);
    // travel mostly down-left
    const to = from.clone().add(new THREE.Vector3(-55 - Math.random() * 30, -20 - Math.random() * 15, 10 + Math.random() * 15));
    meteorState = { active: true, t: 0, dur: 0.9 + Math.random() * 0.5, from, to, next: 7 + Math.random() * 9 };
  }

  function setTime(t, dt) {
    uniforms.uTime.value = t;
    starUniforms.uTime.value = t;

    // moon billboard
    moon.quaternion.copy(camera.quaternion);

    // meteor
    if (!enableMeteor) {
      // keep the sky still for clean captures
    } else if (!meteorState.active) {
      meteorState.next -= dt;
      if (meteorState.next <= 0) spawnMeteor();
    } else {
      meteorState.t += dt;
      const k = meteorState.t / meteorState.dur;
      if (k >= 1) {
        meteorState.active = false;
        meteor.visible = false;
      } else {
        const p = new THREE.Vector3().lerpVectors(meteorState.from, meteorState.to, k);
        // put on far sky shell consistently
        p.setLength(440);
        meteor.position.copy(p);
        const dir = new THREE.Vector3().subVectors(meteorState.to, meteorState.from).normalize();
        // orient plane along dir, facing camera
        const right = dir;
        const fwd = camera.getWorldDirection(new THREE.Vector3()).normalize();
        const up = new THREE.Vector3().crossVectors(fwd, right).normalize();
        const m = new THREE.Matrix4().makeBasis(right, up, new THREE.Vector3().crossVectors(right, up).normalize());
        meteor.quaternion.setFromRotationMatrix(m);
        const tail = 26;
        meteor.scale.set(tail, 1.6, 1);
        const env = Math.sin(Math.min(1, k) * Math.PI);
        meteorMat.opacity = env * 0.95;
        meteor.visible = true;
      }
    }
  }

  function setScale(drawingBufferHeight) {
    starUniforms.uScale.value = Math.max(0.75, drawingBufferHeight / 1000);
  }

  return { group, setTime, setScale, moon, dome, glowTex };
}
