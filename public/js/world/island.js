// Địa hình và cảnh quan. Trả về danh sách vật cản tròn để nhân vật không đi xuyên.
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { SHOP } from '../../../shared/activities.js';
import { PALMS } from '../../../shared/interactions.js';
import { groundHeight, terrainHeight, WORLD } from '../../../shared/world.js';
import { beam, glowTexture, mat, mergeByMaterial, mesh, seeded, signMesh, signPost } from './helpers.js';

const v = (x, y, z) => new THREE.Vector3(x, y, z);
const TAU = Math.PI * 2;

function createTerrain() {
  const radii = [0];
  for (let r = 0.7; r < 33; r += 0.55) radii.push(r);
  for (let r = 33; r <= 56; r += 2.3) radii.push(r);
  const segments = 160;
  const positions = [];
  const colors = [];
  const index = [];
  const grass = new THREE.Color('#70E000').multiplyScalar(0.92);
  const grassDark = new THREE.Color('#55bf14');
  const sand = new THREE.Color('#F4E2C6');
  const wet = new THREE.Color('#e0c796');
  const deep = new THREE.Color('#79b9a6');
  const color = new THREE.Color();

  for (const r of radii) {
    for (let s = 0; s <= segments; s += 1) {
      const a = (s / segments) * TAU;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const y = r <= 30 ? terrainHeight(x, z) : terrainHeight(Math.cos(a) * 30, Math.sin(a) * 30) - (r - 30) * 0.24;
      positions.push(x, y, z);

      color.copy(sand);
      color.lerp(wet, THREE.MathUtils.smoothstep(-y, -0.2, 0.05));
      color.lerp(deep, THREE.MathUtils.smoothstep(-y, 0.5, 3));
      const edge = WORLD.grassRadius - 2.4 + Math.sin(a * 5) * 0.9 + Math.sin(a * 11 + 1) * 0.45;
      const blend = 1 - THREE.MathUtils.smoothstep(r, edge - 0.35, edge + 0.35);
      if (blend > 0) {
        const patch = 0.5 + 0.5 * Math.sin(x * 0.7 + Math.sin(z * 0.5) * 2) * Math.cos(z * 0.62);
        color.lerp(grass.clone().lerp(grassDark, patch * 0.75), blend);
      }
      colors.push(color.r, color.g, color.b);
    }
  }
  const row = segments + 1;
  for (let i = 0; i < radii.length - 1; i += 1) {
    for (let s = 0; s < segments; s += 1) {
      const a = i * row + s;
      index.push(a, a + 1, a + row, a + 1, a + row + 1, a + row);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  const terrain = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true }));
  terrain.receiveShadow = true;
  return terrain;
}

