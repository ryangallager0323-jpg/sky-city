import * as THREE from 'three';
import {
  makeRng, mulberry32, fbm, clamp, lerp, smoothstep, hdr, makeGlowTexture, makeStarTexture,
} from './utils.js';

// The foreground hill is an ellipsoid so we can compute its surface exactly.
export const hill = { cx: -1.6, cy: -0.85, cz: 4.65, rx: 3.7, ry: 2.3, rz: 2.35 };

export function hillY(x, z) {
  const dx = (x - hill.cx) / hill.rx;
  const dz = (z - hill.cz) / hill.rz;
  const t = 1 - dx * dx - dz * dz;
  return hill.cy + hill.ry * Math.sqrt(Math.max(0, t));
}

function capsuleBetween(a, b, radius, material) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const geo = new THREE.CapsuleGeometry(radius, Math.max(0.001, len - radius * 2), 4, 10);
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  return mesh;
}

function makeRibbon(points, width, material) {
  const curve = new THREE.CatmullRomCurve3(points);
  const N = 22;
  const positions = [];
  const uvs = [];
  const indices = [];
  const zAxis = new THREE.Vector3(0, 0, 1);
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const p = curve.getPoint(t);
    const tan = curve.getTangent(t).normalize();
    const side = new THREE.Vector3().crossVectors(tan, zAxis);
    if (side.lengthSq() < 1e-5) side.set(1, 0, 0);
    side.normalize();
    const w = (width * (0.72 + 0.4 * t)) / 2;
    positions.push(p.x - side.x * w, p.y - side.y * w, p.z - side.z * w);
    positions.push(p.x + side.x * w, p.y + side.y * w, p.z + side.z * w);
    uvs.push(0, 1 - t, 1, 1 - t);
  }
  for (let i = 0; i < N; i++) {
    indices.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, material);
}

function latheMesh(points, material, zScale = 1) {
  const geo = new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), 28);
  const mesh = new THREE.Mesh(geo, material);
  mesh.scale.z = zScale;
  return mesh;
}

