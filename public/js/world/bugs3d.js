// Côn trùng đậu trên đảo: mỗi chỗ có một con theo loại server gửi, tự động đậy cánh, bay vòng hoặc nhảy.
import * as THREE from 'three';
import { BUG_SPOTS } from '../../../shared/bugs.js';
import { groundHeight } from '../../../shared/world.js';
import { glowTexture } from './helpers.js';

const G = {
  ball: new THREE.SphereGeometry(1, 12, 8),
  wing: new THREE.CircleGeometry(1, 14),
  leg: new THREE.CylinderGeometry(0.012, 0.012, 0.12, 4),
};
const cache = new Map();
const lam = (color, extra = {}) => {
  const k = color + JSON.stringify(extra);
  if (!cache.has(k)) cache.set(k, new THREE.MeshLambertMaterial({ color, ...extra }));
  return cache.get(k);
};
const wingMaterial = (color) => lam(color, { side: THREE.DoubleSide, transparent: true, opacity: 0.88 });

function blob(parent, material, x, y, z, sx, sy = sx, sz = sx) {
  const m = new THREE.Mesh(G.ball, material);
  m.position.set(x, y, z);
  m.scale.set(sx, sy, sz);
  parent.add(m);
  return m;
}

function wings(parent, color, size, y = 0.02) {
  const pair = [-1, 1].map((side) => {
    const hinge = new THREE.Group();
    hinge.position.set(side * 0.015, y, 0);
    const w = new THREE.Mesh(G.wing, wingMaterial(color));
    w.scale.set(size, size * 0.8, 1);
    w.position.x = side * size * 0.9;
    w.rotation.x = -Math.PI / 2;
    hinge.add(w);
    parent.add(hinge);
    return { hinge, side };
  });
  return (angle) => pair.forEach(({ hinge, side }) => { hinge.rotation.z = side * angle; });
}

// Mỗi hàm dựng trả về { root, tick(t, k) }; k = 0..1 là phần ngẫu nhiên riêng của từng chỗ
const BUILD = {
  ladybug() {
    const root = new THREE.Group();
    blob(root, lam('#e5372b'), 0, 0.05, 0, 0.09, 0.065, 0.1);
    blob(root, lam('#1d1520'), 0, 0.045, 0.085, 0.05, 0.04, 0.04);
    for (const [x, z] of [[-0.04, -0.02], [0.04, 0.02], [0.03, -0.05], [-0.03, 0.04]]) blob(root, lam('#1d1520'), x, 0.1, z, 0.016);
    return { root, tick: (t, k) => { root.rotation.y = Math.sin(t * 0.6 + k * 9) * 0.9; root.position.y = 0; } };
  },
  cricket() {
    const root = new THREE.Group();
    const body = new THREE.Group();
    root.add(body);
    blob(body, lam('#7bbf3b'), 0, 0.09, 0, 0.065, 0.07, 0.15);
    blob(body, lam('#5f9e2b'), 0, 0.12, 0.13, 0.055, 0.055, 0.06);
    for (const side of [-1, 1]) {
      blob(body, lam('#4e8a24'), side * 0.07, 0.08, -0.07, 0.025, 0.07, 0.025).rotation.z = side * 0.5;
      const ant = blob(body, lam('#2d4a16'), side * 0.03, 0.2, 0.2, 0.008, 0.008, 0.12);
      ant.rotation.x = -0.6;
    }
    return {
      root,
      tick(t, k) {
        const phase = (t * 0.5 + k * 7) % 3;
        const hop = phase < 0.25 ? Math.sin((phase / 0.25) * Math.PI) * 0.22 : 0;
        body.position.y = hop;
        body.rotation.x = phase < 0.25 ? -0.4 : 0;
        root.rotation.y = Math.floor((t * 0.5 + k * 7) / 3) * 1.7 + k * 6;
      },
    };
  },
  butterfly() {
    const root = new THREE.Group();
    const body = new THREE.Group();
    root.add(body);
    blob(body, lam('#3a2a1e'), 0, 0, 0, 0.018, 0.018, 0.1);
    const flap = wings(body, '#ffc83d', 0.13, 0.0);
    blob(body, lam('#ff8a3d', { side: THREE.DoubleSide }), 0, 0.001, 0, 0.035, 0.035, 0.035);
    return {
      root,
      tick(t, k) {
        const a = t * 0.7 + k * 12;
        root.position.set(Math.sin(a) * 0.55, 0.9 + Math.sin(a * 2.3) * 0.18, Math.sin(a * 2) * 0.4);
        root.rotation.y = Math.atan2(Math.cos(a) * 0.55, Math.cos(a * 2) * 0.8);
        flap(0.15 + (Math.sin(t * 17 + k * 5) * 0.5 + 0.5) * 0.95);
      },
    };
  },
  bee() {
    const root = new THREE.Group();
    const body = new THREE.Group();
    root.add(body);
    blob(body, lam('#ffcf2e'), 0, 0, 0, 0.055, 0.05, 0.075);
    for (const z of [-0.02, 0.025]) blob(body, lam('#1d1520'), 0, 0.001, z, 0.057, 0.052, 0.014);
    blob(body, lam('#1d1520'), 0, 0.005, 0.07, 0.035);
    const flap = wings(body, '#e6f6ff', 0.07, 0.04);
    return {
      root,
      tick(t, k) {
        const a = t * 1.6 + k * 8;
        root.position.set(Math.cos(a) * 0.3, 0.75 + Math.sin(a * 3.1) * 0.08, Math.sin(a) * 0.3);
        root.rotation.y = -a;
        flap(0.2 + (Math.sin(t * 60 + k) * 0.5 + 0.5) * 0.7);
      },
    };
  },
  beetle() {
    const root = new THREE.Group();
    blob(root, lam('#3b2f2a'), 0, 0.06, 0, 0.1, 0.075, 0.135);
    blob(root, lam('#5a463d'), 0, 0.1, -0.02, 0.07, 0.025, 0.1);
    blob(root, lam('#241b17'), 0, 0.07, 0.14, 0.06, 0.05, 0.05);
    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.14, 6), lam('#241b17'));
    horn.position.set(0, 0.1, 0.22);
    horn.rotation.x = 1.0;
    root.add(horn);
    return { root, tick: (t, k) => { root.rotation.z = Math.sin(t * 1.4 + k * 5) * 0.04; } };
  },
  firefly(glow) {
    const root = new THREE.Group();
    blob(root, lam('#2e2a20'), 0, 0, 0, 0.03, 0.025, 0.05);
    const lamp = blob(root, new THREE.MeshBasicMaterial({ color: '#d8ff6a' }), 0, -0.01, -0.06, 0.035);
    const halo = new THREE.Sprite(glow);
    halo.position.set(0, -0.01, -0.06);
    root.add(halo);
    return {
      root,
      tick(t, k) {
        const a = t * 0.8 + k * 10;
        root.position.set(Math.sin(a) * 0.35, 0.8 + Math.sin(a * 1.7) * 0.2, Math.cos(a * 1.3) * 0.35);
        const pulse = 0.5 + 0.5 * Math.sin(t * 3.2 + k * 6);
        halo.scale.setScalar(0.25 + pulse * 0.45);
        lamp.scale.setScalar(0.028 + pulse * 0.012);
      },
    };
  },
};

