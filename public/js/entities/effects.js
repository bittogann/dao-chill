// Bụi cát dưới chân và tim bay trên đầu, dùng pool để không tạo rác bộ nhớ.
import * as THREE from 'three';

function heartTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const g = canvas.getContext('2d');
  g.beginPath();
  g.moveTo(32, 55);
  g.bezierCurveTo(2, 35, 8, 9, 21, 10);
  g.bezierCurveTo(28, 10, 32, 16, 32, 21);
  g.bezierCurveTo(32, 16, 36, 10, 43, 10);
  g.bezierCurveTo(56, 9, 62, 35, 32, 55);
  g.fillStyle = '#ff5d8f';
  g.fill();
  g.lineWidth = 4;
  g.strokeStyle = '#fff';
  g.stroke();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function createEffects(scene) {
  const grain = new THREE.IcosahedronGeometry(0.085, 0);
  const dust = Array.from({ length: 70 }, () => {
    const m = new THREE.Mesh(grain, new THREE.MeshLambertMaterial({ color: '#f2dcb2', transparent: true, depthWrite: false }));
    m.visible = false;
    scene.add(m);
    return { m, life: 0, velocity: new THREE.Vector3() };
  });
  const map = heartTexture();
  const hearts = Array.from({ length: 40 }, () => {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false }));
    sprite.visible = false;
    scene.add(sprite);
    return { m: sprite, life: 0, phase: 0 };
  });
  let nextDust = 0;
  let nextHeart = 0;

  return {
    puff(position, strength = 1, color = '#f2dcb2') {
      const p = dust[nextDust];
      nextDust = (nextDust + 1) % dust.length;
      p.life = 1;
      p.m.material.color.set(color);
      p.m.visible = true;
      p.m.position.set(position.x + (Math.random() - 0.5) * 0.35, position.y + 0.07, position.z + (Math.random() - 0.5) * 0.35);
      p.velocity.set((Math.random() - 0.5) * 0.7, 0.45 + Math.random() * 0.6, (Math.random() - 0.5) * 0.7).multiplyScalar(strength);
    },
    heart(position) {
      const h = hearts[nextHeart];
      nextHeart = (nextHeart + 1) % hearts.length;
      h.life = 1;
      h.phase = Math.random() * 6;
      h.m.visible = true;
      h.m.position.set(position.x + (Math.random() - 0.5) * 0.6, position.y + 1.85, position.z + (Math.random() - 0.5) * 0.4);
    },
    update(dt) {
      for (const p of dust) {
        if (p.life <= 0) continue;
        p.life -= dt * 2;
        p.m.position.addScaledVector(p.velocity, dt);
        p.velocity.y -= dt * 1.3;
        p.m.scale.setScalar(0.5 + (1 - p.life) * 1.1);
        p.m.material.opacity = Math.max(0, p.life) * 0.75;
        p.m.visible = p.life > 0;
      }
      for (const h of hearts) {
        if (h.life <= 0) continue;
        h.life -= dt * 0.6;
        h.m.position.y += dt * 0.85;
        h.m.position.x += Math.sin(h.life * 9 + h.phase) * dt * 0.3;
        h.m.scale.setScalar(0.34 * Math.min(1, (1 - h.life) * 6));
        h.m.material.opacity = Math.min(1, h.life * 2.2);
        h.m.visible = h.life > 0;
      }
    },
    clear() {
      for (const p of [...dust, ...hearts]) { p.life = 0; p.m.visible = false; }
    },
  };
}
