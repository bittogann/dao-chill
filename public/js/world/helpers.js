import * as THREE from 'three';
import { terrainHeight } from '../../../shared/world.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const cache = new Map();

/** Vật liệu dùng chung theo màu, giúp gộp lưới và giảm draw call. */
export function mat(color, options = {}) {
  const key = `${color}|${JSON.stringify(options)}`;
  if (!cache.has(key)) cache.set(key, new THREE.MeshLambertMaterial({ color, ...options }));
  return cache.get(key);
}

export function mesh(geometry, material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

const UP = new THREE.Vector3(0, 1, 0);

/** Hình trụ nối hai điểm. */
export function beam(from, to, radiusFrom, radiusTo, material, sides = 8) {
  const direction = new THREE.Vector3().subVectors(to, from);
  const m = mesh(new THREE.CylinderGeometry(radiusTo, radiusFrom, direction.length(), sides), material);
  m.position.addVectors(from, to).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(UP, direction.normalize());
  return m;
}

/** Gộp mọi lưới tĩnh cùng vật liệu thành một lưới (toạ độ cục bộ của group). */
export function mergeByMaterial(group) {
  group.updateMatrixWorld(true);
  const inverse = group.matrixWorld.clone().invert();
  const buckets = new Map();
  group.traverse((child) => {
    if (!child.isMesh) return;
    const geometry = child.geometry.index ? child.geometry.toNonIndexed() : child.geometry.clone();
    for (const name of Object.keys(geometry.attributes)) {
      if (name !== 'position' && name !== 'normal') geometry.deleteAttribute(name);
    }
    geometry.applyMatrix4(inverse.clone().multiply(child.matrixWorld));
    if (!buckets.has(child.material)) buckets.set(child.material, []);
    buckets.get(child.material).push(geometry);
  });
  const result = new THREE.Group();
  result.position.copy(group.position);
  result.quaternion.copy(group.quaternion);
  result.scale.copy(group.scale);
  for (const [material, list] of buckets) {
    result.add(mesh(mergeGeometries(list), material));
    list.forEach((g) => g.dispose());
  }
  return result;
}

/** Bộ sinh số ngẫu nhiên có hạt giống: mọi người thấy cùng một hòn đảo. */
export function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function glowTexture(inner, outer) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const g = canvas.getContext('2d');
  const gradient = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, inner);
  gradient.addColorStop(1, outer);
  g.fillStyle = gradient;
  g.fillRect(0, 0, 64, 64);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function signMesh(text) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const g = canvas.getContext('2d');
  g.fillStyle = '#fff3d6';
  g.fillRect(0, 0, 512, 128);
  g.strokeStyle = '#a86f43';
  g.lineWidth = 14;
  g.strokeRect(7, 7, 498, 114);
  g.fillStyle = '#c2493f';
  g.font = '800 62px "Baloo 2", Nunito, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 256, 68);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.55), new THREE.MeshLambertMaterial({ map: texture }));
}

/** Biển gỗ trên cọc, đọc được từ cả hai mặt. */
export function signPost(text, x, z, yaw, colliders) {
  const group = new THREE.Group();
  const y = terrainHeight(x, z);
  group.position.set(x, y, z);
  group.rotation.y = yaw;
  group.add(mesh(new THREE.CylinderGeometry(0.08, 0.09, 1.35, 8), mat('#8a5a35'), 0, 0.6, 0));
  group.add(mesh(new THREE.BoxGeometry(1.68, 0.46, 0.1), mat('#a86f43'), 0, 1.42, 0));
  for (const side of [1, -1]) {
    const face = signMesh(text);
    face.scale.setScalar(0.74);
    face.position.set(0, 1.42, side * 0.056);
    face.rotation.y = side > 0 ? 0 : Math.PI;
    group.add(face);
  }
  colliders.push({ x, z, r: 0.14 });
  return group;
}
