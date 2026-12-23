// Đồ trang trí đặt trên đảo riêng: dựng bằng hình khối đơn giản cho hợp phong cách chibi.
// Mỗi món có gốc tọa độ ở mặt đất, quay quanh trục Y theo hướng server lưu.
import * as THREE from 'three';
import { groundHeight } from '../../../shared/world.js';
import { glowTexture } from './helpers.js';

const TAU = Math.PI * 2;
const G = {
  box: new THREE.BoxGeometry(1, 1, 1),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 18),
  cone: new THREE.ConeGeometry(1, 1, 18),
  cone8: new THREE.ConeGeometry(1, 1, 8),
  pyramid: new THREE.ConeGeometry(1, 1, 4),
  ball: new THREE.SphereGeometry(1, 14, 10),
  torus: new THREE.TorusGeometry(1, 0.12, 8, 28),
};
const cache = new Map();
const lam = (color, extra = {}) => {
  const k = color + JSON.stringify(extra);
  if (!cache.has(k)) cache.set(k, new THREE.MeshLambertMaterial({ color, ...extra }));
  return cache.get(k);
};
const glowMat = new THREE.SpriteMaterial({ map: glowTexture('rgba(255,236,160,.95)', 'rgba(255,200,90,0)'), depthWrite: false, transparent: true, blending: THREE.AdditiveBlending });
const C = {
  wood: '#b07a4c', dark: '#7a5233', white: '#f7efe0', stone: '#cfd8dc', leaf: '#43c66b', leafDark: '#2f9e55',
  coral: '#ff7f6e', sun: '#ffd166', sea: '#6fd3ea', red: '#e8504a', pink: '#ff8fab', terracotta: '#d2693f',
};

function part(parent, geometry, color, x, y, z, sx, sy = sx, sz = sx, extra) {
  const mesh = new THREE.Mesh(geometry, typeof color === 'string' ? lam(color, extra) : color);
  mesh.position.set(x, y, z);
  mesh.scale.set(sx, sy, sz);
  parent.add(mesh);
  return mesh;
}
const cyl = (p, color, x, y, z, r, h, extra) => part(p, G.cyl, color, x, y + h / 2, z, r, h, r, extra);
const box = (p, color, x, y, z, w, h, d) => part(p, G.box, color, x, y + h / 2, z, w, h, d);

function glow(parent, y, size, phase = 0) {
  const sprite = new THREE.Sprite(glowMat);
  sprite.position.y = y;
  sprite.scale.setScalar(size);
  sprite.userData.base = size;
  sprite.userData.phase = phase;
  parent.add(sprite);
  return sprite;
}

