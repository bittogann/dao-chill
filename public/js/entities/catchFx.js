// Con cá (hoặc chiếc ủng) bay khỏi mặt nước về phía người câu.
import * as THREE from 'three';
import { FISH } from '../../../shared/activities.js';
import { mat, mesh } from '../world/helpers.js';

const body = new THREE.SphereGeometry(1, 16, 12);
const tail = new THREE.ConeGeometry(1, 1, 4);
const box = new THREE.BoxGeometry(1, 1, 1);

function part(group, geometry, material, position, scale) {
  const m = mesh(geometry, material);
  m.position.set(...position);
  m.scale.set(...scale);
  group.add(m);
  return m;
}

function model(id) {
  const fish = FISH[id];
  const group = new THREE.Group();
  const skin = mat(fish.color, { emissive: new THREE.Color(fish.color).multiplyScalar(0.18).getHex() });
  if (fish.calm) {
    part(group, box, skin, [0, 0.1, -0.05], [0.24, 0.42, 0.24]);
    part(group, box, skin, [0, -0.14, 0.1], [0.25, 0.17, 0.48]);
    return group;
  }
  part(group, body, skin, [0, 0, 0], [0.13, 0.2, 0.38]);
  part(group, body, mat('#fff6e4'), [0, -0.07, 0.03], [0.115, 0.12, 0.3]);
  part(group, tail, skin, [0, 0, -0.46], [0.05, 0.24, 0.22]).rotation.x = Math.PI / 2;
  part(group, tail, skin, [0, 0.21, -0.03], [0.03, 0.16, 0.18]);
  for (const side of [-1, 1]) {
    part(group, body, mat('#ffffff'), [side * 0.105, 0.055, 0.22], [0.045, 0.058, 0.058]);
    part(group, body, mat('#1d1520'), [side * 0.14, 0.055, 0.235], [0.022, 0.032, 0.032]);
  }
  return group;
}

export function createCatchFx(scene) {
  const live = [];
  return {
    leap(from, character, id, size = 0.5) {
      const object = model(id);
      object.position.copy(from);
      scene.add(object);
      live.push({ object, from: from.clone(), character, t: 0, scale: FISH[id].calm ? 0.9 : 0.75 + size * 0.85 });
    },
    update(dt) {
      for (let i = live.length - 1; i >= 0; i -= 1) {
        const item = live[i];
        item.t += dt;
        const flight = Math.min(1, item.t / 0.8);
        const to = item.character.group.position;
        item.object.position.set(
          THREE.MathUtils.lerp(item.from.x, to.x, flight),
          THREE.MathUtils.lerp(item.from.y, to.y + 2.65, flight) + Math.sin(Math.PI * flight) * 1.5,
          THREE.MathUtils.lerp(item.from.z, to.z, flight),
        );
        item.object.rotation.set(Math.sin(item.t * 18) * 0.12, item.t * (flight < 1 ? 9 : 2), flight < 1 ? item.t * 7 : Math.sin(item.t * 13) * 0.2);
        const fade = item.t > 2.2 ? Math.max(0, 1 - (item.t - 2.2) / 0.3) : 1;
        item.object.scale.setScalar(item.scale * fade);
        if (item.t >= 2.5 || !item.character.group.parent) {
          item.object.removeFromParent();
          live.splice(i, 1);
        }
      }
    },
    clear() { live.splice(0).forEach((item) => item.object.removeFromParent()); },
  };
}
