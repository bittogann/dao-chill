// Đồ tương tác trên đảo: đồ biển để nhặt, sân bóng, dừa rụng và biểu tượng bay.
import * as THREE from 'three';
import { BALL_RADIUS, createBall, PITCH, stepBall } from '../../../shared/ball.js';
import { SHELL_SPOTS } from '../../../shared/interactions.js';
import { groundHeight } from '../../../shared/world.js';
import { createBugField } from './bugs3d.js';
import { createFurnitureField } from './furniture3d.js';
import { beam, glowTexture, mat, mergeByMaterial, mesh, seeded } from './helpers.js';

const v = (x, y, z) => new THREE.Vector3(x, y, z);

function shellCluster(index, glow) {
  const random = seeded(700 + index);
  const group = new THREE.Group();
  const clam = mesh(new THREE.SphereGeometry(0.17, 14, 8), mat('#ffb3c1', { emissive: '#52202c' }), -0.1, 0.07, 0.05);
  clam.scale.set(1, 0.45, 0.85);
  group.add(clam);
  for (let k = 0; k < 5; k += 1) {
    const a = (k / 5) * Math.PI * 2;
    group.add(beam(v(0.16, 0.09, -0.08), v(0.16 + Math.cos(a) * 0.22, 0.04, -0.08 + Math.sin(a) * 0.22), 0.06, 0.012, mat('#ff8a3d', { emissive: '#4a1f06' }), 6));
  }
  group.add(mesh(new THREE.ConeGeometry(0.08, 0.22, 9), mat('#fff4dc', { emissive: '#3d3524' }), 0.02, 0.07, 0.22));
  group.children.at(-1).rotation.z = 1.4;
  const merged = mergeByMaterial(group);
  merged.rotation.y = random() * 6;
  const spark = new THREE.Sprite(glow);
  spark.position.y = 0.45;
  const root = new THREE.Group();
  const { x, z } = SHELL_SPOTS[index];
  root.position.set(x, groundHeight(x, z), z);
  root.add(merged, spark);
  return { root, spark, phase: random() * 6 };
}

function beachBall() {
  const group = new THREE.Group();
  const colors = ['#ff5d5d', '#ffffff', '#ffd23f', '#ffffff', '#2fa8ff', '#ffffff'];
  colors.forEach((color, i) => {
    group.add(mesh(new THREE.SphereGeometry(BALL_RADIUS, 8, 16, (i / 6) * Math.PI * 2, Math.PI / 3), mat(color)));
  });
  return group;
}

function createPitch(scene, colliders) {
  const statics = new THREE.Group();
  const random = seeded(41);
  // Viền sân bằng đá cuội trắng
  for (let i = 0; i < 44; i += 1) {
    const a = (i / 44) * Math.PI * 2;
    if (Math.abs(Math.sin(a)) * PITCH.r < PITCH.goalHalf) continue; // Chừa chỗ cho gôn
    const x = PITCH.x + Math.cos(a) * PITCH.r;
    const z = PITCH.z + Math.sin(a) * PITCH.r;
    const pebble = mesh(new THREE.DodecahedronGeometry(0.09 + random() * 0.04, 0), mat('#fffaf0'), x, groundHeight(x, z) + 0.04, z);
    pebble.scale.y = 0.55;
    statics.add(pebble);
  }
  for (const side of [-1, 1]) {
    const x = PITCH.x + side * (PITCH.goalLine + 0.2);
    const color = mat(side < 0 ? '#ff7f6e' : '#2fa8ff');
    const posts = [-1, 1].map((end) => {
      const z = PITCH.z + end * (PITCH.goalHalf + 0.12);
      const y = groundHeight(x, z);
      statics.add(beam(v(x, y, z), v(x, y + PITCH.goalHeight, z), 0.08, 0.08, color));
      statics.add(beam(v(x, y + PITCH.goalHeight, z), v(x + side * 0.65, y, z), 0.035, 0.035, mat('#f4efe4'), 6));
      colliders.push({ x, z, r: 0.14 });
      return v(x, y + PITCH.goalHeight, z);
    });
    statics.add(beam(posts[0], posts[1], 0.08, 0.08, color));
    for (let k = 1; k < 8; k += 1) {
      const top = posts[0].clone().lerp(posts[1], k / 8);
      statics.add(beam(top, v(x + side * 0.65, groundHeight(x, top.z), top.z), 0.012, 0.012, mat('#f4efe4'), 4));
    }
  }
  scene.add(mergeByMaterial(statics));
}

const icons = new Map();
function iconTexture(icon) {
  if (!icons.has(icon)) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 96;
    const g = canvas.getContext('2d');
    g.fillStyle = 'rgba(255,252,242,.95)';
    g.beginPath();
    g.arc(48, 48, 45, 0, Math.PI * 2);
    g.fill();
    g.font = '52px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(icon, 48, 52);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    icons.set(icon, texture);
  }
  return icons.get(icon);
}