/** Một tàu lá dừa: dải cong rủ xuống, mép răng cưa. */
function leafGeometry(length) {
  const steps = 14;
  const positions = [];
  const index = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const x = t * length;
    const y = t * 1.35 - t * t * 2.25;
    const width = Math.sin(Math.PI * Math.min(t * 0.88 + 0.08, 1)) * 0.66 * (i % 2 ? 0.7 : 1);
    positions.push(x, y - width * 0.28, -width, x, y + 0.03, 0, x, y - width * 0.28, width);
  }
  for (let i = 0; i < steps; i += 1) {
    const a = i * 3;
    index.push(a, a + 1, a + 3, a + 1, a + 4, a + 3, a + 1, a + 2, a + 4, a + 2, a + 5, a + 4);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

function createPalm(x, z, height, leanAngle, random) {
  const base = terrainHeight(x, z) - 0.15;
  const trunk = new THREE.Group();
  const lean = height * 0.3;
  const curve = new THREE.QuadraticBezierCurve3(
    v(0, 0, 0),
    v(Math.cos(leanAngle) * lean * 0.15, height * 0.6, Math.sin(leanAngle) * lean * 0.15),
    v(Math.cos(leanAngle) * lean, height, Math.sin(leanAngle) * lean),
  );
  const joints = 10;
  for (let i = 0; i < joints; i += 1) {
    const radius = 0.31 - (i / joints) * 0.14;
    const from = curve.getPoint(i / joints);
    const to = curve.getPoint((i + 1.12) / joints);
    trunk.add(beam(from, to, radius * 0.86, radius * 1.12, mat(i % 2 ? '#b98552' : '#a97545')));
  }
  trunk.position.set(x, base, z);

  const crown = new THREE.Group();
  const greens = ['#3fb64a', '#58cc45', '#2fa355'];
  for (let i = 0; i < 9; i += 1) {
    const leaf = mesh(leafGeometry(3 + random() * 0.8), mat(greens[i % 3], { side: THREE.DoubleSide }));
    leaf.rotation.set(0, (i / 9) * TAU + random() * 0.3, i % 3 === 0 ? 0.35 : random() * 0.12 - 0.05, 'YZX');
    crown.add(leaf);
  }
  for (let i = 0; i < 3; i += 1) {
    const a = (i / 3) * TAU + 0.5;
    crown.add(mesh(new THREE.SphereGeometry(0.23, 10, 8), mat('#8a5a2e'), Math.cos(a) * 0.27, -0.24, Math.sin(a) * 0.27));
  }
  const merged = mergeByMaterial(crown);
  const top = curve.getPoint(1);
  merged.position.set(x + top.x, base + top.y, z + top.z);
  return { trunk, crown: merged, phase: random() * TAU };
}

function createPier(statics) {
  const { pier } = WORLD;
  const woods = [mat('#c8915a'), mat('#b57f4c'), mat('#d29d66')];
  const dark = mat('#7d5433');
  const width = pier.halfWidth * 2 + 0.3;
  let i = 0;
  for (let z = pier.startZ + 0.25; z <= pier.endZ + 0.2; z += 0.55) {
    const y = groundHeight(0, Math.min(z, pier.endZ)) - 0.06;
    statics.add(mesh(new THREE.BoxGeometry(width, 0.13, 0.49), woods[(i * 7) % 3], 0, y, z));
    i += 1;
  }
  for (const side of [-1, 1]) {
    const x = side * (pier.halfWidth + 0.14);
    for (let z = 28; z <= 44; z += 3.2) {
      statics.add(beam(v(x, -2.4, z), v(x, pier.deckHeight + 0.55, z), 0.17, 0.15, dark));
      statics.add(mesh(new THREE.SphereGeometry(0.18, 10, 8), woods[1], x, pier.deckHeight + 0.58, z));
      if (z + 3.2 <= 44) {
        const mid = v(x, pier.deckHeight + 0.2, z + 1.6);
        statics.add(beam(v(x, pier.deckHeight + 0.42, z), mid, 0.035, 0.035, mat('#e8d3a8'), 5));
        statics.add(beam(mid, v(x, pier.deckHeight + 0.42, z + 3.2), 0.035, 0.035, mat('#e8d3a8'), 5));
      }
    }
  }
}

function createLanterns(group, statics) {
  const glass = new THREE.MeshBasicMaterial({ color: '#ffd27a' });
  const glow = new THREE.SpriteMaterial({ map: glowTexture('rgba(255,205,110,.75)', 'rgba(255,205,110,0)'), depthWrite: false, blending: THREE.AdditiveBlending });
  const spots = [[1, 31.2], [-1, 37.6], [1, 44], [-1, 44]];
  for (const [side, z] of spots) {
    const x = side * (WORLD.pier.halfWidth + 0.14);
    const top = WORLD.pier.deckHeight + 1.75;
    statics.add(beam(v(x, WORLD.pier.deckHeight, z), v(x, top, z), 0.08, 0.07, mat('#7d5433')));
    statics.add(beam(v(x, top, z), v(x - side * 0.42, top, z), 0.05, 0.05, mat('#7d5433')));
    const lx = x - side * 0.42;
    statics.add(mesh(new THREE.ConeGeometry(0.24, 0.17, 8), mat('#cf4f4b'), lx, top - 0.09, z));
    statics.add(mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.05, 8), mat('#cf4f4b'), lx, top - 0.48, z));
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 10), glass);
    lamp.position.set(lx, top - 0.31, z);
    const halo = new THREE.Sprite(glow);
    halo.scale.setScalar(1.15);
    halo.position.copy(lamp.position);
    group.add(lamp, halo);
  }
  const light = new THREE.PointLight('#ffbf66', 7, 9, 2);
  light.position.set(0, WORLD.pier.deckHeight + 1.5, 43);
  group.add(light);
}

