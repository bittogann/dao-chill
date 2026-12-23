// Cần câu uốn cong, dây đổi màu theo độ căng, phao, bóng cá và vòng ngắm điểm rơi.
import * as THREE from 'three';
import { castBobber, fishingSpot, isPerfectCast } from '../../../shared/activities.js';
import { isOnPier, WORLD } from '../../../shared/world.js';
import { mat, mesh } from '../world/helpers.js';

const GRIP = new THREE.Vector3(0, 0.66, 0.2);
const TIP = new THREE.Vector3(0, 1.75, 1.55);
const JOINTS = 5;
const POINTS = 14;
const SAFE = new THREE.Color('#ffffff');
const WARN = new THREE.Color('#ffd23f');
const DANGER = new THREE.Color('#ff3b30');

function flat(geometry, color, opacity) {
  const m = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide }));
  m.renderOrder = 2;
  return m;
}

function fishShadow() {
  const group = new THREE.Group();
  const body = flat(new THREE.CircleGeometry(0.5, 20), '#06394d', 0.42);
  body.scale.set(0.5, 1, 1);
  body.rotation.x = -Math.PI / 2;
  const shape = new THREE.Shape([new THREE.Vector2(0, -0.38), new THREE.Vector2(0.24, -0.72), new THREE.Vector2(-0.24, -0.72)]);
  const tail = flat(new THREE.ShapeGeometry(shape), '#06394d', 0.42);
  tail.rotation.x = Math.PI / 2;
  tail.scale.y = -1;
  group.add(body, tail);
  return { group, tail };
}

