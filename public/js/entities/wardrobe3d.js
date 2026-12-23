// Mô hình 3D của tóc, mũ, áo và phụ kiện, dựng bằng hình khối đơn giản cho đồng bộ với nhân vật chibi.
// Mỗi hàm dựng nhận nhân vật (c) và trả về các vật thể đã gắn vào để gỡ ra khi đổi đồ.
// Hình học và vật liệu cố định dùng chung; chỉ vật liệu tóc/áo thuộc từng nhân vật (c.materials).
import * as THREE from 'three';
import { DEFAULT_OUTFIT } from '../../../shared/cosmetics.js';

const TAU = Math.PI * 2;
const G = {
  puff: new THREE.SphereGeometry(1, 14, 10),
  dome: new THREE.SphereGeometry(0.462, 28, 14, 0, TAU, 0, Math.PI * 0.5),
  cone: new THREE.ConeGeometry(1, 1, 24),
  spike: new THREE.ConeGeometry(0.13, 0.46, 8),
  ring: new THREE.TorusGeometry(1, 0.1, 8, 28),
  disc: new THREE.CylinderGeometry(1, 1, 1, 30),
  tube: new THREE.CylinderGeometry(1, 1, 1, 12),
  scarf: new THREE.TorusGeometry(0.205, 0.075, 10, 26),
  crownBand: new THREE.CylinderGeometry(0.36, 0.4, 0.17, 18, 1, true),
  crownTip: new THREE.ConeGeometry(0.065, 0.17, 6),
};
G.star = (() => {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i += 1) {
    const a = (i / 10) * TAU + Math.PI / 2;
    const r = i % 2 ? 0.045 : 0.1;
    if (i) shape.lineTo(Math.cos(a) * r, Math.sin(a) * r); else shape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: 0.02, bevelEnabled: false });
  geometry.translate(0, 0, -0.01);
  return geometry;
})();

const cache = new Map();
const M = (color, emissive) => {
  const k = `${color}|${emissive ?? ''}`;
  if (!cache.has(k)) cache.set(k, new THREE.MeshLambertMaterial({ color, ...(emissive ? { emissive } : {}) }));
  return cache.get(k);
};
const flat = (color) => {
  const k = `flat|${color}`;
  if (!cache.has(k)) cache.set(k, new THREE.MeshBasicMaterial({ color }));
  return cache.get(k);
};

function build(c, fn) {
  const made = [];
  const piece = (parent, geometry, material, x = 0, y = 0, z = 0, sx = 1, sy = sx, sz = sx) => {
    const m = new THREE.Mesh(geometry, material);
    m.position.set(x, y, z);
    m.scale.set(sx, sy, sz);
    m.castShadow = true;
    parent.add(m);
    made.push(m);
    return m;
  };
  const group = (parent, x, y, z) => {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    parent.add(g);
    made.push(g);
    return g;
  };
  fn({ piece, group, hair: c.materials.hair, shirt: c.materials.shirt, skull: c.skull, body: c.body });
  return made;
}

/** Cho phần treo (đuôi tóc, khăn) đung đưa theo bước đi. */
const sway = (g, amount = 1) => { g.userData.sway = amount; return g; };