// ---------------- characters ----------------
function buildAdult() {
  const g = new THREE.Group();
  const mats = {
    coat: new THREE.MeshStandardMaterial({ color: 0x2b5067, roughness: 0.95 }),
    pants: new THREE.MeshStandardMaterial({ color: 0x1c243d, roughness: 0.95 }),
    scarf: new THREE.MeshStandardMaterial({
      color: 0xc96743, roughness: 0.92, emissive: new THREE.Color('#3a1208'), emissiveIntensity: 0.5,
      side: THREE.DoubleSide,
    }),
    skin: new THREE.MeshStandardMaterial({ color: 0xc29a85, roughness: 0.85 }),
    hair: new THREE.MeshStandardMaterial({ color: 0x261c2e, roughness: 0.92 }),
    boots: new THREE.MeshStandardMaterial({ color: 0x171a29, roughness: 0.85 }),
  };

  // legs & boots
  for (const sx of [-1, 1]) {
    g.add(capsuleBetween(new THREE.Vector3(sx * 0.115, 0.1, 0), new THREE.Vector3(sx * 0.115, 0.66, 0), 0.085, mats.pants));
    const boot = new THREE.Mesh(new THREE.SphereGeometry(0.09, 14, 10), mats.boots);
    boot.scale.set(1, 0.55, 1.55);
    boot.position.set(sx * 0.115, 0.052, -0.025);
    g.add(boot);
  }

  // long coat
  const coat = latheMesh([
    [0.0, 0.63], [0.235, 0.6], [0.385, 0.575], [0.372, 0.74], [0.335, 0.93],
    [0.295, 1.12], [0.275, 1.28], [0.292, 1.38], [0.282, 1.46], [0.2, 1.52], [0.11, 1.56],
  ], mats.coat, 0.72);
  g.add(coat);

  // shoulders (softens the silhouette)
  const shoulders = new THREE.Mesh(new THREE.SphereGeometry(0.3, 20, 12), mats.coat);
  shoulders.scale.set(1.06, 0.42, 0.74);
  shoulders.position.y = 1.43;
  g.add(shoulders);

  // arms
  g.add(capsuleBetween(new THREE.Vector3(-0.27, 1.41, 0), new THREE.Vector3(-0.35, 1.16, 0.03), 0.074, mats.coat));
  g.add(capsuleBetween(new THREE.Vector3(-0.35, 1.16, 0.03), new THREE.Vector3(-0.37, 0.93, 0.08), 0.068, mats.coat));
  const handL = new THREE.Mesh(new THREE.SphereGeometry(0.064, 12, 10), mats.skin);
  handL.position.set(-0.372, 0.895, 0.09);
  g.add(handL);

  g.add(capsuleBetween(new THREE.Vector3(0.27, 1.41, 0), new THREE.Vector3(0.37, 1.13, 0.03), 0.074, mats.coat));
  g.add(capsuleBetween(new THREE.Vector3(0.37, 1.13, 0.03), new THREE.Vector3(0.43, 0.86, 0.04), 0.068, mats.coat));
  const handR = new THREE.Mesh(new THREE.SphereGeometry(0.064, 12, 10), mats.skin);
  handR.position.set(0.433, 0.845, 0.042);
  g.add(handR);

  // neck + scarf
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.066, 0.075, 0.16, 12), mats.skin);
  neck.position.y = 1.59;
  g.add(neck);
  const scarfRing = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.064, 10, 24), mats.scarf);
  scarfRing.rotation.x = Math.PI / 2;
  scarfRing.position.set(0, 1.585, 0);
  g.add(scarfRing);
  // loose scarf tail over the back
  const scarfTail = makeRibbon([
    new THREE.Vector3(0.08, 1.56, 0.14),
    new THREE.Vector3(0.17, 1.46, 0.24),
    new THREE.Vector3(0.12, 1.28, 0.275),
    new THREE.Vector3(0.21, 1.1, 0.27),
  ], 0.125, mats.scarf);
  g.add(scarfTail);

  // head (seen from behind)
  const head = new THREE.Group();
  head.position.set(0, 1.74, -0.012);
  head.rotation.x = 0.1;
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.132, 20, 16), mats.skin);
  head.add(skull);
  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.141, 20, 16), mats.hair);
  hair.position.set(0, 0.018, 0.038);
  hair.scale.set(1.0, 1.03, 1.0);
  head.add(hair);
  const bun = new THREE.Mesh(new THREE.SphereGeometry(0.075, 14, 10), mats.hair);
  bun.position.set(0.0, -0.035, 0.135);
  head.add(bun);
  // a few loose strands
  const strandGeo = new THREE.CylinderGeometry(0.008, 0.004, 0.16, 5);
  for (let i = 0; i < 3; i++) {
    const strand = new THREE.Mesh(strandGeo, mats.hair);
    strand.position.set(-0.055 + i * 0.055, 0.055, 0.155);
    strand.rotation.set(0.35 + i * 0.15, 0, -0.3 + i * 0.3);
    head.add(strand);
  }
  g.add(head);

  return g;
}