export function createProps(scene, { colliders, effects }) {
  const glow = new THREE.SpriteMaterial({ map: glowTexture('rgba(255,255,255,.95)', 'rgba(255,240,170,0)'), depthWrite: false, transparent: true });
  const shells = SHELL_SPOTS.map((_, i) => shellCluster(i, glow));
  shells.forEach((s) => scene.add(s.root));
  const readyAt = SHELL_SPOTS.map(() => 0);

  const bugs = createBugField(scene);
  const furniture = createFurnitureField(scene);

  createPitch(scene, colliders);
  const ball = beachBall();
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(BALL_RADIUS, 20), new THREE.MeshBasicMaterial({ color: '#1d4354', transparent: true, opacity: 0.2, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2;
  scene.add(ball, shadow);
  const sim = createBall();
  const shown = { x: sim.x, y: 0, z: sim.z };
  const axis = new THREE.Vector3();

  const flying = []; // { object, t, step(item, t) -> còn bay }
  const nut = new THREE.SphereGeometry(0.2, 12, 10);

  return {
    ball: sim,
    setBall(next) {
      const jump = Math.hypot(next.x - sim.x, next.z - sim.z) > 2.5;
      Object.assign(sim, next);
      if (jump) Object.assign(shown, { x: sim.x, y: sim.y, z: sim.z });
    },
    /** @param {number[]} remaining ms còn lại của từng chỗ */
    setShells(remaining) {
      const now = performance.now();
      remaining.forEach((ms, i) => { readyAt[i] = now + ms; });
    },
    shellReady: (i) => performance.now() >= readyAt[i],
    setBugs: (list) => bugs.set(list),
    setHome: (items) => furniture.set(items),
    highlightHome: (index, radius) => furniture.highlight(index, radius),
    bugReady: (i) => bugs.ready(i),
    bugType: (i) => bugs.typeAt(i),
    bugPosition: (i, target) => bugs.position(i, target),

    /** Biểu tượng bay theo vòng cung tới nhân vật. */
    flyIcon(icon, from, character) {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: iconTexture(icon), transparent: true, depthTest: false }));
      sprite.renderOrder = 10;
      const start = from.clone();
      scene.add(sprite);
      flying.push({
        object: sprite,
        t: 0,
        step(t) {
          const k = Math.min(1, t / 0.85);
          const to = character.group.position;
          sprite.position.set(
            THREE.MathUtils.lerp(start.x, to.x, k),
            THREE.MathUtils.lerp(start.y, to.y + 2.35, k) + Math.sin(Math.PI * k) * 1.1,
            THREE.MathUtils.lerp(start.z, to.z, k),
          );
          sprite.scale.setScalar(0.7 * (t > 1.4 ? Math.max(0, 1 - (t - 1.4) / 0.3) : Math.min(1, 0.4 + t * 2)));
          return t < 1.7;
        },
      });
    },

    /** Quả dừa rơi từ ngọn cây, nảy một cái rồi bay vào balo. */
    dropCoconut(top, character, onLand) {
      const object = mesh(nut, mat('#8a5a2e'));
      const base = character.group.position;
      const start = top.clone();
      const land = v(start.x + (base.x - start.x) * 0.55, 0, start.z + (base.z - start.z) * 0.55);
      land.y = groundHeight(land.x, land.z) + 0.2;
      let landed = false;
      object.position.copy(start);
      scene.add(object);
      flying.push({
        object,
        t: 0,
        step(t) {
          if (t < 0.65) {
            const k = t / 0.65;
            object.position.lerpVectors(start, land, k);
            object.position.y = start.y + (land.y - start.y) * k * k;
          } else if (t < 1.15) {
            if (!landed) {
              landed = true;
              for (let i = 0; i < 8; i += 1) effects.puff(land, 1.6);
              onLand?.();
            }
            object.position.set(land.x, land.y + Math.sin(((t - 0.65) / 0.5) * Math.PI) * 0.5, land.z);
          } else {
            const k = Math.min(1, (t - 1.15) / 0.45);
            object.position.lerpVectors(land, v(base.x, base.y + 1, base.z), k);
            object.scale.setScalar(1 - k * 0.75);
          }
          object.rotation.x = t * 6;
          return t < 1.6;
        },
      });
    },

    update(dt, time) {
      const now = performance.now();
      bugs.update(time);
      furniture.update(time);
      shells.forEach(({ root, spark, phase }, i) => {
        root.visible = now >= readyAt[i];
        const pulse = Math.max(0, Math.sin(time * 2.6 + phase));
        spark.scale.setScalar(0.15 + pulse * pulse * 0.6);
      });

      // Nội suy giữa các gói từ server bằng cùng luật vật lý
      stepBall(sim, dt);
      const amount = 1 - Math.exp(-18 * dt);
      const dx = (sim.x - shown.x) * amount;
      const dz = (sim.z - shown.z) * amount;
      shown.x += dx;
      shown.z += dz;
      shown.y = THREE.MathUtils.lerp(shown.y, sim.y, amount);
      const ground = groundHeight(shown.x, shown.z);
      ball.position.set(shown.x, ground + BALL_RADIUS + shown.y, shown.z);
      const rolled = Math.hypot(dx, dz);
      if (rolled > 1e-4) ball.rotateOnWorldAxis(axis.set(dz, 0, -dx).normalize(), rolled / BALL_RADIUS);
      shadow.position.set(shown.x, ground + 0.025, shown.z);
      shadow.scale.setScalar(Math.max(0.4, 1 - shown.y * 0.3));

      for (let i = flying.length - 1; i >= 0; i -= 1) {
        const item = flying[i];
        item.t += dt;
        if (item.step(item.t)) continue;
        item.object.removeFromParent();
        if (item.object.isSprite) item.object.material.dispose();
        flying.splice(i, 1);
      }
    },
    clear() {
      bugs.clear();
      furniture.clear();
      for (const item of flying.splice(0)) item.object.removeFromParent();
    },
  };
}
