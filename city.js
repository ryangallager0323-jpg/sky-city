import * as THREE from 'three';
import {
  makeRng, mulberry32, fbm, clamp, lerp, smoothstep, hdr, makeGlowTexture,
} from './utils.js';

const WARM_WINDOWS = [
  [2.7, 1.5, 0.62],
  [2.3, 1.28, 0.5],
  [3.1, 1.85, 0.85],
  [2.0, 1.02, 0.42],
  [2.9, 1.45, 0.55],
  [2.5, 1.2, 0.95],
];

function randomWindowColor(rand) {
  const r = rand();
  if (r < 0.08) return new THREE.Color().setRGB(0.85, 1.1, 1.45); // cool
  if (r < 0.16) return new THREE.Color().setRGB(1.6, 0.8, 0.76); // rosy
  const w = WARM_WINDOWS[Math.floor(rand() * WARM_WINDOWS.length)];
  const f = 0.5 + rand() * 0.3;
  return new THREE.Color().setRGB(w[0] * f, w[1] * f, w[2] * f);
}

function roundedTopRock(radius, seed, depthScale = 1.0) {
  const geo = new THREE.IcosahedronGeometry(radius, 2);
  const pos = geo.attributes.position;
  const colors = [];
  const cTop = new THREE.Color('#8a93b5');
  const cMid = new THREE.Color('#454c74');
  const cDeep = new THREE.Color('#1e2345');
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const len = Math.hypot(x, y, z) || 1;
    const nx = x / len, ny = y / len, nz = z / len;
    const n = fbm(nx * 2.1 + seed * 1.7, nz * 2.1 + ny * 1.3 + seed * 0.7, 4);
    const n2 = fbm(nx * 5.0 + 3.1, nz * 5.0 + ny * 3.7, 3);
    const f = 1 + (n - 0.5) * 0.55 + (n2 - 0.5) * 0.16;
    x *= f; z *= f;
    y *= f * 0.88;
    if (y > radius * 0.42) y = radius * 0.42 + (y - radius * 0.42) * 0.25;
    if (y < -radius * 0.55) y = (-radius * 0.55 + (y + radius * 0.55) * (1.1 + depthScale * 0.9));
    pos.setXYZ(i, x, y, z);
    const tt = clamp(0.5 - ny * 0.5, 0, 1);
    const c = cTop.clone().lerp(cMid, smoothstep(0.05, 0.42, tt)).lerp(cDeep, smoothstep(0.38, 0.95, tt));
    c.multiplyScalar(0.72 + 0.55 * n2);
    colors.push(c.r, c.g, c.b);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

export function createCity({ scene, glowTex, position = new THREE.Vector3(3.4, 7.7, -6.5) }) {
  const group = new THREE.Group();
  const TILT_X = 0.42; // lean the diorama toward the viewer so the plaza is visible
  const CITY_SCALE = 0.97;
  group.position.copy(position);
  group.rotation.x = TILT_X;
  group.scale.setScalar(CITY_SCALE);
  group.name = 'floating-city';
  scene.add(group);

  const rand = makeRng(4242);

  const mat = {
    rock: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0.0 }),
    grass: new THREE.MeshStandardMaterial({ color: 0x3a634f, roughness: 0.95, side: THREE.DoubleSide }),
    soil: new THREE.MeshStandardMaterial({ color: 0x4b4560, roughness: 1.0, side: THREE.DoubleSide }),
    rim: new THREE.MeshStandardMaterial({ color: 0x28463f, roughness: 1.0 }),
    stone: new THREE.MeshStandardMaterial({ color: 0x8b93b8, roughness: 0.9 }),
    stoneDark: new THREE.MeshStandardMaterial({ color: 0x565f86, roughness: 0.92 }),
    stoneWarm: new THREE.MeshStandardMaterial({ color: 0x9a8f9e, roughness: 0.9 }),
    roofTeal: new THREE.MeshStandardMaterial({ color: 0x21536a, roughness: 0.65, metalness: 0.15 }),
    roofIndigo: new THREE.MeshStandardMaterial({ color: 0x3b3670, roughness: 0.68, metalness: 0.15 }),
    roofRust: new THREE.MeshStandardMaterial({ color: 0x82495a, roughness: 0.68, metalness: 0.12 }),
    gold: new THREE.MeshStandardMaterial({
      color: 0xf0bd63, roughness: 0.35, metalness: 0.6,
      emissive: new THREE.Color('#8a5216'), emissiveIntensity: 0.8,
    }),
    tree: new THREE.MeshStandardMaterial({ color: 0x1f4a43, roughness: 0.95 }),
    trunk: new THREE.MeshStandardMaterial({ color: 0x2b2538, roughness: 1 }),
    windowEdge: new THREE.MeshStandardMaterial({ color: 0x2a2f4c, roughness: 0.9 }),
    crystal: new THREE.MeshStandardMaterial({
      color: new THREE.Color('#7fc2e6'), roughness: 0.25, metalness: 0.1,
      emissive: new THREE.Color('#3f8fc8'), emissiveIntensity: 0.65,
    }),
  };

  const windowData = [];
  const bulbData = [];

  function addWindowAt(x, y, z, rotY, color) {
    windowData.push({ x, y, z, rotY, color });
  }
  function addBulbAt(x, y, z, color, scale = 1) {
    bulbData.push({ x, y, z, color, scale });
  }

  // ---------------- main island rock ----------------
  const R = 2.88;
  const DEPTH = 4.05;
  {
    const profile = [
      [R * 0.985, 0.03],
      [R * 1.04, -0.22],
      [R * 0.98, -0.58],
      [R * 0.88, -0.98],
      [R * 0.74, -1.4],
      [R * 0.59, -1.82],
      [R * 0.46, -2.24],
      [R * 0.34, -2.68],
      [R * 0.25, -3.1],
      [R * 0.15, -3.5],
      [R * 0.05, -DEPTH],
    ].map(([r, y]) => new THREE.Vector2(r, y));
    const geo = new THREE.LatheGeometry(profile, 96);
    const pos = geo.attributes.position;
    const colors = [];
    const cTop = new THREE.Color('#8089ad');
    const cMid = new THREE.Color('#414970');
    const cDeep = new THREE.Color('#191e3d');
    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i);
      let y = pos.getY(i);
      let z = pos.getZ(i);
      const ang = Math.atan2(z, x);
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const n = fbm(ca * 1.9 + 5.1, sa * 1.9 + y * 0.45 + 2.2, 4);
      const n2 = fbm(ca * 4.6 + 1.3, sa * 4.6 - y * 0.85, 3);
      const f = 1 + (n - 0.5) * 0.46 + (n2 - 0.5) * 0.2;
      x *= f; z *= f;
      if (y < -0.3) y += (n2 - 0.5) * 0.22;
      pos.setXYZ(i, x, y, z);
      const tt = clamp(-y / DEPTH, 0, 1);
      const c = cTop.clone().lerp(cMid, smoothstep(0.0, 0.32, tt)).lerp(cDeep, smoothstep(0.3, 1.0, tt));
      c.multiplyScalar(0.6 + 0.72 * n2);
      // faint warm bounce from the town above near the rim
      c.r += (1 - smoothstep(0.0, 0.25, tt)) * 0.03;
      colors.push(c.r, c.g, c.b);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const rock = new THREE.Mesh(geo, mat.rock);
    group.add(rock);
  }
  const BASE_Y = 0.06;

  // solid ground: a stone cap, a soil rim and the grassy plaza on top
  {
    const cap = new THREE.Mesh(new THREE.CircleGeometry(R * 1.0, 80), mat.soil);
    cap.rotation.x = -Math.PI / 2;
    cap.position.y = 0.012;
    group.add(cap);

    const soilRim = new THREE.Mesh(new THREE.TorusGeometry(R * 0.955, 0.075, 8, 90), mat.soil);
    soilRim.rotation.x = Math.PI / 2;
    soilRim.position.y = 0.035;
    group.add(soilRim);

    const grass = new THREE.Mesh(new THREE.CircleGeometry(R * 0.945, 80), mat.grass);
    grass.rotation.x = -Math.PI / 2;
    grass.position.y = BASE_Y;
    group.add(grass);

    // a paved ring plaza around the keep
    const plaza = new THREE.Mesh(
      new THREE.RingGeometry(0.82, 1.3, 48, 1),
      new THREE.MeshStandardMaterial({ color: 0x646a8f, roughness: 0.9, side: THREE.DoubleSide })
    );
    plaza.rotation.x = -Math.PI / 2;
    plaza.position.set(0, BASE_Y + 0.014, -0.25);
    group.add(plaza);

    // a ring of little flagstones so the park feels walked on
    const stoneMatP = new THREE.MeshStandardMaterial({ color: 0x555a80, roughness: 0.95 });
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2 + (rand() - 0.5) * 0.1;
      const rr = 1.72 + rand() * 0.24;
      const st = new THREE.Mesh(new THREE.CylinderGeometry(0.07 + rand() * 0.04, 0.08 + rand() * 0.04, 0.02, 7), stoneMatP);
      st.position.set(Math.cos(a) * rr, BASE_Y + 0.012, Math.sin(a) * rr);
      st.rotation.y = rand() * 3;
      group.add(st);
    }
  }

  // chunky hanging boulders to break up the silhouette
  for (let i = 0; i < 7; i++) {
    const a = -0.6 + rand() * 2.4;
    const rr = 0.55 + rand() * 0.9;
    const r = 0.22 + rand() * 0.22;
    const chunk = new THREE.Mesh(roundedTopRock(r, 20 + i, 1.4), mat.rock);
    chunk.position.set(Math.cos(a) * rr, -2.35 - rand() * 1.05, Math.sin(a) * rr * 0.8 + 0.2);
    chunk.rotation.set(rand() * 1.2, rand() * 2.0, rand() * 1.2);
    group.add(chunk);
  }

  // hanging roots / vines with tiny lantern tips
  for (let i = 0; i < 10; i++) {
    const a = -0.9 + rand() * 2.6;
    const rr = 2.15 + rand() * 0.35;
    const len = 0.7 + rand() * 1.3;
    const x = Math.cos(a) * rr, z = Math.sin(a) * rr;
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(x, 0.02, z),
      new THREE.Vector3(x * 0.97 + (rand() - 0.5) * 0.14, -len * 0.5, z * 0.97 + (rand() - 0.5) * 0.14),
      new THREE.Vector3(x * 0.94 + (rand() - 0.5) * 0.22, -len, z * 0.94 + (rand() - 0.5) * 0.22),
    ]);
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.022, 4, false), mat.trunk);
    group.add(tube);
    if (i % 2 === 0) {
      const p = curve.getPoint(1);
      addBulbAt(p.x, p.y, p.z, new THREE.Color().setRGB(1.65, 0.88, 0.36), 0.75);
    }
  }

  // hanging crystals under the island
  for (let i = 0; i < 7; i++) {
    const a = -1.2 + rand() * 2.8;
    const rr = 0.5 + rand() * 1.4;
    const y = -2.1 - rand() * 1.2;
    const geo = new THREE.OctahedronGeometry(0.05 + rand() * 0.045, 0);
    const m = new THREE.Mesh(geo, mat.crystal);
    m.position.set(Math.cos(a) * rr, y, Math.sin(a) * rr);
    m.rotation.set(rand() * 2, rand() * 2, rand() * 2);
    m.scale.y = 1.8;
    group.add(m);
  }

  // ---------------- tower builder ----------------
  function addTower(def) {
    const {
      x, z, r, h, y0 = BASE_Y,
      roof = 'cone', roofH = 0.6, roofMat = mat.roofTeal,
      cols = Math.max(5, Math.round((2 * Math.PI * r) / 0.26)),
      rows = Math.max(2, Math.floor((h - 0.2) / 0.24)),
      litProb = 0.62, trim = true, baseRing = true,
      bodyMat = mat.stone, finial = true, windowScale = 1,
    } = def;

    const body = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.9, r, h, 20, 1), bodyMat);
    body.position.set(x, y0 + h / 2, z);
    group.add(body);

    if (baseRing) {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.12, r * 1.18, 0.14, 20), mat.stoneDark);
      base.position.set(x, y0 + 0.07, z);
      group.add(base);
    }

    if (trim) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r * 1.02, 0.032, 6, 24), mat.stoneDark);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(x, y0 + h * 0.56, z);
      group.add(ring);
    }

    const topY = y0 + h;
    if (roof === 'cone') {
      const corbel = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.34, r * 1.04, 0.1, 20), mat.stoneDark);
      corbel.position.set(x, topY + 0.03, z);
      group.add(corbel);
      const cone = new THREE.Mesh(new THREE.ConeGeometry(r * 1.32, roofH, 20), roofMat);
      cone.position.set(x, topY + 0.08 + roofH / 2, z);
      group.add(cone);
      if (finial) {
        const tipY = topY + 0.08 + roofH;
        const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.024, 0.28, 6), mat.gold);
        rod.position.set(x, tipY + 0.12, z);
        group.add(rod);
        const orb = new THREE.Mesh(
          new THREE.SphereGeometry(0.045, 10, 8),
          new THREE.MeshBasicMaterial({ color: hdr('#ffd28a', 1.9) })
        );
        orb.position.set(x, tipY + 0.28, z);
        group.add(orb);
      }
    } else if (roof === 'dome') {
      const corbel = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.16, r * 1.06, 0.12, 20), mat.stoneDark);
      corbel.position.set(x, topY + 0.05, z);
      group.add(corbel);
      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(r * 1.1, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2),
        roofMat
      );
      dome.scale.y = 1.0 + roofH;
      dome.position.set(x, topY + 0.1, z);
      group.add(dome);
      if (finial) {
        const tipY = topY + 0.1 + r * 1.1 * (1 + roofH);
        const spike = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.34, 8), mat.gold);
        spike.position.set(x, tipY + 0.14, z);
        group.add(spike);
        const orb = new THREE.Mesh(
          new THREE.SphereGeometry(0.05, 10, 8),
          new THREE.MeshBasicMaterial({ color: hdr('#ffd28a', 1.9) })
        );
        orb.position.set(x, tipY + 0.33, z);
        group.add(orb);
      }
    }

    // windows
    for (let row = 0; row < rows; row++) {
      const wy = y0 + 0.26 + (row * (h - 0.5)) / Math.max(1, rows - 1);
      for (let c = 0; c < cols; c++) {
        const a = (c / cols) * Math.PI * 2 + (row % 2) * (Math.PI / cols);
        if (rand() > litProb) continue;
        const rr = r * lerp(1.0, 0.9, (wy - y0) / h) * 0.995;
        const wx = x + Math.sin(a) * rr;
        const wz = z + Math.cos(a) * rr;
        addWindowAt(wx, wy, wz, a, randomWindowColor(rand));
        if (windowScale !== 1) {
          // additional instance handled by scale param in instancing below is uniform; skip
        }
      }
    }
    return { topY };
  }

  // ---------------- central keep ----------------
  addTower({
    x: 0, z: -0.25, r: 0.74, h: 1.02, roof: null, cols: 14, rows: 3,
    litProb: 0.6, bodyMat: mat.stone, trim: false,
  });
  // glowing rose window on the keep (facing camera)
  {
    const roseMat = new THREE.MeshBasicMaterial({ color: hdr('#ffc470', 1.5) });
    const rose = new THREE.Mesh(new THREE.CircleGeometry(0.12, 28), roseMat);
    rose.position.set(0, 0.72, -0.25 + 0.742);
    group.add(rose);
    const barMat = new THREE.MeshBasicMaterial({ color: 0x1b2038 });
    for (let i = 0; i < 2; i++) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.26, 0.02), barMat);
      bar.position.set(0, 0.72, -0.25 + 0.756);
      bar.rotation.z = i * Math.PI / 2 + Math.PI / 4;
      group.add(bar);
    }
    const barH = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.014, 0.02), barMat);
    barH.position.set(0, 0.72, -0.25 + 0.757);
    group.add(barH);
    const barV = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.26, 0.02), barMat);
    barV.position.set(0, 0.72, -0.25 + 0.757);
    group.add(barV);
  }

  addTower({
    x: 0, z: -0.25, r: 0.45, h: 1.18, y0: 1.05, roof: 'cone', roofH: 1.02,
    roofMat: mat.roofTeal, cols: 8, rows: 4, litProb: 0.7, baseRing: false,
  });
  // tall central spire + beacon
  {
    const spireY = 1.05 + 1.18 + 0.08 + 1.02;
    const spire = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.78, 12), mat.roofTeal);
    spire.position.set(0, spireY + 0.36, -0.25);
    group.add(spire);
    const orb = new THREE.Mesh(
      new THREE.SphereGeometry(0.075, 14, 12),
      new THREE.MeshBasicMaterial({ color: hdr('#ffd48c', 2.2) })
    );
    orb.position.set(0, spireY + 0.78, -0.25);
    group.add(orb);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.34, 6), mat.gold);
    pole.position.set(0, spireY + 0.96, -0.25);
    group.add(pole);
    // little banner
    const flagGeo = new THREE.PlaneGeometry(0.26, 0.14, 1, 1);
    flagGeo.translate(0.13, 0, 0);
    const flag = new THREE.Mesh(flagGeo, new THREE.MeshStandardMaterial({
      color: 0xb8503e, roughness: 0.9, side: THREE.DoubleSide,
      emissive: new THREE.Color('#3a120c'), emissiveIntensity: 0.6,
    }));
    flag.position.set(0.01, spireY + 1.04, -0.25);
    group.add(flag);
  }

  // ---------------- surrounding towers ----------------
  const towers = [
    { x: -1.32, z: 0.38, r: 0.34, h: 1.05, roof: 'cone', roofH: 0.62, roofMat: mat.roofIndigo, rows: 4 },
    { x: 1.26, z: 0.42, r: 0.38, h: 1.2, roof: 'cone', roofH: 0.72, roofMat: mat.roofTeal, rows: 4 },
    { x: 1.22, z: -1.0, r: 0.3, h: 1.65, roof: 'dome', roofH: 0.42, roofMat: mat.roofRust, rows: 6 },
    { x: -0.98, z: -1.02, r: 0.33, h: 1.78, roof: 'cone', roofH: 0.78, roofMat: mat.roofTeal, rows: 6 },
    { x: -1.95, z: -0.22, r: 0.23, h: 0.97, roof: 'cone', roofH: 0.5, roofMat: mat.roofIndigo, rows: 3 },
    { x: 1.96, z: -0.18, r: 0.24, h: 1.02, roof: 'dome', roofH: 0.38, roofMat: mat.roofTeal, rows: 3 },
    { x: 0.52, z: 1.3, r: 0.2, h: 0.82, roof: 'cone', roofH: 0.46, roofMat: mat.roofIndigo, rows: 3 },
    { x: -0.62, z: 1.55, r: 0.18, h: 0.66, roof: 'dome', roofH: 0.34, roofMat: mat.roofRust, rows: 2 },
  ];
  for (const t of towers) addTower(t);

  // ---------------- little houses ----------------
  function addHouse(x, z, w, d, h, rotY, roofH, roofMat, lit = true) {
    const g = new THREE.Group();
    g.position.set(x, BASE_Y, z);
    g.rotation.y = rotY;
    const bodyMat = rand() < 0.5 ? mat.stone : mat.stoneWarm;
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), bodyMat);
    body.position.y = h / 2;
    g.add(body);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(1, 1, 4), roofMat);
    roof.rotation.y = Math.PI / 4;
    roof.scale.set(w * 0.8, roofH, d * 0.8);
    roof.position.y = h + roofH / 2 - 0.01;
    g.add(roof);
    // chimney
    if (rand() < 0.5) {
      const ch = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.22, 0.07), mat.stoneDark);
      ch.position.set(w * 0.22, h + roofH * 0.55, -d * 0.15);
      g.add(ch);
    }
    group.add(g);
    // glowing windows on local +z face
    const cosr = Math.cos(rotY), sinr = Math.sin(rotY);
    const count = w > 0.42 ? 2 : 1;
    for (let i = 0; i < count; i++) {
      if (rand() > (lit ? 0.82 : 0.5)) continue;
      const lx = count === 1 ? 0 : (i === 0 ? -w * 0.23 : w * 0.23);
      const ly = BASE_Y + h * (0.48 + rand() * 0.18);
      const lz = d / 2 + 0.01;
      const wx = x + lx * cosr + lz * sinr;
      const wz = z - lx * sinr + lz * cosr;
      addWindowAt(wx, ly, wz, rotY, randomWindowColor(rand));
    }
    // one window on a side face for some depth
    if (rand() < 0.6) {
      const lx = w / 2 + 0.01;
      const ly = BASE_Y + h * 0.52;
      const lz = 0;
      const wx = x + lx * cosr + lz * sinr;
      const wz = z - lx * sinr + lz * cosr;
      addWindowAt(wx, ly, wz, rotY + Math.PI / 2, randomWindowColor(rand));
    }
  }

  const houseSpots = [
    [-0.85, 0.95, 0.42, 0.36, 0.42, 0.1, mat.roofRust],
    [-1.65, 1.15, 0.36, 0.34, 0.34, 0.35, mat.roofIndigo],
    [-0.15, 1.75, 0.4, 0.33, 0.38, -0.1, mat.roofTeal],
    [0.95, 1.65, 0.34, 0.32, 0.32, -0.3, mat.roofRust],
    [1.65, 1.15, 0.43, 0.36, 0.44, -0.45, mat.roofIndigo],
    [1.95, 0.5, 0.32, 0.32, 0.36, -0.7, mat.roofTeal],
    [0.45, 0.82, 0.36, 0.3, 0.32, 0.22, mat.roofTeal],
    [-0.5, 0.05, 0.44, 0.36, 0.46, 0.05, mat.roofIndigo],
    [0.3, -1.5, 0.4, 0.34, 0.4, 0.15, mat.roofRust],
    [-1.62, -0.9, 0.36, 0.3, 0.4, 0.6, mat.roofTeal],
    [1.72, -1.05, 0.33, 0.3, 0.36, -0.5, mat.roofIndigo],
    [-1.25, -1.55, 0.32, 0.3, 0.3, 0.3, mat.roofRust],
    [0.95, -1.75, 0.36, 0.3, 0.33, -0.25, mat.roofTeal],
    [-0.55, -1.85, 0.34, 0.3, 0.3, 0.1, mat.roofIndigo],
    [2.08, -0.75, 0.28, 0.28, 0.3, -0.6, mat.roofRust],
    [-2.08, 0.55, 0.3, 0.28, 0.28, 0.5, mat.roofTeal],
  ];
  for (const [x, z, w, d, h, rot, roofMat] of houseSpots) {
    addHouse(x, z, w, d, h, rot, 0.24 + rand() * 0.1, roofMat);
  }
  // some clustered houses on the far-left & far-right rim
  for (let i = 0; i < 10; i++) {
    const a = 2.0 + rand() * 2.2; // behind / sides
    const rr = 1.9 + rand() * 0.38;
    addHouse(Math.cos(a) * rr, Math.sin(a) * rr, 0.26 + rand() * 0.12, 0.24 + rand() * 0.1,
      0.26 + rand() * 0.14, rand() * 0.8, 0.2 + rand() * 0.08,
      [mat.roofTeal, mat.roofIndigo, mat.roofRust][Math.floor(rand() * 3)], rand() < 0.9);
  }

  // little lamp posts along the front plaza (ground detail)
  {
    const postMat = new THREE.MeshStandardMaterial({ color: 0x2c2f4a, roughness: 0.8 });
    const postGeo = new THREE.CylinderGeometry(0.014, 0.02, 0.34, 6);
    for (const a of [-0.95, -0.55, -0.18, 0.22, 0.62, 1.0]) {
      const rr = 2.28 + (rand() - 0.5) * 0.12;
      const px = Math.sin(a) * rr;
      const pz = Math.cos(a) * rr;
      const post = new THREE.Mesh(postGeo, postMat);
      post.position.set(px, BASE_Y + 0.17, pz);
      group.add(post);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.07, 6), postMat);
      cap.position.set(px, BASE_Y + 0.37, pz);
      group.add(cap);
      addBulbAt(px, BASE_Y + 0.34, pz, new THREE.Color().setRGB(1.8, 1.0, 0.4), 0.62);
    }
    // a few round bushes between houses
    const bushMat = new THREE.MeshStandardMaterial({ color: 0x27524a, roughness: 0.95 });
    for (let i = 0; i < 10; i++) {
      const a = (rand() - 0.5) * 2.4;
      const rr = 1.8 + rand() * 0.55;
      const bush = new THREE.Mesh(new THREE.IcosahedronGeometry(0.09 + rand() * 0.06, 0), bushMat);
      bush.position.set(Math.sin(a) * rr, BASE_Y + 0.08, Math.cos(a) * rr);
      bush.scale.y = 0.75;
      bush.rotation.y = rand() * 3;
      group.add(bush);
    }
  }

  // ---------------- pine trees on the island ----------------
  for (let i = 0; i < 16; i++) {
    const a = rand() * Math.PI * 2;
    const rr = 2.05 + rand() * 0.5;
    const x = Math.cos(a) * rr, z = Math.sin(a) * rr;
    const size = 0.34 + rand() * 0.32;
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.035, size * 0.45, 5), mat.trunk);
    trunk.position.set(x, BASE_Y + size * 0.22, z);
    group.add(trunk);
    for (let k = 0; k < 2; k++) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(size * (0.42 - k * 0.1), size * 0.72, 7), mat.tree);
      cone.position.set(x, BASE_Y + size * (0.5 + k * 0.42), z);
      group.add(cone);
    }
  }

  // ---------------- bridges with string lights ----------------
  function addBridge(a, b, sag, bulbCount = 9, radius = 0.034) {
    const pa = new THREE.Vector3(...a);
    const pb = new THREE.Vector3(...b);
    const mid = pa.clone().add(pb).multiplyScalar(0.5);
    mid.y -= sag;
    const curve = new THREE.QuadraticBezierCurve3(pa, mid, pb);
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 26, radius, 6, false), mat.stoneDark);
    group.add(tube);
    const railCurve = new THREE.QuadraticBezierCurve3(
      pa.clone().setY(pa.y + 0.13), mid.clone().setY(mid.y + 0.13), pb.clone().setY(pb.y + 0.13)
    );
    const rail = new THREE.Mesh(new THREE.TubeGeometry(railCurve, 22, radius * 0.5, 5, false), mat.trunk);
    group.add(rail);
    for (let i = 1; i <= bulbCount; i++) {
      const t = i / (bulbCount + 1);
      const p = curve.getPoint(t);
      p.y -= 0.075;
      addBulbAt(p.x, p.y, p.z, new THREE.Color().setRGB(2.0, 1.15, 0.45), 0.72);
    }
  }
  addBridge([-0.82, 1.7, -0.86], [-0.32, 1.7, -0.45], 0.14, 5);
  addBridge([-0.5, 1.42, -0.4], [0.88, 1.52, -0.85], 0.16, 6);

  // ---------------- floating islets ----------------
  function addIslet(x, y, z, radius, opts = {}) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    const rock = new THREE.Mesh(roundedTopRock(radius, opts.seed || 1), mat.rock);
    g.add(rock);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(radius * 0.62, 16, 8), mat.grass);
    cap.scale.y = 0.18;
    cap.position.y = radius * 0.4;
    g.add(cap);
    group.add(g);
    return g;
  }

  // islet A: connected by the long bridge, tiny pavilion + tree
  {
    const islet = addIslet(3.62, 0.5, 0.5, 0.72, { seed: 5 });
    const local = new THREE.Group();
    local.position.set(3.62, 0.5 + 0.3, 0.5);
    const pav = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.17, 0.42, 8), mat.stone);
    pav.position.y = 0.21;
    local.add(pav);
    const capRoof = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.3, 8), mat.roofRust);
    capRoof.position.y = 0.55;
    local.add(capRoof);
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), new THREE.MeshBasicMaterial({ color: hdr('#ffd28a', 2.0) }));
    orb.position.y = 0.76;
    local.add(orb);
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.03, 0.3, 5), mat.trunk);
    trunk.position.set(-0.25, 0.15, 0.1);
    local.add(trunk);
    const treeTop = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.4, 7), mat.tree);
    treeTop.position.set(-0.25, 0.44, 0.1);
    local.add(treeTop);
    group.add(local);
    addBridge([2.58, 1.28, 0.35], [3.42, 1.03, 0.5], 0.42, 9, 0.03);
  }
  // islet B: lone watchtower
  {
    const islet = addIslet(-3.65, -1.0, -0.3, 0.62, { seed: 9 });
    const local = new THREE.Group();
    local.position.set(-3.65, -1.0 + 0.26, -0.3);
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.17, 0.62, 10), mat.stone);
    body.position.y = 0.31;
    local.add(body);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(0.25, 0.4, 10), mat.roofTeal);
    roof.position.y = 0.83;
    local.add(roof);
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), new THREE.MeshBasicMaterial({ color: hdr('#ffd28a', 1.9) }));
    orb.position.y = 1.06;
    local.add(orb);
    group.add(local);
    for (let i = 0; i < 4; i++) {
      const a = rand() * Math.PI * 2;
      const wy = 0.24 + i * 0.12;
      addBulbAt(-3.65 + Math.sin(a) * 0.16, -1.0 + 0.45 + wy, -0.3 + Math.cos(a) * 0.16,
        new THREE.Color().setRGB(1.65, 0.92, 0.38), 0.7);
    }
  }
  // scattered small rocks
  addIslet(0.9, -2.65, 1.15, 0.36, { seed: 12 });
  addIslet(2.95, -2.15, 1.85, 0.46, { seed: 14 });
  addIslet(-1.7, -3.25, -1.4, 0.3, { seed: 15 });
  addIslet(4.7, -1.4, -1.2, 0.35, { seed: 18 });
  addIslet(-4.6, 0.6, 0.9, 0.26, { seed: 19 });
  {
    // tiny tree on islet D
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.025, 0.3, 5), mat.trunk);
    trunk.position.set(2.95, -2.15 + 0.55, 1.85);
    group.add(trunk);
    const top = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.42, 7), mat.tree);
    top.position.set(2.95, -2.15 + 0.88, 1.85);
    group.add(top);
  }

  // ---------------- waterfalls ----------------
  const waterUniforms = { uTime: { value: 0 } };
  const waterMat = new THREE.ShaderMaterial({
    uniforms: waterUniforms,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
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
      uniform float uTime;
      varying vec2 vUv;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
                   mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
      }
      void main() {
        vec2 uv = vUv;
        float n1 = noise(vec2(uv.x * 15.0, uv.y * 3.6 + uTime * 0.55));
        float n2 = noise(vec2(uv.x * 31.0 + 3.0, uv.y * 7.0 + uTime * 0.95));
        float streak = smoothstep(0.28, 0.8, n1 * 0.62 + n2 * 0.38);
        float edge = smoothstep(0.0, 0.32, uv.x) * smoothstep(1.0, 0.68, uv.x);
        float top = smoothstep(1.0, 0.94, uv.y);
        float fade = smoothstep(0.0, 0.4, uv.y);
        float alpha = edge * fade * top * (0.22 + 0.78 * streak);
        vec3 col = mix(vec3(0.34, 0.52, 0.92), vec3(0.75, 0.88, 1.0), streak) * 0.36;
        gl_FragColor = vec4(col * alpha, 1.0);
      }
    `,
  });

  // waterfalls hang straight down in world space, from the tilted rim
  const fallsGroup = new THREE.Group();
  fallsGroup.position.copy(position);
  scene.add(fallsGroup);

  function rimWorld(x, z, y0 = 0.02) {
    const yr = y0 * Math.cos(TILT_X) - z * Math.sin(TILT_X);
    const zr = y0 * Math.sin(TILT_X) + z * Math.cos(TILT_X);
    return new THREE.Vector3(x * CITY_SCALE, yr * CITY_SCALE, zr * CITY_SCALE);
  }

  function addWaterfall(localX, localZ, height, width, rotY) {
    const top = rimWorld(localX, localZ);
    top.y -= 0.06;
    top.z += 0.16;
    const geo = new THREE.PlaneGeometry(width, height, 1, 1);
    const m = new THREE.Mesh(geo, waterMat);
    m.position.set(top.x, top.y - height / 2, top.z);
    m.rotation.y = rotY;
    m.renderOrder = 4;
    fallsGroup.add(m);
    // mist at the foot of the waterfall
    const mistMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: new THREE.Color(0.42, 0.58, 0.98),
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    const mist = new THREE.Sprite(mistMat);
    mist.position.set(top.x, top.y - height + 0.12, top.z + 0.05);
    mist.scale.set(1.15, 0.6, 1);
    fallsGroup.add(mist);
  }
  addWaterfall(0.78, 2.78, 3.6, 0.22, 0.12);
  addWaterfall(-1.95, 2.06, 3.2, 0.18, -0.42);

  // ---------------- floating lanterns ----------------
  const lanterns = [];
  const lanternCoreMat = new THREE.MeshBasicMaterial({ color: hdr('#ffc57a', 2.0) });
  for (let i = 0; i < 18; i++) {
    const a = rand() * Math.PI * 2;
    const rr = 1.6 + rand() * 2.9;
    const g = new THREE.Group();
    const base = new THREE.Vector3(
      Math.cos(a) * rr + 0.35,
      -1.6 + rand() * 3.6,
      Math.sin(a) * rr * 0.55 + 0.45
    );
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.036, 8, 6), lanternCoreMat);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex,
      color: hdr('#ffb45e', 0.85),
      transparent: true,
      opacity: 0.6,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    }));
    glow.scale.setScalar(0.55 + rand() * 0.35);
    g.add(core, glow);
    g.position.copy(base);
    group.add(g);
    lanterns.push({
      g, base, glow,
      phase: rand() * Math.PI * 2,
      speed: 0.12 + rand() * 0.2,
      amp: 0.25 + rand() * 0.35,
      drift: (rand() - 0.5) * 0.25,
    });
  }

  // ---------------- warm lights inside the city ----------------
  const warmLightA = new THREE.PointLight('#ffb469', 2.0, 16, 2);
  warmLightA.position.set(0, 1.9, 1.5);
  group.add(warmLightA);
  const warmLightB = new THREE.PointLight('#ff9d58', 1.15, 11, 2);
  warmLightB.position.set(0.4, -1.0, 1.2);
  group.add(warmLightB);
  const warmLightC = new THREE.PointLight('#ffbc7a', 0.6, 8, 2);
  warmLightC.position.set(-2.9, 0.8, 0.4);
  group.add(warmLightC);

  // ---------------- instance the windows & bulbs ----------------
  {
    const winGeo = new THREE.BoxGeometry(0.072, 0.118, 0.03);
    const winMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const mesh = new THREE.InstancedMesh(winGeo, winMat, windowData.length);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3(1, 1, 1);
    const p = new THREE.Vector3();
    const e = new THREE.Euler();
    for (let i = 0; i < windowData.length; i++) {
      const w = windowData[i];
      p.set(w.x, w.y, w.z);
      e.set(0, w.rotY, 0);
      q.setFromEuler(e);
      m.compose(p, q, s);
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, w.color);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.frustumCulled = false;
    group.add(mesh);
  }
  {
    const bulbGeo = new THREE.SphereGeometry(0.045, 8, 6);
    const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const mesh = new THREE.InstancedMesh(bulbGeo, bulbMat, bulbData.length);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const p = new THREE.Vector3();
    for (let i = 0; i < bulbData.length; i++) {
      const b = bulbData[i];
      p.set(b.x, b.y, b.z);
      s.setScalar(b.scale);
      m.compose(p, q, s);
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, b.color);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.frustumCulled = false;
    group.add(mesh);
  }

  // soft under-glow and halo sprites (unlit, additive)
  {
    const underMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: hdr('#ff9a5a', 0.28),
      transparent: true,
      opacity: 0.13,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    const under = new THREE.Sprite(underMat);
    under.position.set(0.3, -1.2, 1.6);
    under.scale.set(9, 5.2, 1);
    group.add(under);
    const coolHalo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex,
      color: hdr('#6f83d8', 0.25),
      transparent: true,
      opacity: 0.11,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    }));
    coolHalo.position.set(-0.6, 0.8, -1.0);
    coolHalo.scale.set(12, 9, 1);
    group.add(coolHalo);
  }

  // ---------------- birds ----------------
  const birds = [];
  {
    const birdMat = new THREE.MeshBasicMaterial({ color: 0x0d1024, side: THREE.DoubleSide, fog: false });
    for (let i = 0; i < 6; i++) {
      const bird = new THREE.Group();
      const wingGeo = new THREE.BufferGeometry();
      wingGeo.setAttribute('position', new THREE.Float32BufferAttribute([
        0, 0, 0, 0.34, 0.04, 0, 0.16, -0.04, 0.06,
      ], 3));
      wingGeo.setIndex([0, 1, 2]);
      wingGeo.computeVertexNormals();
      const wingL = new THREE.Mesh(wingGeo, birdMat);
      const wingR = new THREE.Mesh(wingGeo, birdMat);
      wingR.scale.x = -1;
      bird.add(wingL, wingR);
      bird.scale.setScalar(0.7 + rand() * 0.3);
      group.add(bird);
      birds.push({
        bird, wingL, wingR,
        radius: 4.2 + rand() * 2.2,
        height: 2.0 + rand() * 1.8,
        speed: 0.16 + rand() * 0.12,
        phase: rand() * Math.PI * 2,
        flap: 4.5 + rand() * 2.0,
        dir: rand() < 0.5 ? 1 : -1,
        cx: 0.4 + (rand() - 0.5) * 1.2,
        cz: 0.4,
      });
    }
  }

  function update(t, dt) {
    waterUniforms.uTime.value = t;
    // lantern drift
    for (const l of lanterns) {
      l.g.position.x = l.base.x + Math.sin(t * l.speed + l.phase) * l.amp + t * l.drift * 0.05;
      l.g.position.y = l.base.y + Math.sin(t * l.speed * 0.8 + l.phase * 1.7) * 0.28;
      l.g.position.z = l.base.z + Math.cos(t * l.speed * 0.7 + l.phase) * 0.18;
      const tw = 0.8 + 0.2 * Math.sin(t * 2.2 + l.phase * 3.1);
      l.glow.material.opacity = 0.6 * tw;
    }
    // birds
    for (const b of birds) {
      const a = b.phase + t * b.speed * b.dir;
      b.bird.position.set(
        b.cx + Math.cos(a) * b.radius,
        b.height + Math.sin(t * 0.5 + b.phase) * 0.25,
        b.cz + Math.sin(a) * b.radius * 0.6
      );
      b.bird.rotation.y = -a + (b.dir > 0 ? 0 : Math.PI);
      const f = Math.sin(t * b.flap + b.phase);
      b.wingL.rotation.z = 0.25 + f * 0.45;
      b.wingR.rotation.z = -0.25 + f * 0.45;
    }
  }

  return { group, update };
}
