// Nhân vật Chibi dựng bằng code, chuyển động hoàn toàn procedural.
import * as THREE from 'three';
import { EMOTES } from '../../../shared/config.js';
import { SEATS } from '../../../shared/interactions.js';
import { DEFAULT_OUTFIT } from '../../../shared/cosmetics.js';
import { dress, HAT_LIFT } from './wardrobe3d.js';

const lambert = (color) => new THREE.MeshLambertMaterial({ color });
const basic = (color, extra) => new THREE.MeshBasicMaterial({ color, ...extra });

// Hình học và vật liệu không đổi màu được chia sẻ giữa mọi nhân vật.
const GEO = {
  head: new THREE.SphereGeometry(0.43, 32, 24),
  cap: new THREE.SphereGeometry(0.462, 32, 16, 0, Math.PI * 2, 0, Math.PI * 0.5),
  puff: new THREE.SphereGeometry(1, 16, 12),
  torso: new THREE.CapsuleGeometry(0.235, 0.17, 8, 18),
  hips: new THREE.CapsuleGeometry(0.215, 0.03, 6, 16),
  arm: new THREE.CapsuleGeometry(0.085, 0.2, 6, 10),
  leg: new THREE.CapsuleGeometry(0.108, 0.17, 6, 10),
  mouth: new THREE.TorusGeometry(0.052, 0.012, 8, 18, Math.PI),
  blush: new THREE.CircleGeometry(0.062, 18),
  shadow: new THREE.CircleGeometry(0.4, 24),
  coconut: new THREE.SphereGeometry(0.13, 14, 10),
  lid: new THREE.CylinderGeometry(0.075, 0.075, 0.02, 12),
  straw: new THREE.CylinderGeometry(0.014, 0.014, 0.24, 6),
};
const SHARED = {
  skin: lambert('#ffd9bb'),
  eye: basic('#1d1520'),
  white: basic('#ffffff'),
  mouth: basic('#a8434c'),
  blush: basic('#ff8c9d', { transparent: true, opacity: 0.62, depthWrite: false }),
  shoe: lambert('#fff4e0'),
  coconut: lambert('#6fbf3b'),
  lid: lambert('#fdf6e3'),
  straw: lambert('#ff6f91'),
  shadow: basic('#1d4354', { transparent: true, opacity: 0.16, depthWrite: false }),
};

function part(parent, geometry, material, x, y, z, sx = 1, sy = sx, sz = sx) {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z);
  m.scale.set(sx, sy, sz);
  m.castShadow = material !== SHARED.blush && material !== SHARED.shadow;
  parent.add(m);
  return m;
}

function pivot(parent, x, y, z) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