// ---------- Kiểu tóc (thêm vào tóc gốc; "short" giữ nguyên chỏm tóc có sợi ahoge) ----------
const STYLE = {
  short: () => [],
  bun: (c) => build(c, ({ piece, hair, skull }) => {
    piece(skull, G.puff, hair, 0, 0.55, -0.08, 0.2, 0.18, 0.2);
    piece(skull, G.puff, M('#ff7aa2'), 0, 0.46, -0.07, 0.19, 0.035, 0.19);
  }),
  twin: (c) => build(c, ({ piece, group, hair, skull }) => {
    for (const side of [-1, 1]) {
      const tail = sway(group(skull, side * 0.4, -0.02, -0.1), 1);
      piece(tail, G.puff, M('#ff7aa2'), 0, 0.02, 0, 0.07);
      piece(tail, G.puff, hair, side * 0.03, -0.12, 0, 0.12, 0.14, 0.12);
      piece(tail, G.puff, hair, side * 0.05, -0.3, 0.01, 0.1, 0.17, 0.1);
      piece(tail, G.puff, hair, side * 0.06, -0.44, 0.01, 0.06, 0.1, 0.06);
    }
  }),
  long: (c) => build(c, ({ piece, group, hair, skull }) => {
    const mane = sway(group(skull, 0, -0.05, -0.2), 0.5);
    piece(mane, G.puff, hair, 0, -0.18, -0.06, 0.4, 0.34, 0.2);
    piece(mane, G.puff, hair, 0, -0.45, -0.07, 0.34, 0.3, 0.15);
    piece(mane, G.puff, hair, 0, -0.64, -0.07, 0.25, 0.2, 0.11);
    for (const side of [-1, 1]) {
      piece(skull, G.puff, hair, side * 0.37, -0.2, 0.02, 0.1, 0.3, 0.16);
      piece(skull, G.puff, hair, side * 0.34, -0.43, 0.0, 0.085, 0.17, 0.12);
    }
  }),
  spiky: (c) => build(c, ({ piece, hair, skull }) => {
    const spikes = [[0, 0.5, 0.02, 0, 0], [-0.2, 0.44, 0.04, 0.5, 0.15], [0.2, 0.44, 0.04, -0.5, 0.15], [-0.34, 0.3, 0.02, 1, 0.1], [0.34, 0.3, 0.02, -1, 0.1], [0, 0.42, -0.2, 0.15, -0.6], [-0.2, 0.38, -0.2, 0.6, -0.5], [0.2, 0.38, -0.2, -0.6, -0.5], [0, 0.4, 0.26, 0, 0.75]];
    for (const [x, y, z, rz, rx] of spikes) {
      const s = piece(skull, G.spike, hair, x, y, z);
      s.rotation.set(rx, 0, rz);
    }
  }),
  pony: (c) => build(c, ({ piece, group, hair, skull }) => {
    piece(skull, G.puff, M('#ffd23f'), 0, 0.2, -0.43, 0.075);
    const tail = sway(group(skull, 0, 0.2, -0.45), 1.3);
    piece(tail, G.puff, hair, 0, -0.1, -0.06, 0.13, 0.17, 0.12);
    piece(tail, G.puff, hair, 0, -0.3, -0.08, 0.11, 0.2, 0.1);
    piece(tail, G.puff, hair, 0, -0.5, -0.09, 0.07, 0.13, 0.07);
  }),
};

// ---------- Mũ (đặt trên đỉnh đầu; tóc gốc vẫn nằm bên dưới) ----------
const dome = (piece, skull, material, scale = 1.1, y = 0.07, tilt = -0.18) => {
  const d = piece(skull, G.dome, material, 0, y, -0.01, scale, scale * 0.95, scale);
  d.rotation.x = tilt;
  return d;
};
const HAT = {
  none: () => [],
  cap: (c) => build(c, ({ piece, skull }) => {
    const red = M('#e5484d');
    dome(piece, skull, red, 1.1, 0.075);
    const brim = piece(skull, G.puff, M('#c93a3f'), 0, 0.2, 0.46, 0.29, 0.028, 0.3);
    brim.rotation.x = 0.1;
    piece(skull, G.puff, M('#ffffff'), 0, 0.37, 0.26, 0.07, 0.05, 0.02).rotation.x = -0.35;
  }),
  straw: (c) => build(c, ({ piece, skull }) => {
    dome(piece, skull, M('#efc86a'), 1.04, 0.18, 0);
    piece(skull, G.disc, M('#e2b657'), 0, 0.2, 0, 0.83, 0.03, 0.83);
    piece(skull, G.disc, M('#e5484d'), 0, 0.26, 0, 0.5, 0.06, 0.5);
  }),
  conical: (c) => build(c, ({ piece, skull }) => {
    piece(skull, G.cone, M('#ecd9a0'), 0, 0.5, 0.0, 0.76, 0.5, 0.76);
    piece(skull, G.ring, M('#d8c386'), 0, 0.26, 0, 0.74, 0.74, 0.25).rotation.x = Math.PI / 2;
    for (const side of [-1, 1]) piece(skull, G.puff, M('#ff7aa2'), side * 0.4, 0.2, 0.2, 0.03, 0.12, 0.03);
  }),
  beanie: (c) => build(c, ({ piece, skull }) => {
    dome(piece, skull, M('#4cc9f0'), 1.1, 0.07, -0.1);
    const cuff = piece(skull, G.ring, M('#2a9cc4'), 0, 0.22, -0.02, 0.48, 0.48, 0.55);
    cuff.rotation.x = Math.PI / 2 - 0.1;
    piece(skull, G.puff, M('#ffffff'), 0, 0.58, -0.04, 0.11);
  }),
  flower: (c) => build(c, ({ piece, group, skull }) => {
    const ring = group(skull, 0, 0.2, -0.03);
    ring.rotation.x = -0.2;
    piece(ring, G.ring, M('#3aa856'), 0, 0, 0, 0.46, 0.46, 0.46).rotation.x = Math.PI / 2;
    const colors = ['#ff5d8f', '#ffd23f', '#ffffff', '#ff8552'];
    for (let i = 0; i < 9; i += 1) {
      const a = (i / 9) * TAU;
      const f = group(ring, Math.cos(a) * 0.47, 0.01, Math.sin(a) * 0.47);
      for (let k = 0; k < 5; k += 1) {
        const pa = (k / 5) * TAU;
        piece(f, G.puff, M(colors[i % colors.length]), Math.cos(pa) * 0.04, 0, Math.sin(pa) * 0.04, 0.04);
      }
      piece(f, G.puff, M('#fff0a6'), 0, 0.012, 0, 0.026);
    }
  }),
  chef: (c) => build(c, ({ piece, skull }) => {
    const white = M('#ffffff');
    piece(skull, G.tube, white, 0, 0.43, 0, 0.4, 0.2, 0.4);
    piece(skull, G.puff, white, 0, 0.66, 0, 0.36, 0.2, 0.36);
    for (const [x, z] of [[-0.2, 0.05], [0.2, 0.05], [0, -0.2], [0, 0.22]]) piece(skull, G.puff, white, x, 0.62, z, 0.2, 0.17, 0.2);
  }),
  crown: (c) => build(c, ({ piece, skull }) => {
    const gold = M('#ffc93c', '#7a5600');
    piece(skull, G.crownBand, gold, 0, 0.44, 0, 1, 1, 1);
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * TAU;
      piece(skull, G.crownTip, gold, Math.cos(a) * 0.38, 0.59, Math.sin(a) * 0.38);
      piece(skull, G.puff, M(['#ff5d8f', '#5ad1ff', '#7be495'][i % 3]), Math.cos(a) * 0.395, 0.46, Math.sin(a) * 0.395, 0.032);
    }
  }),
};