/** Trên thân dừa thì đậu cao và dịch sát vào gốc; còn lại đậu trên hoa/cỏ. */
const HEIGHT = { flower: 0.5, grass: 0.02, palm: 1.15 };
const SIZE = 2.7;

export function createBugField(scene) {
  const glow = new THREE.SpriteMaterial({ map: glowTexture('rgba(220,255,120,.95)', 'rgba(220,255,120,0)'), depthWrite: false, transparent: true, blending: THREE.AdditiveBlending });
  const sparkle = new THREE.SpriteMaterial({ map: glowTexture('rgba(255,255,255,.9)', 'rgba(255,255,255,0)'), depthWrite: false, transparent: true, opacity: 0.8 });
  const spots = BUG_SPOTS.map((spot, i) => {
    const root = new THREE.Group();
    root.position.set(spot.x, groundHeight(spot.x, spot.z), spot.z);
    root.visible = false;
    scene.add(root);
    const spark = new THREE.Sprite(sparkle);
    spark.position.y = 1.5;
    root.add(spark);
    return { root, spot, spark, type: null, model: null, readyAt: 0, k: ((i * 0.6180339) % 1) };
  });

  function show(entry, type) {
    if (entry.type === type) return;
    entry.model?.root.removeFromParent();
    entry.type = type;
    entry.model = BUILD[type]?.(glow) ?? null;
    if (!entry.model) return;
    entry.base = entry.spot.kind === 'palm' || type === 'ladybug' || type === 'cricket' || type === 'beetle' ? HEIGHT[entry.spot.kind] : 0;
    entry.holder?.removeFromParent();
    entry.holder = new THREE.Group();
    entry.holder.position.y = entry.base;
    entry.holder.scale.setScalar(SIZE); // Phóng to cho dễ thấy so với nhân vật chibi
    entry.holder.add(entry.model.root);
    entry.root.add(entry.holder);
  }

  return {
    /** @param {{type: string, ms: number}[]} bugs */
    set(bugs) {
      const now = performance.now();
      bugs.forEach(({ type, ms }, i) => {
        const entry = spots[i];
        if (!entry) return;
        entry.readyAt = now + ms;
        show(entry, type);
      });
    },
    ready: (i) => Boolean(spots[i]) && performance.now() >= spots[i].readyAt && spots[i].model !== null,
    typeAt: (i) => spots[i]?.type ?? null,
    position: (i, target) => target.set(spots[i].spot.x, groundHeight(spots[i].spot.x, spots[i].spot.z) + 0.5, spots[i].spot.z),
    update(time) {
      const now = performance.now();
      for (const entry of spots) {
        const visible = entry.model !== null && now >= entry.readyAt;
        entry.root.visible = visible;
        if (visible) {
          entry.model.tick(time, entry.k);
          const pulse = Math.max(0, Math.sin(time * 2.4 + entry.k * 9));
          entry.spark.scale.setScalar(0.14 + pulse * pulse * 0.5); // Chấm sáng nhấp nháy giúp nhận ra chỗ có côn trùng
        }
      }
    },
    clear() {
      for (const entry of spots) { entry.root.visible = false; entry.readyAt = Infinity; }
    },
  };
}