function createCampfire(group, statics, colliders) {
  const y = terrainHeight(0, 0);
  const random = seeded(31);
  for (let i = 0; i < 11; i += 1) {
    const a = (i / 11) * TAU;
    const stone = mesh(new THREE.DodecahedronGeometry(0.23 + random() * 0.08, 0), mat(i % 2 ? '#a9a5a0' : '#8f8b88'), Math.cos(a) * 0.86, y + 0.1, Math.sin(a) * 0.86);
    stone.rotation.set(random() * 3, random() * 3, 0);
    statics.add(stone);
  }
  for (let i = 0; i < 5; i += 1) {
    const a = (i / 5) * TAU;
    statics.add(beam(v(Math.cos(a) * 0.62, y + 0.06, Math.sin(a) * 0.62), v(-Math.cos(a) * 0.12, y + 0.58, -Math.sin(a) * 0.12), 0.12, 0.09, mat('#6e4426')));
  }
  colliders.push({ x: 0, z: 0, r: 1.15 });

  for (let i = 0; i < 4; i += 1) {
    const a = Math.PI / 4 + (i / 4) * TAU;
    const cx = Math.cos(a) * 3.25;
    const cz = Math.sin(a) * 3.25;
    const tx = -Math.sin(a);
    const tz = Math.cos(a);
    const ly = terrainHeight(cx, cz) + 0.24;
    const from = v(cx - tx * 1.05, ly, cz - tz * 1.05);
    const to = v(cx + tx * 1.05, ly, cz + tz * 1.05);
    statics.add(beam(from, to, 0.3, 0.3, mat('#9a6a41'), 10));
    for (const end of [from, to]) {
      const cap = end.clone().sub(v(cx, ly, cz)).multiplyScalar(1.012).add(v(cx, ly, cz));
      statics.add(beam(end, cap, 0.25, 0.25, mat('#e6c18d'), 10));
    }
    for (const k of [-0.7, 0, 0.7]) colliders.push({ x: cx + tx * k, z: cz + tz * k, r: 0.34 });
  }

  const flames = [['#ff6b35', 0.44, 1.15], ['#ffa62b', 0.31, 0.95], ['#ffe27a', 0.18, 0.66]].map(([color, radius, h], i) => {
    const geometry = new THREE.ConeGeometry(radius, h, 9);
    geometry.translate(0, h / 2, 0);
    const flame = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8 + i * 0.07, depthWrite: false }));
    flame.position.y = y + 0.18;
    flame.renderOrder = 2 + i;
    group.add(flame);
    return flame;
  });

  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture('rgba(255,140,60,.34)', 'rgba(255,160,60,0)'), depthWrite: false, blending: THREE.AdditiveBlending }));
  halo.position.set(0, y + 0.65, 0);
  group.add(halo);

  const light = new THREE.PointLight('#ff8438', 11, 12, 1.7);
  light.position.set(0, y + 1.15, 0);
  group.add(light);

  const count = 26;
  const embers = new THREE.BufferGeometry();
  const positions = new Float32Array(count * 3);
  embers.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const points = new THREE.Points(embers, new THREE.PointsMaterial({ color: '#ffc566', size: 0.085, transparent: true, depthWrite: false }));
  points.frustumCulled = false;
  group.add(points);

  return (t) => {
    const flicker = Math.sin(t * 11) * 0.5 + Math.sin(t * 17.3) * 0.3 + Math.sin(t * 5.1) * 0.2;
    light.intensity = 11 + flicker * 3.5;
    halo.scale.setScalar(2.7 + flicker * 0.25);
    flames.forEach((flame, i) => {
      flame.scale.set(1 + Math.sin(t * 9 + i * 2) * 0.09, 1 + Math.sin(t * 13 + i) * 0.16 + flicker * 0.07, 1 + Math.cos(t * 8 + i) * 0.09);
      flame.rotation.set(Math.sin(t * 6 + i) * 0.08, t * (i % 2 ? 1.4 : -1.1), Math.cos(t * 7 + i) * 0.08);
    });
    for (let i = 0; i < count; i += 1) {
      const life = (t * (0.38 + (i % 5) * 0.05) + i / count) % 1;
      positions[i * 3] = Math.sin(i * 7.1 + t * 1.6) * 0.38 * (0.3 + life);
      positions[i * 3 + 1] = y + 0.5 + life * 2.5;
      positions[i * 3 + 2] = Math.cos(i * 3.7 + t * 1.3) * 0.38 * (0.3 + life);
    }
    embers.attributes.position.needsUpdate = true;
  };
}

