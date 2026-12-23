// Mưa: các vệt nước rơi quanh camera. Chỉ vẽ khi trời mưa; số vệt giảm theo mức đồ họa.
import * as THREE from 'three';

const MAX = 900;
const BOX = { x: 34, y: 22, z: 34 };

export function createRain(scene) {
  const positions = new Float32Array(MAX * 6);
  const drops = Array.from({ length: MAX }, () => ({ x: (Math.random() - 0.5) * BOX.x, y: Math.random() * BOX.y - 6, z: (Math.random() - 0.5) * BOX.z, v: 16 + Math.random() * 7 }));
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const material = new THREE.LineBasicMaterial({ color: '#d6ecff', transparent: true, opacity: 0, depthWrite: false, fog: false });
  const lines = new THREE.LineSegments(geometry, material);
  lines.frustumCulled = false;
  lines.renderOrder = 5;
  lines.visible = false;
  scene.add(lines);
  let budget = MAX;

  return {
    /** Số vệt tối đa theo đồ họa (0 = tắt hẳn). */
    setBudget(n) { budget = Math.max(0, Math.min(MAX, n)); },
    /** @param {number} rain 0..1 */
    update(dt, camera, rain) {
      const on = rain > 0.03 && budget > 0;
      lines.visible = on;
      if (!on) return;
      material.opacity = Math.min(0.7, 0.2 + rain * 0.5);
      const count = Math.floor(budget * Math.min(1, 0.25 + rain * 0.75));
      geometry.setDrawRange(0, count * 2);
      lines.position.set(camera.position.x, camera.position.y, camera.position.z);
      for (let i = 0; i < count; i += 1) {
        const d = drops[i];
        d.y -= d.v * dt;
        d.x -= 2.2 * dt; // Hơi xiên theo gió
        if (d.y < -8) { d.y = BOX.y - 8; d.x = (Math.random() - 0.5) * BOX.x; d.z = (Math.random() - 0.5) * BOX.z; }
        if (d.x < -BOX.x / 2) d.x += BOX.x;
        const o = i * 6;
        positions[o] = d.x; positions[o + 1] = d.y; positions[o + 2] = d.z;
        positions[o + 3] = d.x + 0.12; positions[o + 4] = d.y + 0.9; positions[o + 5] = d.z;
      }
      geometry.attributes.position.needsUpdate = true;
    },
  };
}