function buildChild() {
  const g = new THREE.Group();
  const mats = {
    coat: new THREE.MeshStandardMaterial({ color: 0xda9b4d, roughness: 0.95 }),
    hat: new THREE.MeshStandardMaterial({ color: 0x2f5f75, roughness: 0.95 }),
    pom: new THREE.MeshStandardMaterial({ color: 0xe9dcc3, roughness: 1 }),
    scarf: new THREE.MeshStandardMaterial({
      color: 0xeed6ad, roughness: 0.92, emissive: new THREE.Color('#2a2012'), emissiveIntensity: 0.4,
      side: THREE.DoubleSide,
    }),
    skin: new THREE.MeshStandardMaterial({ color: 0xd0a690, roughness: 0.85 }),
    hair: new THREE.MeshStandardMaterial({ color: 0x2d2030, roughness: 0.92 }),
    boots: new THREE.MeshStandardMaterial({ color: 0x1a1c2b, roughness: 0.85 }),
  };

  for (const sx of [-1, 1]) {
    g.add(capsuleBetween(new THREE.Vector3(sx * 0.077, 0.06, 0), new THREE.Vector3(sx * 0.077, 0.32, 0), 0.058, mats.coat));
    const boot = new THREE.Mesh(new THREE.SphereGeometry(0.065, 12, 8), mats.boots);
    boot.scale.set(1, 0.6, 1.5);
    boot.position.set(sx * 0.077, 0.04, -0.02);
    g.add(boot);
  }

  // puffy little coat
  const coat = latheMesh([
    [0.0, 0.25], [0.175, 0.245], [0.305, 0.25], [0.315, 0.34], [0.3, 0.48],
    [0.26, 0.63], [0.22, 0.76], [0.255, 0.85], [0.21, 0.92], [0.11, 0.96],
  ], mats.coat, 0.8);
  g.add(coat);

  // left arm reaching to the adult
  g.add(capsuleBetween(new THREE.Vector3(-0.19, 0.855, 0), new THREE.Vector3(-0.32, 0.89, 0.02), 0.062, mats.coat));
  g.add(capsuleBetween(new THREE.Vector3(-0.32, 0.89, 0.02), new THREE.Vector3(-0.425, 0.925, 0.03), 0.056, mats.coat));
  const handL = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 10), mats.skin);
  handL.position.set(-0.432, 0.925, 0.032);
  g.add(handL);

  // right arm pointing at the city
  g.add(capsuleBetween(new THREE.Vector3(0.17, 0.86, 0), new THREE.Vector3(0.29, 0.99, -0.05), 0.064, mats.coat));
  g.add(capsuleBetween(new THREE.Vector3(0.29, 0.99, -0.05), new THREE.Vector3(0.4, 1.115, -0.115), 0.058, mats.coat));
  const handR = new THREE.Mesh(new THREE.SphereGeometry(0.055, 14, 12), mats.skin);
  handR.position.set(0.407, 1.122, -0.12);
  g.add(handR);
  // pointing finger
  const finger = capsuleBetween(
    new THREE.Vector3(0.425, 1.14, -0.13),
    new THREE.Vector3(0.485, 1.208, -0.16),
    0.023, mats.skin
  );
  g.add(finger);

  // scarf
  const scarfRing = new THREE.Mesh(new THREE.TorusGeometry(0.125, 0.055, 9, 22), mats.scarf);
  scarfRing.rotation.x = Math.PI / 2;
  scarfRing.position.set(0, 0.945, 0);
  g.add(scarfRing);
  const scarfTail = makeRibbon([
    new THREE.Vector3(0.06, 0.94, 0.11),
    new THREE.Vector3(0.16, 0.86, 0.17),
    new THREE.Vector3(0.23, 0.73, 0.16),
    new THREE.Vector3(0.19, 0.6, 0.12),
  ], 0.095, mats.scarf);
  g.add(scarfTail);

  // head, tilted up toward the sky city
  const head = new THREE.Group();
  head.position.set(0, 1.045, -0.005);
  head.rotation.x = 0.2;
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.14, 20, 16), mats.skin);
  head.add(skull);
  const hat = new THREE.Mesh(new THREE.SphereGeometry(0.158, 20, 14), mats.hat);
  hat.position.set(0, 0.04, 0.022);
  hat.scale.set(1.0, 0.9, 1.0);
  head.add(hat);
  const brim = new THREE.Mesh(new THREE.TorusGeometry(0.143, 0.036, 9, 24), mats.hat);
  brim.rotation.x = Math.PI / 2;
  brim.position.set(0, -0.012, 0.012);
  head.add(brim);
  const pom = new THREE.Mesh(new THREE.SphereGeometry(0.056, 14, 12), mats.pom);
  pom.position.set(0.01, 0.2, 0.03);
  head.add(pom);
  // little hair tufts at the nape
  for (let i = 0; i < 4; i++) {
    const tuft = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), mats.hair);
    tuft.position.set(-0.075 + i * 0.05, -0.1, 0.085);
    tuft.scale.set(1, 1.4, 0.8);
    head.add(tuft);
  }
  g.add(head);

  return g;
}

