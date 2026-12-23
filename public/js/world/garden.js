// Vườn nấm: luống đất cố định và các cụm nấm lớn dần theo thời gian.
import * as THREE from 'three';
import { GARDEN } from '../../../shared/activities.js';
import { terrainHeight } from '../../../shared/world.js';
import { beam, glowTexture, mat, mergeByMaterial, mesh, signPost } from './helpers.js';

const v = (x, y, z) => new THREE.Vector3(x, y, z);
const ball = new THREE.SphereGeometry(1, 14, 10);
const dome = new THREE.SphereGeometry(1, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2);
const stem = new THREE.CylinderGeometry(0.75, 1, 1, 10);
const disc = new THREE.CylinderGeometry(1, 0.8, 1, 18);
const glowMaterial = new THREE.MeshBasicMaterial({ color: '#7dfbe6' });
const halo = new THREE.SpriteMaterial({ map: glowTexture('rgba(110,255,230,.7)', 'rgba(110,255,230,0)'), depthWrite: false, blending: THREE.AdditiveBlending });

function piece(group, geometry, material, x, y, z, sx, sy = sx, sz = sx) {
  const m = mesh(geometry, material, x, y, z);
  m.scale.set(sx, sy, sz);
  group.add(m);
  return m;
}

const BUILDERS = {
  straw(g, x, z, s) {
    piece(g, stem, mat('#fff3dc'), x, 0.13 * s, z, 0.07 * s, 0.26 * s, 0.07 * s);
    piece(g, ball, mat('#c9a477'), x, 0.3 * s, z, 0.15 * s, 0.18 * s, 0.15 * s);
    piece(g, ball, mat('#a9845c'), x, 0.42 * s, z, 0.08 * s, 0.07 * s, 0.08 * s);
  },
  shiitake(g, x, z, s) {
    piece(g, stem, mat('#f1dfc2'), x, 0.12 * s, z, 0.07 * s, 0.24 * s, 0.07 * s);
    piece(g, dome, mat('#9a5f37'), x, 0.22 * s, z, 0.23 * s, 0.17 * s, 0.23 * s);
    for (let i = 0; i < 5; i += 1) {
      const a = i * 1.26;
      piece(g, ball, mat('#ead3ac'), x + Math.cos(a) * 0.13 * s, 0.355 * s, z + Math.sin(a) * 0.13 * s, 0.028 * s, 0.014 * s, 0.028 * s);
    }
  },
  lingzhi(g, x, z, s) {
    piece(g, stem, mat('#7a3524'), x, 0.14 * s, z, 0.045 * s, 0.3 * s, 0.045 * s);
    piece(g, disc, mat('#f4b24a'), x, 0.3 * s, z + 0.06 * s, 0.25 * s, 0.045 * s, 0.2 * s).rotation.x = 0.28;
    piece(g, disc, mat('#b9362a'), x, 0.335 * s, z + 0.05 * s, 0.19 * s, 0.05 * s, 0.15 * s).rotation.x = 0.28;
    piece(g, ball, mat('#7e231d'), x, 0.37 * s, z, 0.07 * s, 0.035 * s, 0.07 * s);
  },
  glow(g, x, z, s) {
    piece(g, stem, mat('#e6fffa'), x, 0.17 * s, z, 0.055 * s, 0.34 * s, 0.055 * s);
    piece(g, dome, glowMaterial, x, 0.31 * s, z, 0.18 * s, 0.2 * s, 0.18 * s);
    const sprite = new THREE.Sprite(halo);
    sprite.position.set(x, 0.38 * s, z);
    sprite.scale.setScalar(0.75 * s);
    g.add(sprite);
  },
};

function cluster(type) {
  const group = new THREE.Group();
  for (const [x, z, s] of [[-0.22, 0.12, 1.15], [0.26, -0.06, 0.95], [0, -0.3, 0.75], [0.08, 0.32, 0.65]]) BUILDERS[type](group, x, z, s * 1.2);
  return group;
}

function readyTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const g = canvas.getContext('2d');
  g.fillStyle = '#ffd84d';
  g.strokeStyle = '#ffffff';
  g.lineWidth = 6;
  g.beginPath();
  g.arc(32, 32, 26, 0, Math.PI * 2);
  g.fill();
  g.stroke();
  g.fillStyle = '#8a4b00';
  g.fillRect(28, 16, 8, 21);
  g.fillRect(28, 42, 8, 8);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function createGarden(scene, colliders) {
  const statics = new THREE.Group();
  const group = new THREE.Group();
  const wood = mat('#b57f4c');
  const readyMaterial = new THREE.SpriteMaterial({ map: readyTexture(), depthWrite: false });

  const plots = GARDEN.plots.map(({ x, z }) => {
    const y = terrainHeight(x, z);
    for (const side of [-1, 1]) {
      statics.add(mesh(new THREE.BoxGeometry(1.42, 0.2, 0.13), wood, x, y + 0.08, z + side * 0.66));
      statics.add(mesh(new THREE.BoxGeometry(0.13, 0.2, 1.19), wood, x + side * 0.645, y + 0.08, z));
    }
    const soil = mesh(new THREE.BoxGeometry(1.18, 0.12, 1.19), mat('#8b5e3c'), x, y + 0.07, z);
    const holder = new THREE.Group();
    holder.position.set(x, y + 0.12, z);
    const ready = new THREE.Sprite(readyMaterial);
    ready.scale.setScalar(0.45);
    const flag = new THREE.Group();
    flag.add(
      mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.62, 6), mat('#fff4e0'), 0, 0.31, 0),
      mesh(new THREE.BoxGeometry(0.26, 0.16, 0.025), mat('#ff7f6e'), 0.14, 0.53, 0),
    );
    flag.position.set(x - 0.55, y + 0.12, z + 0.55);
    ready.visible = flag.visible = false;
    group.add(soil, holder, ready, flag);
    return { soil, holder, ready, flag, y, type: null, crop: null };
  });

  // Hàng rào ba phía, chừa lối vào ở phía tây
  const fence = [[17, -5.1], [18.9, -5.1], [20.8, -5.1], [22.7, -5.1], [22.7, -3.2], [22.7, -1.3], [22.7, 0.6], [22.7, 2.5], [20.8, 2.5], [18.9, 2.5], [17, 2.5]];
  fence.forEach(([x, z], i) => {
    const y = terrainHeight(x, z);
    statics.add(beam(v(x, y - 0.1, z), v(x, y + 0.62, z), 0.09, 0.08, wood));
    colliders.push({ x, z, r: 0.1 });
    if (i === 0) return;
    const [px, pz] = fence[i - 1];
    for (const h of [0.28, 0.5]) statics.add(beam(v(px, terrainHeight(px, pz) + h, pz), v(x, y + h, z), 0.035, 0.035, mat('#d9a66e'), 6));
  });

  group.add(mergeByMaterial(statics), signPost('VƯỜN NẤM', 16.3, 3.4, Math.atan2(-16.3, 7.6), colliders));
  scene.add(group);

  return {
    update(time, state, myId) {
      const now = performance.now();
      plots.forEach((slot, i) => {
        const data = state[i] ?? null;
        const type = data?.type ?? null;
        if (type !== slot.type) {
          slot.crop?.removeFromParent();
          slot.crop = type ? cluster(type) : null;
          if (slot.crop) slot.holder.add(slot.crop);
          slot.type = type;
        }
        slot.soil.material = mat(data?.watered ? '#5f3d28' : '#8b5e3c');
        slot.flag.visible = Boolean(data) && data.owner === myId;
        if (!data) { slot.ready.visible = false; return; }
        const growth = THREE.MathUtils.clamp(1 - (data.readyAt - now) / data.total, 0, 1);
        const done = growth >= 1;
        const pulse = done ? 1 + Math.sin(time * 4 + i) * 0.045 : 1;
        slot.crop.scale.setScalar((0.28 + growth * 0.72) * pulse);
        slot.ready.visible = done;
        slot.ready.position.set(slot.holder.position.x, slot.y + 1.15 + Math.sin(time * 3 + i) * 0.08, slot.holder.position.z);
      });
    },
  };
}
