// Thú cưng dựng bằng hình khối cơ bản, đi theo chủ. Mỗi máy tự mô phỏng việc đi theo (không gửi vị trí qua mạng).
import * as THREE from 'three';
import { groundHeight } from '../../../shared/world.js';

const lambert = (color) => new THREE.MeshLambertMaterial({ color });
const SPHERE = new THREE.SphereGeometry(1, 16, 12);
const CONE = new THREE.ConeGeometry(1, 1, 10);
const SHADOW_GEO = new THREE.CircleGeometry(0.26, 18);
const SHADOW = new THREE.MeshBasicMaterial({ color: '#1d4354', transparent: true, opacity: 0.16, depthWrite: false });
const BLACK = new THREE.MeshBasicMaterial({ color: '#1d1520' });
const WHITE = new THREE.MeshBasicMaterial({ color: '#ffffff' });

function blob(parent, material, x, y, z, sx, sy = sx, sz = sx, geometry = SPHERE) {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z);
  m.scale.set(sx, sy, sz);
  m.castShadow = true;
  parent.add(m);
  return m;
}
const eyes = (parent, y, z, spread, size) => { for (const s of [-1, 1]) { blob(parent, BLACK, s * spread, y, z, size); blob(parent, WHITE, s * spread + s * 0.004, y + size * 0.35, z + size * 0.5, size * 0.3); } };

/** Dựng thân thú; trả về các bộ phận cần cử động. +z là phía trước. */
const BUILDERS = {
  duck(body) {
    const yellow = lambert('#ffd84d');
    const orange = lambert('#ff9a3d');
    blob(body, yellow, 0, 0.2, 0, 0.19, 0.17, 0.22);
    const head = blob(body, yellow, 0, 0.4, 0.13, 0.12);
    blob(body, orange, 0, 0.37, 0.27, 0.07, 0.03, 0.08);
    eyes(head, 0.02, 0.1, 0.05, 0.02);
    const tail = blob(body, yellow, 0, 0.26, -0.22, 0.06, 0.05, 0.08);
    for (const s of [-1, 1]) blob(body, orange, s * 0.07, 0.03, 0.03, 0.05, 0.02, 0.07);
    return { head, tail, wing: null };
  },
  crab(body) {
    const red = lambert('#e8523f');
    blob(body, red, 0, 0.14, 0, 0.2, 0.11, 0.15);
    for (const s of [-1, 1]) {
      blob(body, red, s * 0.24, 0.2, 0.1, 0.07);
      blob(body, red, s * 0.12, 0.27, 0.07, 0.035, 0.07, 0.035);
      blob(body, BLACK, s * 0.12, 0.33, 0.08, 0.022);
      for (let i = 0; i < 3; i += 1) blob(body, red, s * 0.2, 0.05, -0.05 + i * 0.07, 0.04, 0.025, 0.025);
    }
    return { head: null, tail: null, wing: null };
  },
  cat(body) {
    const fur = lambert('#f0a24a');
    const light = lambert('#fff1dc');
    blob(body, fur, 0, 0.2, -0.02, 0.15, 0.14, 0.24);
    const head = blob(body, fur, 0, 0.36, 0.2, 0.14);
    for (const s of [-1, 1]) { blob(head, fur, s * 0.09, 0.12, 0, 0.055, 0.085, 0.04, CONE); }
    blob(head, light, 0, -0.04, 0.12, 0.07, 0.05, 0.05);
    blob(head, lambert('#ff8aa0'), 0, 0.0, 0.14, 0.02);
    eyes(head, 0.03, 0.12, 0.06, 0.022);
    const tail = blob(body, fur, 0, 0.3, -0.3, 0.04, 0.04, 0.16);
    for (const s of [-1, 1]) for (const z of [0.12, -0.14]) blob(body, light, s * 0.08, 0.04, z, 0.045, 0.05, 0.05);
    return { head, tail, wing: null };
  },
  dog(body) {
    const fur = lambert('#c98b55');
    const dark = lambert('#7a4b2a');
    blob(body, fur, 0, 0.21, -0.02, 0.15, 0.15, 0.25);
    const head = blob(body, fur, 0, 0.37, 0.2, 0.15);
    blob(head, lambert('#f3d6b0'), 0, -0.04, 0.13, 0.08, 0.06, 0.07);
    blob(head, BLACK, 0, -0.01, 0.2, 0.025);
    for (const s of [-1, 1]) blob(head, dark, s * 0.13, 0.0, -0.02, 0.05, 0.1, 0.07);
    eyes(head, 0.05, 0.12, 0.06, 0.022);
    const tail = blob(body, dark, 0, 0.3, -0.3, 0.04, 0.04, 0.13);
    for (const s of [-1, 1]) for (const z of [0.13, -0.15]) blob(body, fur, s * 0.08, 0.05, z, 0.05, 0.06, 0.05);
    return { head, tail, wing: null };
  },
  turtle(body) {
    const green = lambert('#5fb36a');
    const shell = lambert('#8a6a3a');
    const dome = blob(body, shell, 0, 0.15, 0, 0.22, 0.13, 0.26);
    blob(body, lambert('#6e5430'), 0, 0.2, 0, 0.12, 0.07, 0.15);
    const head = blob(body, green, 0, 0.17, 0.3, 0.08, 0.08, 0.1);
    eyes(head, 0.02, 0.08, 0.04, 0.016);
    for (const s of [-1, 1]) for (const z of [0.14, -0.14]) blob(body, green, s * 0.17, 0.05, z, 0.06, 0.045, 0.07);
    blob(body, green, 0, 0.1, -0.3, 0.04, 0.03, 0.06);
    return { head, tail: null, wing: dome };
  },
};

