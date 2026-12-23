import * as THREE from 'three';
import { makeCloudTexture, makeRng, hdr } from './utils.js';

export function createClouds({ scene, glowTex, cityPos = new THREE.Vector3(3.4, 7.7, -6.5) }) {
  const group = new THREE.Group();
  group.name = 'clouds';
  scene.add(group);

  const textures = [makeCloudTexture(1), makeCloudTexture(2), makeCloudTexture(3), makeCloudTexture(4)];
  const clouds = [];
  const rand = makeRng(8088);

  function addCloud({ x, y, z, w, h, color, opacity = 0.75, tex = null, drift = 0.5, phase = rand() * 6.28, additive = false, rot = 0 }) {
    const mat = new THREE.SpriteMaterial({
      map: tex || textures[Math.floor(rand() * textures.length)],
      color: new THREE.Color(color),
      transparent: true,
      opacity,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      fog: false,
      rotation: rot,
    });
    const sp = new THREE.Sprite(mat);
    sp.position.set(x, y, z);
    sp.scale.set(w, h, 1);
    group.add(sp);
    clouds.push({ sp, x0: x, y0: y, phase, drift, amp: 0.5 + rand() * 1.5 });
    return sp;
  }

  // ---------- far cloud sea ----------
  const seaColors = ['#2c366b', '#384079', '#333d76', '#443f80', '#4c4382', '#5a4780', '#664d82', '#273367'];
  for (let i = 0; i < 20; i++) {
    const x = -36 + i * 3.9 + (rand() - 0.5) * 4.5;
    const far = rand();
    const z = -46 + far * 26;
    const y = -1.6 + rand() * 1.6;
    const w = 15 + rand() * 20 + (far * 8);
    const h = w * (0.28 + rand() * 0.1);
    let color = seaColors[Math.floor(rand() * seaColors.length)];
    // warmer where the twilight glow and city light spill
    if (x < -4 && x > -26) color = ['#5e4c80', '#75547f', '#463f7c'][Math.floor(rand() * 3)];
    if (x > 4 && x < 26) color = ['#4c4c86', '#5c4d85', '#343e78'][Math.floor(rand() * 3)];
    addCloud({ x, y, z, w, h, color, opacity: 0.42 + rand() * 0.2, drift: 0.2 + rand() * 0.4 });
  }

  // ---------- cloud bank that cradles the floating city ----------
  for (let i = 0; i < 12; i++) {
    const a = rand() * Math.PI * 2;
    const r = 3.2 + rand() * 4.8;
    const x = cityPos.x + Math.cos(a) * r * 1.15 - 0.6;
    const z = cityPos.z + Math.sin(a) * r * 0.55 + 1.2;
    const y = cityPos.y - 4.6 - rand() * 1.3;
    const w = 6.5 + rand() * 7;
    const h = w * (0.3 + rand() * 0.12);
    const behind = z < cityPos.z + 0.6;
    let color;
    if (behind) color = ['#2c3269', '#353670', '#3e3876'][Math.floor(rand() * 3)];
    else color = ['#5a507f', '#6b5684', '#4c4c82', '#715a86'][Math.floor(rand() * 4)];
    addCloud({
      x, y, z, w, h, color,
      opacity: behind ? 0.54 : 0.38,
      drift: 0.25 + rand() * 0.3,
    });
  }

  // ---------- high wispy clouds ----------
  for (let i = 0; i < 5; i++) {
    addCloud({
      x: -18 + rand() * 34,
      y: 8.5 + rand() * 4.5,
      z: -40 + rand() * 10,
      w: 22 + rand() * 14,
      h: 4.5 + rand() * 2.5,
      color: ['#303c7c', '#3a3c80', '#463c7a'][Math.floor(rand() * 3)],
      opacity: 0.22 + rand() * 0.1,
      drift: 0.3 + rand() * 0.3,
    });
  }

  // ---------- warm mist under the city (additive) ----------
  addCloud({
    x: cityPos.x + 0.2, y: cityPos.y - 3.9, z: cityPos.z + 2.2,
    w: 10, h: 4.4, color: hdr('#ff9f61', 0.32), opacity: 0.14, additive: true, drift: 0.2,
  });
  addCloud({
    x: cityPos.x - 1.8, y: cityPos.y - 4.2, z: cityPos.z + 1.0,
    w: 7, h: 3.0, color: hdr('#ffb073', 0.26), opacity: 0.1, additive: true, drift: 0.25,
  });

  // ---------- foreground mist around the hill base ----------
  const fg = [
    { x: 2.3, y: 1.0, z: 6.4, w: 4.0, h: 1.7, color: '#363e77', opacity: 0.4 },
    { x: 4.1, y: 1.6, z: 4.6, w: 4.8, h: 2.0, color: '#3d4179', opacity: 0.32 },
    { x: -3.3, y: 1.1, z: 6.0, w: 3.6, h: 1.5, color: '#333b72', opacity: 0.36 },
    { x: -2.6, y: 0.65, z: 6.9, w: 4.2, h: 1.5, color: '#2e3569', opacity: 0.28 },
    { x: 0.9, y: 0.35, z: 7.0, w: 3.2, h: 1.2, color: '#3f4078', opacity: 0.26 },
  ];
  for (const c of fg) addCloud({ ...c, drift: 0.15 + rand() * 0.2 });

  // foreground cloud bank that hides the foot of the hill (especially in portrait)
  const bank = [
    { x: -0.2, y: 0.15, z: 6.9, w: 6.8, h: 2.4, color: '#3c3f79', opacity: 0.72 },
    { x: -2.9, y: 0.35, z: 6.6, w: 7.4, h: 2.6, color: '#343a72', opacity: 0.76 },
    { x: 2.0, y: 0.05, z: 7.1, w: 6.2, h: 2.2, color: '#443f7c', opacity: 0.66 },
    { x: -1.2, y: -0.1, z: 7.6, w: 6.4, h: 2.1, color: '#373c74', opacity: 0.7 },
    { x: -4.6, y: 0.9, z: 6.0, w: 5.5, h: 2.2, color: '#484480', opacity: 0.55 },
    { x: 3.6, y: 0.5, z: 6.2, w: 4.8, h: 1.9, color: '#3b3f79', opacity: 0.55 },
    { x: -4.0, y: 1.7, z: 5.2, w: 4.4, h: 1.8, color: '#5a4c82', opacity: 0.4 },
  ];
  for (const c of bank) addCloud({ ...c, drift: 0.12 + rand() * 0.16 });

  // cloud billows in front of the hill's foot (below the landscape frame, but they wrap the knoll in portrait)
  const frontBank = [
    { x: -1.2, y: -0.52, z: 9.4, w: 9.0, h: 3.2, color: '#565a9c', opacity: 0.78 },
    { x: 2.5, y: -0.62, z: 9.2, w: 7.0, h: 2.9, color: '#605c9c', opacity: 0.72 },
    { x: -4.2, y: -0.5, z: 8.9, w: 7.4, h: 3.0, color: '#4c5092', opacity: 0.78 },
    { x: 1.0, y: -0.72, z: 10.0, w: 7.8, h: 3.0, color: '#585a99', opacity: 0.8 },
    { x: -2.5, y: -0.65, z: 9.8, w: 6.8, h: 3.0, color: '#5c5a99', opacity: 0.8 },
    { x: -0.2, y: -0.95, z: 10.5, w: 8.2, h: 2.9, color: '#5f5e9c', opacity: 0.84 },
    { x: -3.4, y: -0.35, z: 9.5, w: 5.6, h: 2.6, color: '#6c5f9f', opacity: 0.5 },
  ];
  for (const c of frontBank) addCloud({ ...c, drift: 0.1 + rand() * 0.14 });

  // a few soft clouds just under the left edge of the hill so it feels high above the world
  addCloud({ x: -3.9, y: 0.9, z: 3.8, w: 5.5, h: 2.0, color: '#3d4279', opacity: 0.34, drift: 0.2 });
  addCloud({ x: -4.7, y: 1.5, z: 2.8, w: 5.0, h: 2.2, color: '#333b72', opacity: 0.3, drift: 0.18 });

  function update(t) {
    for (const c of clouds) {
      c.sp.position.x = c.x0 + Math.sin(t * 0.06 * c.drift + c.phase) * c.amp + Math.sin(t * 0.021 + c.phase * 2.0) * c.amp * 0.7;
      c.sp.position.y = c.y0 + Math.sin(t * 0.09 * c.drift + c.phase * 1.7) * 0.12;
    }
  }

  return { group, update };
}