export class Character {
  constructor(appearance) {
    this.group = new THREE.Group();
    this.materials = { hair: lambert('#000'), shirt: lambert('#000'), pants: lambert('#000') };
    const { hair, shirt, pants } = this.materials;

    this.shadow = part(this.group, GEO.shadow, SHARED.shadow, 0, 0.025, 0);
    this.shadow.rotation.x = -Math.PI / 2;
    this.rig = pivot(this.group, 0, 0, 0);

    this.legs = [-1, 1].map((side) => {
      const leg = pivot(this.rig, side * 0.125, 0.4, 0);
      part(leg, GEO.leg, pants, 0, -0.17, 0);
      part(leg, GEO.puff, SHARED.shoe, 0, -0.325, 0.045, 0.128, 0.083, 0.17);
      return leg;
    });

    this.body = pivot(this.rig, 0, 0.4, 0);
    part(this.body, GEO.hips, pants, 0, 0.08, 0, 1, 0.82, 0.88);
    part(this.body, GEO.torso, shirt, 0, 0.27, 0, 1, 1, 0.88);

    this.arms = [-1, 1].map((side) => {
      const arm = pivot(this.body, side * 0.26, 0.42, 0);
      part(arm, GEO.arm, shirt, side * 0.012, -0.12, 0);
      part(arm, GEO.puff, SHARED.skin, side * 0.018, -0.29, 0, 0.092);
      return arm;
    });

    this.head = pivot(this.body, 0, 0.55, 0);
    const skull = pivot(this.head, 0, 0.37, 0);
    this.skull = skull;
    part(skull, GEO.head, SHARED.skin, 0, 0, 0);
    for (const side of [-1, 1]) {
      part(skull, GEO.puff, SHARED.skin, side * 0.425, -0.045, 0, 0.07, 0.085, 0.06);
      part(skull, GEO.puff, SHARED.eye, side * 0.15, -0.025, 0.39, 0.064, 0.086, 0.04);
      part(skull, GEO.puff, SHARED.white, side * 0.15 + 0.022, 0.012, 0.428, 0.023);
      part(skull, GEO.puff, SHARED.white, side * 0.15 - 0.023, -0.055, 0.427, 0.01);
      const blush = part(skull, GEO.blush, SHARED.blush, side * 0.253, -0.13, 0.352);
      blush.lookAt(side * 0.66, -0.34, 1);
      blush.position.multiplyScalar(1.012);
    }
    const mouth = part(skull, GEO.mouth, SHARED.mouth, 0, -0.125, 0.414);
    mouth.rotation.set(0.28, 0, Math.PI);

    // Tóc bồng bềnh: chỏm + nhiều lọn tròn
    const cap = part(skull, GEO.cap, hair, 0, 0.012, -0.012);
    cap.rotation.x = -0.52;
    const tufts = [
      [-0.25, 0.245, 0.29, 0.15, 0.115, 0.12], [-0.06, 0.29, 0.32, 0.17, 0.12, 0.12], [0.15, 0.27, 0.3, 0.16, 0.11, 0.12], [0.3, 0.2, 0.24, 0.12, 0.13, 0.12],
      [-0.39, 0.05, 0.06, 0.11, 0.2, 0.17], [0.39, 0.05, 0.06, 0.11, 0.2, 0.17],
      [0, 0.01, -0.2, 0.4, 0.37, 0.3], [-0.24, -0.14, -0.22, 0.21, 0.21, 0.2], [0.24, -0.14, -0.22, 0.21, 0.21, 0.2],
      [-0.16, 0.37, -0.03, 0.2, 0.15, 0.2], [0.17, 0.38, -0.08, 0.21, 0.15, 0.21], [0.02, 0.45, 0.03, 0.14, 0.12, 0.14],
    ];
    this.crownTufts = []; // Các lọn trên đỉnh đầu: ẩn đi khi đội mũ trùm
    tufts.forEach(([x, y, z, sx, sy, sz]) => {
      const tuft = part(skull, GEO.puff, hair, x, y, z, sx, sy, sz);
      if (y > 0.18) this.crownTufts.push(tuft);
    });
    this.ahoge = pivot(skull, 0.03, 0.54, 0.04);
    part(this.ahoge, GEO.puff, hair, 0.035, 0.05, 0, 0.04, 0.095, 0.04).rotation.z = -0.65;

    this.worn = {};      // slot -> { id, objects }
    this.swayList = [];
    this.wings = [];
    this.hatLift = 0;
    this.setAppearance(appearance);
    this.anim = 'idle';
    this.emote = null;
    this.fishing = null;
    this.strain = 0;
    this.clock = Math.random() * 10;
    this.step = 0;
    this.blend = 0;
    this.sitBlend = 0;
    this.lift = 0;
    this.drink = 0;      // Số giây còn cầm ly nước dừa
    this.coconut = null;
  }