const BUILD = {
  flowerpot(g) {
    cyl(g, C.terracotta, 0, 0, 0, 0.2, 0.3);
    cyl(g, C.dark, 0, 0.3, 0, 0.19, 0.02);
    [[0, 0.1, C.pink], [0.1, -0.06, C.sun], [-0.1, -0.05, C.white], [0.04, 0.0, C.coral]].forEach(([x, z, color], i) => {
      cyl(g, C.leafDark, x, 0.3, z, 0.012, 0.2 + i * 0.04);
      part(g, G.ball, color, x, 0.54 + i * 0.04, z, 0.075);
    });
    part(g, G.ball, C.leaf, 0, 0.36, 0, 0.16, 0.08, 0.16);
  },
  fence(g) {
    [-0.46, 0.46].forEach((x) => box(g, C.white, x, 0, 0, 0.1, 0.62, 0.1));
    [0.18, 0.42].forEach((y) => box(g, C.white, 0, y, 0, 1.0, 0.08, 0.05));
  },
  rug(g) {
    cyl(g, C.coral, 0, 0.02, 0, 1.1, 0.03);
    cyl(g, '#fff1c9', 0, 0.05, 0, 0.82, 0.015);
    cyl(g, '#ffb703', 0, 0.065, 0, 0.5, 0.015);
    cyl(g, C.coral, 0, 0.08, 0, 0.2, 0.015);
  },
  bench(g) {
    box(g, C.wood, 0, 0.4, 0, 1.4, 0.08, 0.46);
    const back = box(g, C.wood, 0, 0.5, -0.23, 1.4, 0.42, 0.06);
    back.rotation.x = -0.12;
    [-0.6, 0.6].forEach((x) => [-0.17, 0.17].forEach((z) => box(g, C.dark, x, 0, z, 0.07, 0.4, 0.07)));
  },
  table(g) {
    cyl(g, C.wood, 0, 0.62, 0, 0.62, 0.06);
    cyl(g, C.dark, 0, 0, 0, 0.07, 0.62);
    cyl(g, C.dark, 0, 0, 0, 0.3, 0.05);
    [-0.82, 0.82].forEach((x) => { cyl(g, C.coral, x, 0.3, 0, 0.2, 0.08); cyl(g, C.dark, x, 0, 0, 0.05, 0.3); });
    cyl(g, C.white, 0.1, 0.68, 0.05, 0.1, 0.12); // Ly nước
    part(g, G.ball, C.sun, 0.1, 0.84, 0.05, 0.06);
  },
  lantern(g) {
    cyl(g, C.dark, 0, 0, 0, 0.045, 1.5);
    box(g, C.dark, 0.14, 1.46, 0, 0.3, 0.04, 0.04);
    const lamp = new THREE.Group();
    lamp.position.set(0.26, 1.28, 0);
    cyl(lamp, C.red, 0, 0.22, 0, 0.17, 0.04);
    part(lamp, G.ball, new THREE.MeshBasicMaterial({ color: '#ffd166' }), 0, 0.1, 0, 0.17, 0.2, 0.17);
    cyl(lamp, C.red, 0, -0.1, 0, 0.1, 0.04);
    g.add(lamp);
    g.userData.glows = [glow(g, 1.4, 1.1, 0)];
    g.userData.glows[0].position.x = 0.26;
  },
  umbrella(g) {
    cyl(g, C.white, 0, 0, 0, 0.04, 2.0);
    cyl(g, C.dark, 0, 0, 0, 0.25, 0.05);
    const canopy = part(g, G.cone8, C.coral, 0, 2.15, 0, 1.3, 0.5, 1.3);
    canopy.rotation.y = Math.PI / 8;
    const trim = part(g, G.torus, C.white, 0, 1.92, 0, 1.28, 1.28, 1.28);
    trim.rotation.x = Math.PI / 2;
    trim.scale.z = 0.5;
    part(g, G.ball, C.sun, 0, 2.43, 0, 0.07);
  },
  tiki(g) {
    cyl(g, C.dark, 0, 0, 0, 0.06, 1.45);
    part(g, G.cone, C.wood, 0, 1.55, 0, 0.17, 0.2, 0.17).rotation.x = Math.PI;
    const flame = part(g, G.cone, '#ff9f1c', 0, 1.78, 0, 0.12, 0.34, 0.12, { emissive: '#ff7b00', emissiveIntensity: 0.6 });
    const core = part(g, G.cone, '#ffe066', 0, 1.74, 0, 0.07, 0.2, 0.07, { emissive: '#ffd23f', emissiveIntensity: 0.8 });
    g.userData.flames = [flame, core];
    g.userData.glows = [glow(g, 1.8, 1.3, 1)];
  },
  palm(g) {
    const trunk = new THREE.Group();
    g.add(trunk);
    [[0, 0.5, 0.11], [0.05, 1.05, 0.095], [0.13, 1.6, 0.08]].forEach(([x, y, r], i) => {
      const seg = cyl(trunk, i % 2 ? C.wood : C.dark, x, y - 0.5, 0, r, 0.62);
      seg.rotation.z = -0.08 * (i + 1);
    });
    const crown = new THREE.Group();
    crown.position.set(0.2, 2.1, 0);
    g.add(crown);
    for (let i = 0; i < 7; i += 1) {
      const a = (i / 7) * TAU;
      const leaf = part(crown, G.ball, i % 2 ? C.leaf : C.leafDark, Math.cos(a) * 0.5, -0.04, Math.sin(a) * 0.5, 0.62, 0.05, 0.16);
      leaf.rotation.y = -a;
      leaf.rotation.z = -0.35;
    }
    part(crown, G.ball, C.dark, 0.1, -0.12, 0.1, 0.09);
    part(crown, G.ball, C.dark, -0.1, -0.14, 0.05, 0.09);
    g.userData.sway = crown;
  },
  hammock(g) {
    [-1.15, 1.15].forEach((x) => { const post = cyl(g, C.dark, x, 0, 0, 0.07, 1.3); post.rotation.z = -x * 0.05; });
    // Vải võng: nửa ống nằm ngang, mặt lõm hướng lên
    const cloth = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 2.1, 16, 1, true, Math.PI / 2, Math.PI), lam(C.pink, { side: THREE.DoubleSide }));
    cloth.rotation.z = Math.PI / 2;
    cloth.position.set(0, 1.02, 0);
    cloth.scale.set(0.8, 1, 1);
    g.add(cloth);
    [-1.1, 1.1].forEach((x) => box(g, C.white, x * 0.97, 1.0, 0, 0.04, 0.3, 0.04));
    part(g, G.ball, C.white, -0.6, 0.62, 0, 0.2, 0.1, 0.3);
  },
  tent(g) {
    const body = part(g, G.pyramid, C.coral, 0, 0.85, 0, 1.45, 1.7, 1.45);
    body.rotation.y = Math.PI / 4;
    const door = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.95), lam('#5a3d2b', { side: THREE.DoubleSide }));
    door.position.set(0, 0.48, 1.0);
    door.scale.set(1, 1, 1);
    g.add(door);
    cyl(g, C.dark, 0, 1.6, 0, 0.025, 0.5);
    box(g, C.sun, 0.16, 1.95, 0, 0.3, 0.17, 0.02);
  },
  lighthouse(g) {
    cyl(g, C.stone, 0, 0, 0, 1.0, 0.18);
    [[0.82, 0.78, C.white], [0.7, 0.78, C.red], [0.58, 0.78, C.white]].forEach(([r, h, color], i) => {
      const seg = part(g, new THREE.CylinderGeometry(r - 0.08, r, 1, 18), color, 0, 0.18 + h * i + h / 2, 0, 1, h, 1);
      seg.castShadow = false;
    });
    const top = 0.18 + 0.78 * 3;
    cyl(g, C.dark, 0, top, 0, 0.62, 0.08);
    const lamp = part(g, G.cyl, new THREE.MeshBasicMaterial({ color: '#ffe58a' }), 0, top + 0.3, 0, 0.3, 0.44, 0.3);
    part(g, G.cone, C.red, 0, top + 0.78, 0, 0.42, 0.34, 0.42);
    g.userData.glows = [glow(g, top + 0.3, 2.2, 2)];
    g.userData.lamp = lamp;
  },
  fountain(g) {
    cyl(g, C.stone, 0, 0, 0, 1.45, 0.34);
    cyl(g, '#8fe3f5', 0, 0.3, 0, 1.28, 0.06, { transparent: true, opacity: 0.82 });
    cyl(g, C.stone, 0, 0.3, 0, 0.16, 0.8);
    cyl(g, C.stone, 0, 1.0, 0, 0.5, 0.12);
    cyl(g, '#8fe3f5', 0, 1.1, 0, 0.42, 0.04, { transparent: true, opacity: 0.85 });
    part(g, G.ball, C.stone, 0, 1.28, 0, 0.14);
    const drops = [];
    for (let i = 0; i < 10; i += 1) drops.push(part(g, G.ball, '#bff0fb', 0, 1.3, 0, 0.045, 0.06, 0.045));
    g.userData.drops = drops;
  },
};