// ---------- Áo (phần thêm lên thân; màu áo vẫn lấy theo bảng màu) ----------
// Vòng quanh thân: cạnh dài nằm ngang, z của hình học thành chiều cao sau khi xoay
const ringAt = (piece, body, color, y, r) => {
  const t = piece(body, G.ring, M(color), 0, y, 0, r, r * 0.88, 0.32);
  t.rotation.x = Math.PI / 2;
  return t;
};
const TOP = {
  tee: () => [],
  hawaii: (c) => build(c, ({ piece, body }) => {
    const colors = ['#ffffff', '#ffd23f', '#ff5d8f', '#ffffff'];
    let n = 0;
    for (let row = 0; row < 3; row += 1) {
      const y = 0.2 + row * 0.12;
      const count = 8 - (row === 2 ? 1 : 0);
      for (let i = 0; i < count; i += 1) {
        const a = ((i + (row % 2) * 0.5) / count) * TAU;
        const r = row === 2 ? 0.215 : 0.236;
        const f = piece(body, G.puff, M(colors[n % colors.length]), Math.sin(a) * r, y, Math.cos(a) * r * 0.88, 0.036, 0.036, 0.012);
        f.lookAt(Math.sin(a) * 2, y, Math.cos(a) * 2);
        n += 1;
      }
    }
    piece(body, G.puff, M('#ffffff'), -0.07, 0.56, 0.12, 0.07, 0.035, 0.05).rotation.z = 0.6;
    piece(body, G.puff, M('#ffffff'), 0.07, 0.56, 0.12, 0.07, 0.035, 0.05).rotation.z = -0.6;
  }),
  stripe: (c) => build(c, ({ piece, body }) => {
    for (const [y, r] of [[0.16, 0.232], [0.26, 0.238], [0.36, 0.238], [0.46, 0.222]]) ringAt(piece, body, '#2a4d8f', y, r);
    for (const side of [-1, 1]) {
      const arm = c.arms[side < 0 ? 0 : 1];
      for (const y of [-0.06, -0.17]) {
        piece(arm, G.ring, M('#2a4d8f'), side * 0.012, y, 0, 0.088, 0.088, 0.32).rotation.x = Math.PI / 2;
      }
    }
  }),
  hoodie: (c) => build(c, ({ piece, shirt, body }) => {
    piece(body, G.puff, shirt, 0, 0.57, -0.16, 0.25, 0.14, 0.12);
    piece(body, G.puff, shirt, 0, 0.14, 0.2, 0.15, 0.07, 0.035);
    for (const side of [-1, 1]) {
      piece(body, G.tube, M('#ffffff'), side * 0.045, 0.49, 0.2, 0.012, 0.1, 0.012);
      piece(body, G.puff, M('#ffffff'), side * 0.045, 0.4, 0.205, 0.018);
    }
    piece(body, G.puff, shirt, 0, 0.58, 0.02, 0.24, 0.05, 0.2);
  }),
  overall: (c) => build(c, ({ piece, body }) => {
    const denim = M('#3f6fb5');
    piece(body, G.puff, denim, 0, 0.27, 0.185, 0.17, 0.21, 0.05);
    for (const side of [-1, 1]) {
      piece(body, G.puff, denim, side * 0.1, 0.41, 0.17, 0.028, 0.15, 0.03);
      piece(body, G.puff, denim, side * 0.1, 0.52, 0.02, 0.028, 0.03, 0.2);
      piece(body, G.puff, denim, side * 0.1, 0.38, -0.17, 0.028, 0.2, 0.03);
      piece(body, G.puff, M('#ffd23f'), side * 0.1, 0.32, 0.2, 0.022);
    }
    piece(body, G.ring, denim, 0, 0.1, 0, 0.215, 0.19, 0.25).rotation.x = Math.PI / 2;
  }),
  star: (c) => build(c, ({ piece, body }) => {
    const s = piece(body, G.star, M('#ffd23f', '#8a6200'), 0, 0.33, 0.205, 1.9, 1.9, 1.9);
    s.rotation.x = -0.12;
    for (const side of [-1, 1]) {
      const a = piece(c.arms[side < 0 ? 0 : 1], G.star, M('#ffd23f', '#8a6200'), side * 0.1, -0.12, 0.0, 0.9, 0.9, 0.9);
      a.rotation.y = side * 1.5;
    }
  }),
};