// ---------------- the gnarled tree ----------------
function buildTree() {
  const g = new THREE.Group();
  const rnd = mulberry32(9182);
  const barkMat = new THREE.MeshStandardMaterial({ color: 0x1c2136, roughness: 1 });
  const leafMat = new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: 0.85, flatShading: true,
    emissive: new THREE.Color('#08161a'), emissiveIntensity: 0.45,
  });
  const leaves = [];
  const up = new THREE.Vector3(0, 1, 0);

  function branch(from, dir, length, radius, depth) {
    const to = from.clone().addScaledVector(dir, length);
    const geo = new THREE.CylinderGeometry(radius * 0.62, radius, length, 6, 1, false);
    const m = new THREE.Mesh(geo, barkMat);
    m.position.copy(from).add(to).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(up, dir.clone().normalize());
    g.add(m);
    const knuckle = new THREE.Mesh(new THREE.SphereGeometry(radius * 0.95, 6, 5), barkMat);
    knuckle.position.copy(to);
    g.add(knuckle);
    if (depth <= 0) {
      leaves.push(to.clone());
      for (let i = 0; i < 4; i++) {
        leaves.push(to.clone().add(new THREE.Vector3(
          (rnd() - 0.5) * 0.55, (rnd() - 0.5) * 0.36, (rnd() - 0.5) * 0.42
        )));
      }
      return;
    }
    const n = depth >= 2 ? 3 : 2;
    for (let i = 0; i < n; i++) {
      const tilt = 0.35 + rnd() * 0.55;
      const az = (i / n) * Math.PI * 2 + rnd() * 0.9;
      const perpA = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 0, 1));
      if (perpA.lengthSq() < 1e-4) perpA.set(1, 0, 0);
      perpA.normalize();
      const perpB = new THREE.Vector3().crossVectors(dir, perpA).normalize();
      const nd = dir.clone().multiplyScalar(Math.cos(tilt))
        .addScaledVector(perpA, Math.sin(tilt) * Math.cos(az))
        .addScaledVector(perpB, Math.sin(tilt) * Math.sin(az));
      nd.x += 0.22;
      nd.y += 0.16;
      nd.z += (rnd() - 0.5) * 0.2;
      nd.normalize();
      branch(to, nd, length * (0.62 + rnd() * 0.16), radius * (0.56 + rnd() * 0.12), depth - 1);
    }
  }
  branch(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.24, 1, 0.03).normalize(), 1.3, 0.15, 3);
  // a couple of roots
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    const to = new THREE.Vector3(Math.cos(a) * 0.34, 0.02, Math.sin(a) * 0.26);
    g.add(capsuleBetween(new THREE.Vector3(0, 0.1, 0), to, 0.055, barkMat));
  }

  // foliage
  const leafGeo = new THREE.IcosahedronGeometry(0.062, 0);
  const inst = new THREE.InstancedMesh(leafGeo, leafMat, leaves.length * 5);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  const palette = ['#224a42', '#2c5a4b', '#1b3b41', '#356a54', '#214651'].map((h) => new THREE.Color(h));
  let idx = 0;
  for (const center of leaves) {
    for (let k = 0; k < 5; k++) {
      p.copy(center).add(new THREE.Vector3((rnd() - 0.5) * 0.46, (rnd() - 0.5) * 0.34, (rnd() - 0.5) * 0.4));
      e.set(rnd() * 3, rnd() * 3, rnd() * 3);
      q.setFromEuler(e);
      s.set(0.65 + rnd() * 0.8, 0.5 + rnd() * 0.55, 0.55 + rnd() * 0.65);
      m.compose(p, q, s);
      inst.setMatrixAt(idx, m);
      const c = palette[Math.floor(rnd() * palette.length)].clone().multiplyScalar(0.9 + rnd() * 0.6);
      inst.setColorAt(idx, c);
      idx++;
    }
  }
  inst.instanceMatrix.needsUpdate = true;
  if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  inst.frustumCulled = false;
  g.add(inst);

  return g;
}