function animate(group, time, index) {
  const d = group.userData;
  if (d.flames) {
    const f = 1 + Math.sin(time * 11 + index) * 0.12 + Math.sin(time * 17 + index * 2) * 0.08;
    d.flames[0].scale.y = 0.34 * f;
    d.flames[1].scale.y = 0.2 * (2 - f);
  }
  if (d.glows) for (const s of d.glows) s.scale.setScalar(s.userData.base * (0.88 + 0.14 * Math.sin(time * 3 + s.userData.phase + index)));
  if (d.sway) d.sway.rotation.z = Math.sin(time * 1.3 + index) * 0.04;
  if (d.drops) {
    d.drops.forEach((m, i) => {
      const t = ((time * 0.9 + i / d.drops.length) % 1);
      const a = (i / d.drops.length) * TAU + index;
      const r = Math.sin(t * Math.PI) * 0.62;
      m.position.set(Math.cos(a) * r, 1.3 + Math.sin(t * Math.PI) * 0.55 - t * 0.5 + 0.2, Math.sin(a) * r);
    });
  }
  if (d.lamp) d.lamp.rotation.y = time * 1.2;
}

/** Bộ đồ trang trí của một đảo. set() thay toàn bộ danh sách; highlight() đánh dấu món chủ nhà đang đứng gần. */
export function createFurnitureField(scene) {
  const root = new THREE.Group();
  scene.add(root);
  let groups = [];
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.06, 6, 36), new THREE.MeshBasicMaterial({ color: '#ffd23f', transparent: true, opacity: 0.9, depthTest: false }));
  ring.rotation.x = Math.PI / 2;
  ring.renderOrder = 5;
  ring.visible = false;
  root.add(ring);

  function dispose() {
    for (const g of groups) g.removeFromParent();
    groups = [];
  }

  return {
    set(items) {
      dispose();
      groups = (items ?? []).map((item) => {
        const g = new THREE.Group();
        (BUILD[item.id] ?? BUILD.flowerpot)(g);
        g.position.set(item.x, groundHeight(item.x, item.z), item.z);
        g.rotation.y = item.ry ?? 0;
        root.add(g);
        return g;
      });
      ring.visible = false;
    },
    highlight(index, radius = 0.8) {
      const g = groups[index];
      ring.visible = Boolean(g);
      if (g) { ring.position.set(g.position.x, g.position.y + 0.06, g.position.z); ring.scale.setScalar(radius); }
    },
    update(time) {
      groups.forEach((g, i) => animate(g, time, i));
      if (ring.visible) ring.material.opacity = 0.65 + 0.3 * Math.sin(time * 6);
    },
    clear() { dispose(); ring.visible = false; },
  };
}