function createBar(group, statics, colliders) {
  const x = -13.5;
  const z = 8;
  const turn = Math.atan2(-x, 12 - z); // Mặt quầy hướng về phía người mới đến
  const y = terrainHeight(x, z) - 0.08;
  const bar = new THREE.Group();
  bar.position.set(x, y, z);
  bar.rotation.y = turn;

  const bamboo = [mat('#dbad5e'), mat('#c99a4d')];
  for (let i = 0; i < 15; i += 1) {
    bar.add(mesh(new THREE.CylinderGeometry(0.12, 0.12, 1.05, 9), bamboo[i % 2], -1.65 + i * 0.236, 0.55, 0.45));
  }
  bar.add(mesh(new THREE.BoxGeometry(3.5, 1, 0.65), mat('#b07b46'), 0, 0.53, 0.08));
  bar.add(mesh(new THREE.BoxGeometry(3.9, 0.15, 1.15), mat('#8a5a35'), 0, 1.14, 0.22));
  for (const [px, pz] of [[-1.9, -0.9], [1.9, -0.9], [-1.9, 0.75], [1.9, 0.75]]) {
    bar.add(mesh(new THREE.CylinderGeometry(0.11, 0.13, 3, 9), mat('#9a6a41'), px, 1.5, pz));
  }
  // Mái lá cọ nhiều tầng
  const thatch = [mat('#c9a24a', { flatShading: true }), mat('#b58c38', { flatShading: true }), mat('#dbb760', { flatShading: true })];
  [[3.25, 0.9, 3.12], [2.5, 0.85, 3.55], [1.55, 0.8, 4]].forEach(([r, h, level], i) => {
    const roof = mesh(new THREE.ConeGeometry(r, h, 18, 1, true), mat(['#c9a24a', '#b58c38', '#dbb760'][i], { side: THREE.DoubleSide, flatShading: true }), 0, level, -0.05);
    roof.scale.z = 0.76;
    bar.add(roof);
  });
  for (let i = 0; i < 30; i += 1) {
    const a = (i / 30) * TAU;
    const strand = mesh(new THREE.ConeGeometry(0.18, 0.55, 4), thatch[i % 3], Math.cos(a) * 3.14, 2.5 + (i % 2) * 0.06, Math.sin(a) * 2.39 - 0.05);
    strand.rotation.set(Math.PI, -a, 0);
    bar.add(strand);
  }
  for (const px of [-1.15, 0.05, 1.2]) {
    bar.add(mesh(new THREE.SphereGeometry(0.23, 12, 9), mat('#6fbf3b'), px, 1.42, 0.3));
    bar.add(mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.03, 12), mat('#fdf6e3'), px, 1.64, 0.3));
    bar.add(beam(v(px, 1.55, 0.3), v(px + 0.16, 1.98, 0.33), 0.025, 0.025, mat('#ff6f91'), 6));
    bar.add(mesh(new THREE.SphereGeometry(0.075, 8, 6), mat('#ffc75f'), px - 0.13, 1.66, 0.36));
  }
  for (const px of [-1.2, 0, 1.2]) {
    bar.add(mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.14, 14), mat('#ff8f7a'), px, 0.72, 1.5));
    bar.add(mesh(new THREE.CylinderGeometry(0.07, 0.11, 0.66, 8), mat('#8a5a35'), px, 0.34, 1.5));
  }

  const merged = mergeByMaterial(bar);
  const sign = signMesh('NƯỚC DỪA');
  sign.position.set(0, 2.55, 2.5);
  merged.add(sign);
  group.add(merged);

  const toWorld = (lx, lz) => ({ x: x + lx * Math.cos(turn) + lz * Math.sin(turn), z: z - lx * Math.sin(turn) + lz * Math.cos(turn) });
  for (const lx of [-1.4, -0.45, 0.45, 1.4]) colliders.push({ ...toWorld(lx, 0.15), r: 0.68 });
  for (const lx of [-1.2, 0, 1.2]) colliders.push({ ...toWorld(lx, 1.5), r: 0.3 });
  for (const lx of [-1.9, 1.9]) colliders.push({ ...toWorld(lx, -0.9), r: 0.18 });
}