// ---------- Phụ kiện ----------
const lens = (piece, skull, material, big) => {
  for (const side of [-1, 1]) {
    if (big) piece(skull, G.puff, material, side * 0.15, -0.02, 0.425, 0.105, 0.08, 0.025);
    else piece(skull, G.ring, material, side * 0.15, -0.02, 0.428, 0.085, 0.085, 0.085);
  }
  piece(skull, G.puff, material, 0, 0.0, 0.43, 0.04, 0.012, 0.012);
  for (const side of [-1, 1]) piece(skull, G.puff, material, side * 0.315, 0.0, 0.235, 0.011, 0.011, 0.22).rotation.y = -side * 0.52;
};
const ACC = {
  none: () => [],
  glasses: (c) => build(c, ({ piece, skull }) => lens(piece, skull, M('#5a3b2e'), false)),
  shades: (c) => build(c, ({ piece, skull }) => {
    lens(piece, skull, M('#1a1a22'), true);
    for (const side of [-1, 1]) piece(skull, G.puff, flat('#ffffff'), side * 0.18, 0.02, 0.45, 0.022, 0.012, 0.005);
  }),
  scarf: (c) => build(c, ({ piece, body }) => {
    const red = M('#e5484d');
    piece(body, G.scarf, red, 0, 0.55, 0, 1, 0.9, 1).rotation.x = Math.PI / 2;
    piece(body, G.puff, red, 0.11, 0.38, 0.2, 0.062, 0.19, 0.035).rotation.z = 0.12;
    piece(body, G.puff, M('#ffffff'), 0.115, 0.27, 0.205, 0.055, 0.012, 0.03).rotation.z = 0.12;
    piece(body, G.puff, red, -0.12, 0.5, 0.17, 0.07, 0.07, 0.07);
  }),
  pack: (c) => build(c, ({ piece, body }) => {
    const orange = M('#ff9f1c');
    piece(body, G.puff, orange, 0, 0.3, -0.27, 0.2, 0.25, 0.115);
    piece(body, G.puff, M('#e68500'), 0, 0.4, -0.31, 0.17, 0.09, 0.09);
    piece(body, G.puff, M('#e68500'), 0, 0.2, -0.33, 0.12, 0.08, 0.04);
    for (const side of [-1, 1]) {
      piece(body, G.puff, M('#e68500'), side * 0.13, 0.4, 0.17, 0.028, 0.17, 0.022);
      piece(body, G.puff, M('#e68500'), side * 0.13, 0.55, 0.0, 0.028, 0.03, 0.2);
    }
  }),
  wings: (c) => build(c, ({ piece, group, body }) => {
    const white = M('#ffffff', '#8a90b0');
    for (const side of [-1, 1]) {
      const wing = group(body, side * 0.1, 0.42, -0.22);
      wing.userData.flap = side;
      wing.rotation.y = side * 0.3;
      for (let i = 0; i < 5; i += 1) {
        const f = piece(wing, G.puff, i % 2 ? white : M('#f0f4ff', '#8a90b0'), side * (0.1 + i * 0.075), 0.04 + i * 0.06, -0.02 - i * 0.012, 0.085, 0.27 - i * 0.03, 0.04);
        f.rotation.z = side * -0.45 - i * 0.12 * side;
      }
    }
  }),
};

const TABLE = { style: STYLE, hat: HAT, top: TOP, acc: ACC };

// Chiều cao thêm vào phía trên đầu (để tên hiện cao hơn mũ)
export const HAT_LIFT = Object.freeze({ chef: 0.28, conical: 0.14, crown: 0.14, beanie: 0.1, straw: 0.06, flower: 0.05, cap: 0.04 });

/** Dựng món đồ `id` ở ô `slot`; id lạ thì coi như không mặc gì. */
export function dress(c, slot, id) {
  const make = TABLE[slot]?.[id] ?? TABLE[slot]?.[DEFAULT_OUTFIT[slot]];
  return make ? make(c) : [];
}