  /** Màu tóc/áo/quần và các món đang mặc (kiểu tóc, mũ, áo, phụ kiện). Món không đổi thì giữ nguyên. */
  setAppearance(appearance) {
    for (const [key, material] of Object.entries(this.materials)) material.color.set(appearance[key]);
    let changed = false;
    for (const slot of Object.keys(DEFAULT_OUTFIT)) {
      const id = appearance[slot] ?? DEFAULT_OUTFIT[slot];
      if (this.worn[slot]?.id === id) continue;
      this.worn[slot]?.objects.forEach((o) => o.removeFromParent());
      this.worn[slot] = { id, objects: dress(this, slot, id) };
      changed = true;
    }
    if (!changed) return;
    this.swayList = [];
    this.wings = [];
    for (const { objects } of Object.values(this.worn)) {
      for (const o of objects) {
        if (o.userData?.sway) this.swayList.push(o);
        if (o.userData?.flap) this.wings.push(o);
      }
    }
    // Chỏm tóc ahoge chỉ hợp với tóc ngắn không đội mũ
    this.ahoge.visible = this.worn.style.id === 'short' && this.worn.hat.id === 'none';
    this.hatLift = HAT_LIFT[this.worn.hat.id] ?? 0;
    const covered = ['cap', 'straw', 'beanie', 'chef', 'crown', 'conical'].includes(this.worn.hat.id);
    this.crownTufts.forEach((t) => { t.visible = !covered; });
  }

  /** @param {{seat?:number, mirror?:boolean, partner?:string}} [info] */
  setEmote(type, elapsedMs = 0, info = null) {
    this.emote = type && EMOTES[type]
      ? { type, time: elapsedMs / 1000, seat: info?.seat ?? null, mirror: Boolean(info?.mirror), partner: info?.partner ?? null }
      : null;
  }

  /** Đang ngồi ghế hoặc làm hành động đôi: giữ nguyên chỗ, không bị đẩy ra. */
  get parked() {
    return Boolean(this.emote && (this.emote.seat !== null || EMOTES[this.emote.type].pair));
  }

  holdCoconut(show) {
    if (!this.coconut) {
      if (!show) return;
      this.coconut = pivot(this.arms[0], -0.02, -0.38, 0.08);
      part(this.coconut, GEO.coconut, SHARED.coconut, 0, 0, 0);
      part(this.coconut, GEO.lid, SHARED.lid, 0, 0.122, 0);
      part(this.coconut, GEO.straw, SHARED.straw, 0.03, 0.2, 0).rotation.z = -0.35;
    }
    this.coconut.visible = show;
  }

  /** @param {null|{power:number, aim?:boolean, fight?:boolean}} value */
  setFishing(value) {
    this.fishing = value || null;
  }

  headTop(target) {
    return target.set(this.group.position.x, this.group.position.y + 1.92 + this.hatLift - this.sitBlend * 0.28 + this.lift, this.group.position.z);
  }