/** Tiệm Xinh: sạp có mái sọc hồng-trắng, giá treo áo, mũ trên quầy và ma-nơ-canh. Đối xứng với quầy nước dừa. */
function createBoutique(group, colliders) {
  const x = 13.6;
  const z = 8;
  const turn = Math.atan2(-x, 12 - z);
  const y = terrainHeight(x, z) - 0.08;
  const shop = new THREE.Group();
  shop.position.set(x, y, z);
  shop.rotation.y = turn;

  const wood = mat('#a86f43');
  shop.add(mesh(new THREE.BoxGeometry(3.7, 2.3, 0.08), mat('#fdf0d8'), 0, 1.18, -1.05));
  shop.add(mesh(new THREE.BoxGeometry(3.5, 0.95, 0.7), mat('#d99b6c'), 0, 0.48, 0.55));
  shop.add(mesh(new THREE.BoxGeometry(3.8, 0.12, 1.0), mat('#8a5a35'), 0, 0.99, 0.55));
  for (const [px, pz, h] of [[-1.85, -1.0, 2.75], [1.85, -1.0, 2.75], [-1.85, 1.15, 2.3], [1.85, 1.15, 2.3]]) {
    shop.add(mesh(new THREE.CylinderGeometry(0.08, 0.1, h, 8), wood, px, h / 2, pz));
  }
  // Mái vải sọc dốc xuống phía trước, diềm tròn
  const tilt = Math.atan2(0.45, 2.3);
  for (let i = 0; i < 10; i += 1) {
    const px = -1.8 + i * 0.4;
    const stripe = mat(i % 2 ? '#fff5f8' : '#ff8fb1');
    const cloth = mesh(new THREE.BoxGeometry(0.4, 0.06, 2.35), stripe, px, 2.55, 0.1);
    cloth.rotation.x = tilt;
    shop.add(cloth);
    const frill = mesh(new THREE.SphereGeometry(0.2, 10, 6), stripe, px, 2.28, 1.3);
    frill.scale.set(1, 0.75, 0.35);
    shop.add(frill);
  }
  // Giá treo áo
  shop.add(beam(v(-1.7, 2.0, -0.6), v(1.7, 2.0, -0.6), 0.03, 0.03, wood, 6));
  ['#ffd23f', '#ff5d8f', '#8ecae6', '#b5e48c', '#cdb4db', '#ff8552'].forEach((color, i) => {
    const px = -1.45 + i * 0.58;
    shop.add(mesh(new THREE.BoxGeometry(0.34, 0.4, 0.05), mat(color), px, 1.74, -0.6));
    for (const side of [-1, 1]) shop.add(mesh(new THREE.BoxGeometry(0.17, 0.11, 0.05), mat(color), px + side * 0.24, 1.9, -0.6));
    shop.add(mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.1, 5), mat('#7a5a45'), px, 1.97, -0.6));
  });
  // Mũ và áo gấp trên quầy
  const sun = mat('#efc86a');
  shop.add(mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.03, 20), sun, -1.2, 1.07, 0.55));
  shop.add(mesh(new THREE.SphereGeometry(0.2, 12, 8, 0, TAU, 0, Math.PI / 2), sun, -1.2, 1.08, 0.55));
  shop.add(mesh(new THREE.ConeGeometry(0.4, 0.28, 18), mat('#ecd9a0'), -0.4, 1.19, 0.55));
  [['#ff5d8f', 0.12], ['#8ecae6', 0.24], ['#ffd23f', 0.36]].forEach(([color, h], i) => shop.add(mesh(new THREE.BoxGeometry(0.55, 0.12, 0.42), mat(color), 0.6 + (i % 2) * 0.03, 1.1 + h - 0.06, 0.55)));
  shop.add(mesh(new THREE.SphereGeometry(0.17, 12, 8, 0, TAU, 0, Math.PI / 2), mat('#e5484d'), 1.35, 1.05, 0.6));
  // Ma-nơ-canh đội mũ cói bên phải, gương bên trái
  const body = new THREE.Group();
  body.position.set(2.55, 0, 0.45);
  body.add(mesh(new THREE.CylinderGeometry(0.04, 0.05, 1.1, 8), wood, 0, 0.55, 0));
  body.add(mesh(new THREE.CylinderGeometry(0.2, 0.17, 0.2, 12), wood, 0, 0.05, 0));
  body.add(mesh(new THREE.CapsuleGeometry(0.2, 0.3, 6, 12), mat('#ffd23f'), 0, 1.3, 0));
  body.add(mesh(new THREE.SphereGeometry(0.2, 12, 10, 0, TAU, 0, Math.PI * 0.5), mat('#ffd23f'), 0, 1.45, 0));
  body.add(mesh(new THREE.SphereGeometry(0.14, 12, 10), mat('#f5d3b3'), 0, 1.78, 0));
  body.add(mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.02, 20), sun, 0, 1.87, 0));
  body.add(mesh(new THREE.SphereGeometry(0.15, 12, 8, 0, TAU, 0, Math.PI / 2), sun, 0, 1.87, 0));
  shop.add(body);
  const mirror = new THREE.Group();
  mirror.position.set(-2.55, 0, 0.5);
  mirror.rotation.y = -0.35;
  const frame = mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.06, 24), wood, 0, 1.05, 0);
  frame.rotation.x = Math.PI / 2;
  frame.scale.set(1, 1, 1.3);
  const glass = mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.02, 24), mat('#bfe9ff'), 0, 1.05, 0.04);
  glass.rotation.x = Math.PI / 2;
  glass.scale.set(1, 1, 1.3);
  mirror.add(frame, glass);
  for (const px of [-0.3, 0.3]) mirror.add(beam(v(px, 0.65, 0), v(px * 1.4, 0.0, -0.18), 0.03, 0.03, wood, 6));
  shop.add(mirror);

  const merged = mergeByMaterial(shop);
  const sign = signMesh('TIỆM XINH');
  sign.position.set(0, 3.2, 0.05);
  const board = mesh(new THREE.BoxGeometry(2.4, 0.66, 0.07), mat('#a86f43'), 0, 3.2, -0.02);
  merged.add(board, sign);
  group.add(merged);

  const toWorld = (lx, lz) => ({ x: x + lx * Math.cos(turn) + lz * Math.sin(turn), z: z - lx * Math.sin(turn) + lz * Math.cos(turn) });
  for (const lx of [-1.3, -0.45, 0.45, 1.3]) colliders.push({ ...toWorld(lx, 0.55), r: 0.62 });
  colliders.push({ ...toWorld(2.55, 0.45), r: 0.3 }, { ...toWorld(-2.55, 0.5), r: 0.35 });
  for (const lx of [-1.85, 1.85]) colliders.push({ ...toWorld(lx, -1), r: 0.16 });
}

