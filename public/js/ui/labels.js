// Tên và bong bóng chat: tính tọa độ 3D -> 2D mỗi khung hình, sau khi camera đã cập nhật.
import * as THREE from 'three';
import { CHAT } from '../../../shared/config.js';

export function createLabels(container) {
  const items = new Map();
  const point = new THREE.Vector3();

  function remove(id) {
    const item = items.get(id);
    if (!item) return;
    item.timers.forEach(clearTimeout);
    item.anchor.remove();
    items.delete(id);
  }

  return {
    add(id, character, nickname, isSelf, admin = false) {
      remove(id);
      const anchor = document.createElement('div');
      anchor.className = isSelf ? 'anchor self' : 'anchor';
      const name = document.createElement('span');
      name.className = admin ? 'name admin' : 'name';
      name.textContent = admin ? `🛡️ ${nickname}` : nickname;
      anchor.append(name);
      container.append(anchor);
      items.set(id, { anchor, name, character, bubble: null, timers: [] });
    },
    /** Bật/tắt huy hiệu quản trị bên cạnh tên. */
    setAdmin(id, nickname, admin) {
      const item = items.get(id);
      if (!item) return;
      item.name.className = admin ? 'name admin' : 'name';
      item.name.textContent = admin ? `🛡️ ${nickname}` : nickname;
    },
    remove,
    clear() { [...items.keys()].forEach(remove); },
    say(id, text, ms = CHAT.BUBBLE_MS, variant = '', playerText = '') {
      const item = items.get(id);
      if (!item) return;
      item.timers.forEach(clearTimeout);
      item.bubble?.remove();
      const bubble = document.createElement('div');
      bubble.className = variant ? `bubble ${variant}` : 'bubble';
      bubble.textContent = text;
      if (playerText) { // Chữ người chơi gõ: giữ nguyên emoji của họ
        const raw = document.createElement('span');
        raw.dataset.raw = '1';
        raw.textContent = playerText;
        bubble.append(raw);
      }
      item.anchor.prepend(bubble);
      item.bubble = bubble;
      item.timers = [
        setTimeout(() => bubble.classList.add('out'), ms - 600),
        setTimeout(() => { bubble.remove(); item.bubble = null; }, ms),
      ];
    },
    update(camera) {
      const width = container.clientWidth;
      const height = container.clientHeight;
      camera.updateMatrixWorld();
      for (const { anchor, character } of items.values()) {
        character.headTop(point);
        const distance = camera.position.distanceTo(point);
        point.project(camera);
        const visible = point.z < 1 && distance < 55 && Math.abs(point.x) < 1.4 && Math.abs(point.y) < 1.6;
        anchor.style.display = visible ? '' : 'none';
        if (!visible) continue;
        const x = (point.x * 0.5 + 0.5) * width;
        const y = (-point.y * 0.5 + 0.5) * height;
        const scale = THREE.MathUtils.clamp(8.5 / distance, 0.68, 1.1);
        anchor.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -100%) scale(${scale})`;
        anchor.style.zIndex = String(1000 - Math.round(distance * 10));
      }
    },
  };
}