  /** @param {number} groundY độ cao mặt đất ngay dưới nhân vật, để đặt bóng tiếp xúc. */
  update(dt, groundY) {
    this.clock += dt;
    if (this.emote) {
      this.emote.time += dt;
      const duration = EMOTES[this.emote.type].duration / 1000;
      if (duration > 0 && this.emote.time >= duration) this.emote = null;
    }
    const moving = this.anim === 'walk' || this.anim === 'run';
    const running = this.anim === 'run';
    const emote = this.emote?.type;
    const t = this.clock;
    const ease = (current, target, speed = 14) => THREE.MathUtils.damp(current, target, speed, dt);

    this.blend = ease(this.blend, moving ? 1 : 0, 10);
    if (moving) this.step += dt * (running ? 14 : 10);
    this.sitBlend = ease(this.sitBlend, emote === 'sit' && !moving ? 1 : 0, 9);
    const swing = Math.sin(this.step) * this.blend;
    const breath = Math.sin(t * 2.4);

    // Tư thế gốc: thở nhẹ khi đứng, lắc lư khi đi
    let bob = Math.abs(Math.cos(this.step)) * (running ? 0.12 : 0.075) * this.blend;
    let bodyScale = 1 + breath * 0.02 * (1 - this.blend);
    let bodyRoll = swing * 0.1;
    let bodyPitch = this.blend * (running ? 0.18 : 0.06);
    let bodyYaw = 0;
    let armStretch = 1;
    let headYaw = 0;
    let spinning = false;
    let headRoll = -swing * 0.15 + Math.sin(t * 0.9) * 0.025 * (1 - this.blend);
    let headPitch = breath * 0.018;
    const legAngle = swing * (running ? 0.95 : 0.65);
    const legs = [legAngle, -legAngle];
    const arms = [
      { x: -legAngle * 1.05, z: -0.2 - breath * 0.035 },
      { x: legAngle * 1.05, z: 0.2 + breath * 0.035 },
    ];

    if (this.anim === 'jump') {
      legs[0] = -0.55;
      legs[1] = 0.35;
      arms[0] = { x: -0.35, z: -2.1 };
      arms[1] = { x: -0.35, z: 2.1 };
      bodyPitch = 0.08;
    } else if (this.fishing && !moving) {
      const pull = this.strain;
      arms[0] = { x: -1.2 - pull * 0.35, z: 0.4 };
      arms[1] = { x: -1.2 - pull * 0.35, z: -0.4 };
      bodyPitch = -0.04 + breath * 0.012 - pull * 0.26;
      if (pull > 0.75) bodyRoll = Math.sin(t * 31) * 0.035; // Gồng hết sức
    } else if (emote === 'wave') {
      arms[1] = { x: -0.15, z: 2.45 + Math.sin(t * 13) * 0.35 };
      headRoll = 0.14;
    } else if (emote === 'dance') {
      const beat = t * 7.5;
      bob = Math.abs(Math.sin(beat)) * 0.16;
      bodyYaw = Math.sin(beat * 0.5) * 0.55;
      bodyRoll = Math.sin(beat) * 0.17;
      headRoll = -Math.sin(beat) * 0.22;
      arms[0] = { x: Math.sin(beat) * 0.5, z: -1.5 - Math.sin(beat) * 0.85 };
      arms[1] = { x: -Math.sin(beat) * 0.5, z: 1.5 - Math.sin(beat) * 0.85 };
      legs[0] = Math.max(0, Math.sin(beat)) * -0.6;
      legs[1] = Math.max(0, -Math.sin(beat)) * -0.6;
    } else if (emote === 'heart') {
      arms[0] = { x: -1.25, z: 0.35 };
      arms[1] = { x: -1.25, z: -0.35 };
      headRoll = Math.sin(t * 4) * 0.13;
    } else if (emote === 'highfive') {
      const { time, mirror } = this.emote;
      const hand = mirror ? 0 : 1; // Hai người dùng hai tay đối xứng để bàn tay gặp nhau
      const out = hand ? 1 : -1;
      if (time < 1.15) {
        // Đầu chibi rất to: xoay nghiêng người để bàn tay vỗ nhau ở bên cạnh đầu, dễ nhìn thấy
        const swung = time > 0.55;
        bodyYaw = -out * 1.35;
        headYaw = out * 0.75;
        arms[hand] = { x: 0, z: out * (swung ? 2.15 : 2.95) };
        bodyRoll = out * (swung ? -0.1 : 0.14);
        armStretch = swung ? 1.45 : 1.1;
      } else {
        arms[0] = { x: -0.2, z: -2.5 };
        arms[1] = { x: -0.2, z: 2.5 };
        bob = Math.abs(Math.sin((time - 1.15) * 9)) * 0.17;
      }
    } else if (emote === 'hug') {
      const sway = Math.sin(this.emote.time * 3.2);
      arms[0] = { x: -1.45, z: 0.5 };
      arms[1] = { x: -1.45, z: -0.5 };
      armStretch = 1.3;
      bodyPitch = 0.1;
      bodyRoll = sway * 0.05 * (this.emote.mirror ? -1 : 1);
      headRoll = 0.42;
    } else if (emote === 'duet') {
      const { time, mirror } = this.emote;
      const side = mirror ? -1 : 1;
      const beat = time * 7.2; // Chung đồng hồ nên hai người nhảy khớp nhau
      bob = Math.abs(Math.sin(beat)) * 0.18;
      const turn = time % 3.4;
      bodyYaw = turn > 2.6 ? ((turn - 2.6) / 0.8) * Math.PI * 2 * side : Math.sin(beat * 0.5) * 0.35 * side;
      spinning = true;
      bodyRoll = Math.sin(beat) * 0.2 * side;
      headRoll = -Math.sin(beat) * 0.2 * side;
      arms[0] = { x: -0.5, z: -1.7 - Math.sin(beat) * side * 0.8 };
      arms[1] = { x: -0.5, z: 1.7 - Math.sin(beat) * side * 0.8 };
      legs[0] = Math.max(0, Math.sin(beat) * side) * -0.7;
      legs[1] = Math.max(0, -Math.sin(beat) * side) * -0.7;
    }
    this.drink = Math.max(0, this.drink - dt);
    const holding = this.drink > 0 && !this.fishing && !EMOTES[emote]?.pair;
    this.holdCoconut(holding);
    if (holding && emote !== 'dance' && this.anim !== 'jump') {
      const sipping = !moving && (this.drink % 4.2) < 1.4;
      arms[0] = sipping ? { x: -2.05, z: 0.55 } : { x: -0.5, z: -0.78 }; // Chìa quả dừa ra ngoài cho dễ thấy
      if (sipping) headPitch = 0.1;
    }
    const s = this.sitBlend;
    if (s > 0.01) {
      legs[0] = THREE.MathUtils.lerp(legs[0], -1.5, s);
      legs[1] = THREE.MathUtils.lerp(legs[1], -1.5, s);
      arms[0].x = THREE.MathUtils.lerp(arms[0].x, -0.55, s);
      arms[1].x = THREE.MathUtils.lerp(arms[1].x, -0.55, s);
    }

    const seat = this.emote?.seat ?? null;
    this.lift = ease(this.lift, seat !== null && !moving ? SEATS[seat].lift : 0, 12);
    this.rig.position.y = ease(this.rig.position.y, bob - s * 0.27 + this.lift, 22);
    this.body.scale.set(2 - bodyScale, bodyScale, 2 - bodyScale);
    // Đang xoay tròn thì không làm mượt, để vòng quay không bị giật ngược
    if (!spinning && Math.abs(this.body.rotation.y) > Math.PI) this.body.rotation.y = Math.atan2(Math.sin(this.body.rotation.y), Math.cos(this.body.rotation.y));
    this.body.rotation.set(ease(this.body.rotation.x, bodyPitch - s * 0.08), spinning ? bodyYaw : ease(this.body.rotation.y, bodyYaw), ease(this.body.rotation.z, bodyRoll, 18));
    this.head.rotation.set(ease(this.head.rotation.x, headPitch - bodyPitch * 0.5), ease(this.head.rotation.y, headYaw), ease(this.head.rotation.z, headRoll, 18));
    this.legs.forEach((leg, i) => {
      leg.rotation.x = ease(leg.rotation.x, legs[i], 20);
      leg.rotation.z = ease(leg.rotation.z, (i ? 1 : -1) * s * 0.18);
    });
    this.arms.forEach((arm, i) => {
      arm.rotation.x = ease(arm.rotation.x, arms[i].x, 18);
      arm.rotation.z = ease(arm.rotation.z, arms[i].z, 18);
      arm.scale.y = ease(arm.scale.y, armStretch, 16);
    });
    this.ahoge.rotation.z = Math.sin(t * 3.1) * 0.12 + swing * 0.3;
    for (const g of this.swayList) {
      const k = g.userData.sway;
      g.rotation.x = ease(g.rotation.x, (swing * 0.35 + Math.sin(t * 2 + g.position.x * 5) * 0.05) * k - this.body.rotation.x * 0.4, 12);
    }
    for (const w of this.wings) {
      const beat = this.blend > 0.2 || this.anim === 'jump' ? Math.sin(t * 14) * 0.28 : Math.sin(t * 2.2) * 0.06;
      w.rotation.y = w.userData.flap * (0.3 + beat);
    }

    const air = Math.max(0, this.group.position.y - groundY);
    this.shadow.position.y = groundY - this.group.position.y + 0.025;
    this.shadow.scale.setScalar(Math.max(0.45, 1 - air * 0.4));
  }

  dispose() {
    this.group.removeFromParent();
    Object.values(this.materials).forEach((m) => m.dispose());
  }
}