function rockGeometry(seed) {
  let geometry = new THREE.IcosahedronGeometry(1, 2);
  geometry.deleteAttribute('uv');
  geometry.deleteAttribute('normal');
  geometry = mergeVertices(geometry);
  const p = geometry.attributes.position;
  for (let i = 0; i < p.count; i += 1) {
    const k = 1 + Math.sin(p.getX(i) * 3.1 + seed) * Math.cos(p.getY(i) * 2.7 + seed * 2) * Math.sin(p.getZ(i) * 3.4) * 0.22;
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k);
  }
  geometry.computeVertexNormals();
  return geometry;
}

function createRocks(statics, colliders) {
  const random = seeded(99);
  const spots = [[23, 13, 1.3], [24.6, 11.6, 0.7], [-25, 10, 1], [-23.6, -15, 1.5], [-22, -16.6, 0.8], [4, -26, 1.2], [26, -6, 0.9], [-7.5, 25.5, 0.8], [18, -18, 0.7], [8.5, -7.5, 0.7], [-6, -12, 0.55]];
  spots.forEach(([x, z, size], i) => {
    const rock = mesh(rockGeometry(i), mat(['#bdb7ae', '#a7a39e', '#cbc2b4'][i % 3]), x, terrainHeight(x, z) + size * 0.22, z);
    rock.scale.set(size * (1 + random() * 0.25), size * 0.66, size);
    rock.rotation.y = random() * TAU;
    statics.add(rock);
    colliders.push({ x, z, r: size * 0.95 });
  });
}