export function createFishingGear(scene, character, effects) {
  // Cần gồm nhiều đốt lồng nhau để uốn được
  const direction = new THREE.Vector3().subVectors(TIP, GRIP);
  const segment = direction.length() / JOINTS;
  const rod = new THREE.Group();
  rod.position.copy(GRIP);
  rod.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
  const joints = [];
  let parent = rod;
  for (let i = 0; i < JOINTS; i += 1) {
    const joint = new THREE.Group();
    joint.position.y = i ? segment : 0;
    const radius = 0.038 - i * 0.0052;
    joint.add(mesh(new THREE.CylinderGeometry(radius - 0.005, radius, segment * 1.04, 7), mat(i % 2 ? '#b57f4c' : '#8a5a35'), 0, segment / 2, 0));
    parent.add(joint);
    joints.push(joint);
    parent = joint;
  }
  const end = new THREE.Object3D();
  end.position.y = segment;
  parent.add(end);
  character.group.add(rod);

  const bobber = new THREE.Group();
  bobber.add(
    mesh(new THREE.SphereGeometry(0.13, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), mat('#ff5a4f')),
    mesh(new THREE.SphereGeometry(0.13, 14, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), mat('#ffffff')),
    mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.13, 5), mat('#ffffff'), 0, 0.18, 0),
  );
  const geometry = new THREE.BufferGeometry();
  const positions = new Float32Array(POINTS * 3);
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const line = new THREE.Line(geometry, new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.9 }));
  line.frustumCulled = false;
  line.renderOrder = 3;
  const shadow = fishShadow();
  const marker = flat(new THREE.RingGeometry(0.34, 0.48, 28), '#ffffff', 0.9);
  marker.rotation.x = -Math.PI / 2;
  marker.material.depthTest = false; // Vòng ngắm không bị cầu cảng che
  scene.add(bobber, line, shadow.group, marker);

  const tip = new THREE.Vector3();
  const target = new THREE.Vector3();
  const point = new THREE.Vector3();
  let thrown = 0;
  let waiting = 0;
  let nibble = 0;
  let bite = 0;
  let splash = 0;
  let bend = 0;

  /** Giữ phao và cá ở trên mặt nước khi bị kéo vào. */
  function keepInWater(v) {
    if (isOnPier(character.group.position.x, character.group.position.z)) {
      if (isOnPier(v.x, v.z)) v.x = (v.x >= 0 ? 1 : -1) * (WORLD.pier.halfWidth + 0.35);
      return;
    }
    const r = Math.hypot(v.x, v.z);
    if (r < 27.4) v.multiplyScalar(27.4 / r);
  }

  return {
    bobberPosition: bobber.position,
    nibble() { nibble = 0.55; splash = 0; },
    bite(ms) { bite = ms / 1000; splash = 0; },
    /** @param {null|{progress:number,tension:number,surging:boolean,size:number}} fight */
    update(dt, time, fight) {
      const { position } = character.group;
      const spot = fishingSpot(position.x, position.z);
      const info = character.fishing;
      rod.visible = Boolean(spot && info);
      bobber.visible = line.visible = shadow.group.visible = rod.visible && !info.aim;
      marker.visible = rod.visible && Boolean(info.aim);
      if (!rod.visible) return;
      character.group.rotation.y = spot.yaw;

      const cast = castBobber(spot, position.x, position.z, info.power);
      const view = fight ?? (info.fight ? { progress: 0.45 + Math.sin(time * 0.7) * 0.15, tension: 0.6, surging: Math.sin(time * 1.9) > 0.5, size: 0.6 } : null);
      if (view) bite = 0;

      // Độ uốn của cần
      const wanted = info.aim ? -0.1 - info.power * 0.1 : view ? 0.05 + view.tension * 0.17 : bite > 0 ? 0.13 : 0.012;
      bend = THREE.MathUtils.damp(bend, wanted, 12, dt);
      joints.forEach((joint, i) => { joint.rotation.x = bend * (0.4 + i * 0.3) + (view?.surging ? Math.sin(time * 34 + i) * 0.025 : 0); });
      character.group.updateMatrixWorld(true);
      end.getWorldPosition(tip);

      if (info.aim) {
        thrown = 0;
        waiting = 0;
        marker.position.set(cast.x, 0.19, cast.z);
        marker.material.color.set(isPerfectCast(info.power) ? '#ffd23f' : '#ffffff');
        marker.scale.setScalar(1 + Math.sin(time * 8) * 0.07);
        return;
      }

      thrown = Math.min(1, thrown + dt * 1.7);
      waiting += dt;
      nibble = Math.max(0, nibble - dt);
      bite = Math.max(0, bite - dt);
      let height = 0.09 + Math.sin(time * 2.3) * 0.035;
      target.set(cast.x, 0, cast.z);
      if (view) {
        const near = view.progress * 0.55;
        target.x += (position.x - cast.x) * near;
        target.z += (position.z - cast.z) * near;
        const sway = view.surging ? Math.sin(time * 10) * 0.55 : Math.sin(time * 3.1) * 0.2;
        target.x += Math.cos(spot.yaw) * sway;
        target.z -= Math.sin(spot.yaw) * sway;
        keepInWater(target);
        height = view.surging ? -0.03 + Math.sin(time * 24) * 0.07 : 0.03;
      } else {
        if (nibble > 0) height -= Math.abs(Math.sin(nibble * 17)) * 0.1;
        if (bite > 0) height -= 0.13 + Math.sin(time * 28) * 0.07;
      }
      target.y = height;
      bobber.position.lerpVectors(tip, target, thrown);
      bobber.position.y += Math.sin(Math.PI * thrown) * 1.3;

      // Bóng cá: lượn quanh phao, áp sát khi rỉa, quẫy khi giằng co
      let radius = Math.max(0.55, 2.1 - waiting * 0.55);
      if (nibble > 0) radius = 0.3;
      if (bite > 0 || view) radius = 0.12;
      const orbit = time * 1.25;
      shadow.group.position.set(target.x + Math.cos(orbit) * radius, 0.17, target.z + Math.sin(orbit) * radius);
      keepInWater(shadow.group.position);
      shadow.group.rotation.y = view
        ? spot.yaw + Math.sin(time * (view.surging ? 12 : 3)) * (view.surging ? 0.9 : 0.35)
        : -orbit;
      shadow.group.scale.setScalar(view ? 0.7 + view.size * 0.9 : 0.8);
      shadow.tail.rotation.z = Math.sin(time * (view?.surging ? 30 : 7)) * 0.35;
      shadow.group.visible = thrown >= 1;

      splash -= dt;
      if ((nibble > 0 || bite > 0 || view?.surging) && splash <= 0) {
        splash = nibble > 0 ? 0.2 : 0.065;
        effects.puff(point.set(target.x, 0.07, target.z), nibble > 0 ? 0.8 : 1.8, '#ffffff');
      }

      const strain = view?.tension ?? 0;
      if (strain < 0.6) line.material.color.copy(SAFE);
      else if (strain < 0.82) line.material.color.lerpColors(SAFE, WARN, (strain - 0.6) / 0.22);
      else line.material.color.lerpColors(WARN, DANGER, Math.min(1, (strain - 0.82) / 0.13));
      const sag = view ? 0.45 * (1 - view.tension) : bite > 0 ? 0.03 : 0.4;
      for (let i = 0; i < POINTS; i += 1) {
        const t = i / (POINTS - 1);
        point.lerpVectors(tip, bobber.position, t);
        point.y -= Math.sin(Math.PI * t) * sag * thrown;
        positions.set([point.x, point.y + (i === POINTS - 1 ? 0.2 : 0), point.z], i * 3);
      }
      geometry.attributes.position.needsUpdate = true;
    },
    dispose() {
      rod.removeFromParent();
      for (const object of [bobber, line, shadow.group, marker]) object.removeFromParent();
      for (const object of [rod, bobber, shadow.group]) object.traverse((o) => o.geometry?.dispose());
      geometry.dispose();
      marker.geometry.dispose();
      marker.material.dispose();
      line.material.dispose();
      shadow.group.traverse((o) => o.material?.dispose());
    },
  };
}