const SPEED = { duck: 3.2, crab: 3.4, cat: 4.6, dog: 5.2, turtle: 2.1 };

export class Pet {
  constructor(type) {
    this.type = type;
    this.group = new THREE.Group();
    this.body = new THREE.Group();
    this.group.add(this.body);
    this.group.scale.setScalar(1.5);
    this.parts = BUILDERS[type](this.body);
    const shadow = new THREE.Mesh(SHADOW_GEO, SHADOW);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.02;
    this.group.add(shadow);
    this.phase = Math.random() * 6;
    this.heading = 0;
    this.moving = false;
    this.placed = false;
    this.hop = 0;
  }

  /**
   * @param {{x:number,y:number,z:number}} owner vị trí chủ
   * @param {{ry:number, walking:boolean, sitting:boolean, excited:boolean}} state
   */
  update(dt, owner, { ry, walking, sitting, excited }) {
    const g = this.group.position;
    const behind = { x: owner.x - Math.sin(ry) * 1.25 + Math.cos(ry) * 0.5, z: owner.z - Math.cos(ry) * 1.25 - Math.sin(ry) * 0.5 };
    if (!this.placed || Math.hypot(g.x - owner.x, g.z - owner.z) > 14) {
      g.set(behind.x, owner.y, behind.z);
      this.placed = true;
    }
    const dx = behind.x - g.x;
    const dz = behind.z - g.z;
    const dist = Math.hypot(dx, dz);
    const near = Math.hypot(owner.x - g.x, owner.z - g.z);
    // Chỉ chạy theo khi đã bị bỏ xa; lại gần thì dừng và nghịch ngợm
    this.moving = dist > 0.35 && (near > 1.9 || (this.moving && dist > 0.35));
    if (this.moving) {
      const speed = Math.min(SPEED[this.type] * (near > 5 ? 1.7 : 1), dist / Math.max(dt, 0.001));
      const step = Math.min(dist, speed * dt);
      g.x += (dx / dist) * step;
      g.z += (dz / dist) * step;
      const want = Math.atan2(dx, dz);
      let diff = want - this.heading;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      this.heading += diff * Math.min(1, dt * 10);
    } else {
      // Quay mặt về phía chủ
      const want = Math.atan2(owner.x - g.x, owner.z - g.z);
      let diff = want - this.heading;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      this.heading += diff * Math.min(1, dt * 4);
    }
    // Giữ cùng độ cao tương đối với chủ (nhà riêng, cầu tàu có thể lệch nền)
    g.y = owner.y + (groundHeight(g.x, g.z) - groundHeight(owner.x, owner.z));
    this.group.rotation.y = this.heading;

    this.phase += dt * (this.moving ? 11 : excited ? 9 : 2.2);
    const bounce = this.moving ? Math.abs(Math.sin(this.phase)) * 0.07 : excited ? Math.abs(Math.sin(this.phase)) * 0.12 : Math.sin(this.phase) * 0.008;
    const crouch = sitting && !this.moving ? 0.82 : 1;
    this.body.position.y = bounce;
    this.body.scale.y += (crouch - this.body.scale.y) * Math.min(1, dt * 8);
    if (this.type === 'crab') this.body.rotation.z = this.moving ? Math.sin(this.phase) * 0.1 : 0;
    if (this.parts.tail) this.parts.tail.rotation.y = Math.sin(this.phase * (this.moving || excited ? 2.2 : 1.4)) * 0.5;
    if (this.parts.head && this.type !== 'turtle') this.parts.head.rotation.x = this.moving ? 0.05 : Math.sin(this.phase * 0.5) * 0.08;
    void walking;
  }

  dispose() {
    this.group.removeFromParent();
  }
}