function createFlora(statics) {
  const random = seeded(2024);
  const petals = ['#ff5d8f', '#ffbe3d', '#ff8552', '#d567d9', '#ffffff'];
  const ball = new THREE.SphereGeometry(1, 9, 7);
  const bushes = [[7, 6], [-7.5, 5], [10, -3], [-10, -2], [5.5, -11], [-3, -13.5], [11.5, 3.2], [-8, 11], [3.5, -6.5], [-12, -6], [8, 11], [13, -8], [-4, 14], [-15, 1]];
  bushes.forEach(([x, z], b) => {
    const y = terrainHeight(x, z);
    const color = petals[b % petals.length];
    for (let i = 0; i < 4; i += 1) {
      const size = 0.32 + random() * 0.22;
      const leaf = mesh(ball, mat(i % 2 ? '#37a845' : '#48bd3f'), x + (random() - 0.5) * 0.9, y + size * 0.5, z + (random() - 0.5) * 0.9);
      leaf.scale.set(size, size * 0.85, size);
      statics.add(leaf);
    }
    for (let i = 0; i < 7; i += 1) {
      const a = random() * TAU;
      const d = random() * 0.62;
      const fx = x + Math.cos(a) * d;
      const fz = z + Math.sin(a) * d;
      const fy = y + 0.62 - d * 0.35 + random() * 0.12;
      for (let k = 0; k < 5; k += 1) {
        const pa = (k / 5) * TAU;
        const petal = mesh(ball, mat(color), fx + Math.cos(pa) * 0.085, fy, fz + Math.sin(pa) * 0.085);
        petal.scale.set(0.075, 0.04, 0.075);
        statics.add(petal);
      }
      const heart = mesh(ball, mat('#ffd84d'), fx, fy + 0.03, fz);
      heart.scale.setScalar(0.047);
      statics.add(heart);
    }
  });

  // Cỏ lún phún
  const blade = new THREE.ConeGeometry(0.06, 0.28, 4);
  blade.translate(0, 0.14, 0);
  const tufts = new THREE.InstancedMesh(blade, mat('#62cf0a'), 900);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 900; i += 3) {
    const a = random() * TAU;
    const r = 4.6 + Math.sqrt(random()) * 9;
    for (let k = 0; k < 3; k += 1) {
      const x = Math.cos(a) * r + (k - 1) * 0.1;
      const z = Math.sin(a) * r + (random() - 0.5) * 0.14;
      dummy.position.set(x, terrainHeight(x, z) - 0.02, z);
      dummy.rotation.set((random() - 0.5) * 0.5, random() * 3, (k - 1) * 0.35);
      dummy.scale.setScalar(0.65 + random() * 0.6);
      dummy.updateMatrix();
      tufts.setMatrixAt(i + k, dummy.matrix);
    }
  }
  tufts.receiveShadow = true;
  return tufts;
}