// ---------------- lantern ----------------
function buildLantern() {
  const g = new THREE.Group();
  const baseMat = new THREE.MeshStandardMaterial({ color: 0x3b3d54, roughness: 1 });
  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0xffb45e, roughness: 0.55,
    emissive: new THREE.Color('#ffb45e'), emissiveIntensity: 2.6,
  });
  const capMat = new THREE.MeshStandardMaterial({ color: 0x2a2436, roughness: 0.8 });
  const rock = new THREE.Mesh(new THREE.IcosahedronGeometry(0.16, 1), baseMat);
  rock.scale.set(1.25, 0.55, 1.1);
  rock.position.y = 0.07;
  g.add(rock);
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.115, 0.24, 16), bodyMat);
  body.position.y = 0.31;
  g.add(body);
  const top = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.12, 0.045, 12), capMat);
  top.position.y = 0.455;
  g.add(top);
  const bottom = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.09, 0.04, 12), capMat);
  bottom.position.y = 0.18;
  g.add(bottom);
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.011, 6, 16, Math.PI), capMat);
  handle.position.y = 0.47;
  g.add(handle);
  return g;
}

export function createLand({ scene, camera }) {
  const group = new THREE.Group();
  group.name = 'foreground';
  scene.add(group);
  const rand = makeRng(31337);

  // ---------------- hill ----------------
  {
    // only the upper cap of the ellipsoid: the foot of the hill dissolves into cloud
    const geo = new THREE.SphereGeometry(1, 96, 44, 0, Math.PI * 2, 0, Math.PI * 0.63);
    const pos = geo.attributes.position;
    const colors = [];
    const cLow = new THREE.Color('#132335');
    const cMid = new THREE.Color('#294a46');
    const cTop = new THREE.Color('#4a7a63');
    const cDirt = new THREE.Color('#3c3448');
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const ang = Math.atan2(z, x);
      const n = fbm(Math.cos(ang) * 2.2 + 2.1, Math.sin(ang) * 2.2 + y * 1.6 + 3.3, 4);
      const n2 = fbm(x * 3.4 + 5.0, z * 3.4 + 1.2, 3);
      const c = cLow.clone().lerp(cMid, smoothstep(-0.2, 0.35, y)).lerp(cTop, smoothstep(0.25, 0.95, y) * (0.55 + 0.45 * n));
      const dirt = smoothstep(0.62, 0.8, n2) * smoothstep(0.45, 0.85, y) * 0.45;
      c.lerp(cDirt, dirt);
      c.multiplyScalar(0.86 + 0.38 * n2);
      colors.push(c.r, c.g, c.b);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 1.0, metalness: 0,
      emissive: new THREE.Color('#081418'), emissiveIntensity: 0.55,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(hill.cx, hill.cy, hill.cz);
    mesh.scale.set(hill.rx, hill.ry, hill.rz);
    group.add(mesh);
  }

  // ---------------- grass ----------------
  const windUniform = { value: 0 };
  {
    const bladeGeo = new THREE.PlaneGeometry(0.036, 1, 1, 4);
    bladeGeo.translate(0, 0.5, 0);
    // taper the tip
    const p = bladeGeo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      p.setX(i, p.getX(i) * (1 - 0.75 * y));
    }
    const bladeMat = new THREE.MeshStandardMaterial({
      color: 0xffffff, roughness: 1, metalness: 0, side: THREE.DoubleSide,
      emissive: new THREE.Color('#06100f'), emissiveIntensity: 0.6,
    });
    bladeMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = windUniform;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;')
        .replace('#include <begin_vertex>', `
          #include <begin_vertex>
          vec4 iw = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          float sway = sin(uTime * 1.45 + iw.x * 1.9 + iw.z * 1.3) * 0.11
                     + sin(uTime * 2.6 + iw.x * 4.1 + 1.7) * 0.035;
          transformed.x += sway * position.y * position.y;
          transformed.z += sway * 0.35 * position.y * position.y;
        `);
    };
    const N = 1000;
    const inst = new THREE.InstancedMesh(bladeGeo, bladeMat, N);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const s = new THREE.Vector3();
    const posV = new THREE.Vector3();
    const bladeColors = ['#37665a', '#437767', '#2e554f', '#4c8068', '#264a4a'].map((h) => new THREE.Color(h));
    let placed = 0;
    let guard = 0;
    while (placed < N && guard < N * 30) {
      guard++;
      const x = hill.cx - 2.5 + rand() * 4.3;
      const z = hill.cz - 1.9 + rand() * 3.4;
      const dx = (x - hill.cx) / hill.rx;
      const dz = (z - hill.cz) / hill.rz;
      const t = 1 - dx * dx - dz * dz;
      if (t < 0.1) continue;
      // denser near the crest
      if (rand() > 0.25 + t * 1.2) continue;
      const y = hillY(x, z);
      posV.set(x, y - 0.015, z);
      e.set((rand() - 0.5) * 0.35, rand() * Math.PI * 2, (rand() - 0.5) * 0.35);
      q.setFromEuler(e);
      const hgt = 0.12 + rand() * 0.2;
      s.set(0.75 + rand() * 0.9, hgt, 1);
      m.compose(posV, q, s);
      inst.setMatrixAt(placed, m);
      const c = bladeColors[Math.floor(rand() * bladeColors.length)].clone().multiplyScalar(0.72 + rand() * 0.6);
      // grass near the lantern gets a warm kiss
      const dl = Math.hypot(x - 0.62, z - 4.3);
      if (dl < 1.0) {
        const k = (1 - dl / 1.0) * 0.9;
        c.r += 0.22 * k; c.g += 0.11 * k;
      }
      inst.setColorAt(placed, c);
      placed++;
    }
    inst.count = placed;
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.frustumCulled = false;
    group.add(inst);
  }

  // ---------------- glowing wildflowers ----------------
  {
    const N = 46;
    const geo = new THREE.SphereGeometry(0.015, 6, 4);
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.6, 0.7, 0.95) });
    const inst = new THREE.InstancedMesh(geo, mat, N);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const p = new THREE.Vector3();
    const flowerPalette = [
      new THREE.Color(0.6, 0.7, 0.95), new THREE.Color(0.85, 0.85, 1.0),
      new THREE.Color(0.9, 0.7, 0.85), new THREE.Color(0.95, 0.85, 0.55),
    ];
    let n = 0;
    let guard = 0;
    while (n < N && guard < 3000) {
      guard++;
      const x = hill.cx - 2.2 + rand() * 4.0;
      const z = hill.cz - 1.6 + rand() * 3.0;
      const dx = (x - hill.cx) / hill.rx;
      const dz = (z - hill.cz) / hill.rz;
      if (1 - dx * dx - dz * dz < 0.2) continue;
      const y = hillY(x, z) + 0.12 + rand() * 0.22;
      p.set(x, y, z);
      q.identity();
      const sc = 0.6 + rand() * 1.1;
      s.set(sc, sc, sc);
      m.compose(p, q, s);
      inst.setMatrixAt(n, m);
      inst.setColorAt(n, flowerPalette[Math.floor(rand() * flowerPalette.length)]);
      n++;
    }
    inst.count = n;
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.frustumCulled = false;
    group.add(inst);
  }

  // ---------------- tree ----------------
  const treeBase = new THREE.Vector3(-2.65, hillY(-2.65, 4.25) - 0.06, 4.25);
  const tree = buildTree();
  tree.position.copy(treeBase);
  tree.rotation.y = -0.12;
  group.add(tree);

  // ---------------- lantern ----------------
  const lanternPos = new THREE.Vector3(0.62, hillY(0.62, 4.3), 4.3);
  const lantern = buildLantern();
  lantern.position.copy(lanternPos);
  group.add(lantern);
  const glowTex = makeGlowTexture(256);
  const lanternGlow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTex,
    color: hdr('#ffb15c', 0.9),
    transparent: true,
    opacity: 0.6,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  }));
  lanternGlow.position.copy(lanternPos).add(new THREE.Vector3(0, 0.31, 0));
  lanternGlow.scale.set(1.05, 1.05, 1);
  group.add(lanternGlow);
  const lanternLight = new THREE.PointLight('#ffac5e', 2.0, 8, 2.2);
  lanternLight.position.copy(lanternPos).add(new THREE.Vector3(0, 0.33, 0));
  group.add(lanternLight);

  // ---------------- characters ----------------
  const chars = new THREE.Group();
  group.add(chars);

  const adultPos = new THREE.Vector3(-0.82, hillY(-0.82, 4.35) - 0.075, 4.35);
  const adult = buildAdult();
  adult.position.copy(adultPos);
  adult.rotation.y = -0.14;
  chars.add(adult);

  const childPos = new THREE.Vector3(0.02, hillY(0.02, 4.5), 4.5);
  const child = buildChild();
  child.position.copy(childPos);
  child.rotation.y = -0.26;
  chars.add(child);

  // hands meeting point (a small warm bounce of shared grip)
  const clasp = new THREE.Mesh(
    new THREE.SphereGeometry(0.072, 14, 12),
    new THREE.MeshStandardMaterial({ color: 0xc29a85, roughness: 0.85 })
  );
  clasp.position.set(-0.405, adultPos.y + 0.86, 4.44);
  chars.add(clasp);

  // ---------------- fireflies ----------------
  const fireflies = [];
  {
    const flyMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: hdr('#d8e57c', 1.0),
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    for (let i = 0; i < 17; i++) {
      const sp = new THREE.Sprite(flyMat);
      const bx = -2.8 + rand() * 4.4;
      const bz = 2.8 + rand() * 3.0;
      const by = hillY(bx, bz) + 0.25 + rand() * 1.25;
      sp.position.set(bx, by, bz);
      const sc = 0.045 + rand() * 0.06;
      sp.scale.setScalar(sc);
      group.add(sp);
      fireflies.push({
        sp, base: new THREE.Vector3(bx, by, bz),
        phase: rand() * Math.PI * 2, radius: 0.15 + rand() * 0.4,
        speed: 0.25 + rand() * 0.45, rise: 0.1 + rand() * 0.25,
        sc,
      });
    }
  }

  function update(t, dt) {
    windUniform.value = t;
    for (const f of fireflies) {
      f.sp.position.set(
        f.base.x + Math.sin(t * f.speed + f.phase) * f.radius + Math.sin(t * 0.31 + f.phase * 2.0) * f.radius * 0.6,
        f.base.y + Math.sin(t * f.speed * 0.7 + f.phase * 1.6) * f.rise,
        f.base.z + Math.cos(t * f.speed * 0.8 + f.phase) * f.radius * 0.8
      );
      const pulse = 0.55 + 0.45 * Math.pow(0.5 + 0.5 * Math.sin(t * 1.9 + f.phase * 5.1), 2.0);
      f.sp.scale.setScalar(f.sc * (0.65 + 0.6 * pulse));
      f.sp.material.opacity = 0.8; // shared
    }
    // lantern flicker (subtle, warm)
    lanternLight.intensity = 2.0 + Math.sin(t * 7.3) * 0.12 + Math.sin(t * 13.1) * 0.06;
    lanternGlow.material.opacity = 0.58 + Math.sin(t * 5.7) * 0.04;
  }

  return {
    group, update,
    lanternLight,
    adult, child,
    lanternPos,
  };
}