function createBeachProps(statics, colliders) {
  // Dù biển và khăn trải
  const x = 15.5;
  const z = 15.5;
  const y = terrainHeight(x, z);
  statics.add(beam(v(x, y, z), v(x - 0.3, y + 2.5, z), 0.07, 0.06, mat('#f4efe4')));
  for (let i = 0; i < 8; i += 1) {
    const slice = mesh(new THREE.ConeGeometry(1.8, 0.65, 3, 1, true, (i / 8) * TAU, TAU / 8), mat(i % 2 ? '#ff7f6e' : '#fff6e4', { side: THREE.DoubleSide }), x - 0.32, y + 2.55, z);
    statics.add(slice);
  }
  for (let i = 0; i < 5; i += 1) {
    const tz = z - 0.8 + i * 0.4;
    statics.add(mesh(new THREE.BoxGeometry(1.25, 0.05, 0.4), mat(i % 2 ? '#8ecae6' : '#fff6e4'), x + 1.15, terrainHeight(x + 1.15, tz) + 0.03, tz));
  }
  colliders.push({ x, z, r: 0.15 });

  // Sao biển và vỏ sò
  const random = seeded(5);
  for (let i = 0; i < 26; i += 1) {
    const a = random() * TAU;
    const r = 18.5 + random() * 6.5;
    const px = Math.cos(a) * r;
    const pz = Math.sin(a) * r;
    const py = terrainHeight(px, pz) + 0.035;
    if (i % 3 === 0) {
      for (let k = 0; k < 5; k += 1) {
        const ka = (k / 5) * TAU;
        statics.add(beam(v(px, py + 0.02, pz), v(px + Math.cos(ka) * 0.27, py, pz + Math.sin(ka) * 0.27), 0.065, 0.015, mat('#ff8a5c'), 6));
      }
    } else {
      const shell = mesh(new THREE.SphereGeometry(0.11, 10, 6), mat(i % 2 ? '#fffaf0' : '#ffc9d2'), px, py, pz);
      shell.scale.set(1, 0.42, 0.8);
      statics.add(shell);
    }
  }
}

/** Vài đảo nhỏ ngoài khơi, mờ trong sương để tạo chiều sâu. */
function createIslets(statics) {
  for (const [x, z, s] of [[-105, -70, 15], [88, -112, 21], [128, 54, 10]]) {
    const land = mesh(new THREE.SphereGeometry(1, 24, 12), mat('#ead7b4'), x, -0.6, z);
    land.scale.set(s, s * 0.14, s * 0.8);
    const hill = mesh(new THREE.SphereGeometry(1, 20, 12), mat('#4cbb55'), x, 0, z);
    hill.scale.set(s * 0.62, s * 0.4, s * 0.52);
    statics.add(land, hill);
  }
}

export function createIsland(scene) {
  const group = new THREE.Group();
  const statics = new THREE.Group();
  const colliders = [];
  const random = seeded(12);

  group.add(createTerrain());
  createPier(statics);
  createLanterns(group, statics);
  const updateFire = createCampfire(group, statics, colliders);
  createBar(group, statics, colliders);
  createBoutique(group, colliders);
  createRocks(statics, colliders);
  group.add(createFlora(statics));
  createBeachProps(statics, colliders);
  createIslets(statics);

  const crowns = PALMS.map(({ x, z, height, lean }) => {
    const palm = createPalm(x, z, height, lean, random);
    statics.add(palm.trunk);
    group.add(palm.crown);
    colliders.push({ x, z, r: 0.38 });
    return { ...palm, shake: 0 };
  });

  group.add(mergeByMaterial(statics));
  group.add(
    signPost('CÂU CÁ', 2.8, 24.3, Math.PI, colliders),
    signPost('THU MUA', SHOP.x + 1.5, SHOP.z - 0.9, 1.25, colliders),
  );
  scene.add(group);

  let last = 0;
  return {
    colliders,
    shakePalm(index) { if (crowns[index]) crowns[index].shake = 1; },
    crownPosition: (index) => crowns[index].crown.position,
    update(time) {
      const dt = Math.min(0.1, Math.max(0, time - last));
      last = time;
      updateFire(time);
      for (const palm of crowns) {
        const { crown, phase } = palm;
        palm.shake = Math.max(0, palm.shake - dt * 0.9);
        const jolt = palm.shake * palm.shake * 0.2;
        crown.rotation.z = Math.sin(time * 1.1 + phase) * 0.035 + Math.sin(time * 27) * jolt;
        crown.rotation.x = Math.cos(time * 0.8 + phase) * 0.028 + Math.cos(time * 23) * jolt * 0.7;
      }
    },
  };
}
