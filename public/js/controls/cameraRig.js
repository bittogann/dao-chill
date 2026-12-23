// Camera góc nhìn thứ ba kiểu spring-arm, làm mượt bằng hàm mũ (độc lập FPS).
import * as THREE from 'three';
import { groundHeight } from '../../../shared/world.js';

const damp = THREE.MathUtils.damp;
const LOBBY_SPOT = new THREE.Vector3(3.5, 0, 17.5);

export function createCameraRig(camera) {
  const goal = { yaw: 0, pitch: 0.34, distance: 8.5 };
  const now = { ...goal };
  const focus = new THREE.Vector3();
  const desired = new THREE.Vector3();
  const offset = { x: 0, y: 0 };
  let free = false; // Chế độ chụp ảnh: cho phép lại gần hơn và hạ thấp góc máy
  let photoLift = 0; // Độ cao điểm nhìn khi chụp ảnh
  LOBBY_SPOT.y = groundHeight(LOBBY_SPOT.x, LOBBY_SPOT.z);

  function place(target, yaw, pitch, distance) {
    camera.position.set(
      target.x + Math.sin(yaw) * Math.cos(pitch) * distance,
      target.y + Math.sin(pitch) * distance,
      target.z + Math.cos(yaw) * Math.cos(pitch) * distance,
    );
    const floor = Math.max(groundHeight(camera.position.x, camera.position.z), 0) + 0.45;
    if (camera.position.y < floor) camera.position.y = floor;
    camera.lookAt(target);
  }

  // Dịch khung hình để nhân vật không bị bảng Lobby che.
  function applyOffset(x, y, dt) {
    offset.x = damp(offset.x, x, 5, dt);
    offset.y = damp(offset.y, y, 5, dt);
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.setViewOffset(w, h, offset.x, offset.y, w, h);
  }

  return {
    lobbySpot: LOBBY_SPOT,
    get yaw() { return now.yaw; },
    rotate(dYaw, dPitch) {
      goal.yaw += dYaw;
      goal.pitch = THREE.MathUtils.clamp(goal.pitch + dPitch, free ? -0.12 : 0.02, 1.25);
    },
    zoom(factor) { goal.distance = THREE.MathUtils.clamp(goal.distance * factor, free ? 1.7 : 3.8, 22); },
    /** Chế độ chụp ảnh: bật/tắt camera tự do. Tắt thì kéo camera về giới hạn bình thường. */
    setFree(on) {
      free = on;
      if (!on) {
        photoLift = 0;
        goal.distance = THREE.MathUtils.clamp(goal.distance, 3.8, 22);
        goal.pitch = THREE.MathUtils.clamp(goal.pitch, 0.02, 1.25);
      }
    },
    /** Nâng/hạ điểm nhìn (0 đến 1.2 mét) khi chụp ảnh. */
    setLift(value) { photoLift = THREE.MathUtils.clamp(value, -0.3, 1.2); },
    /** Đặt máy ở phía trước mặt nhân vật (selfie) hoặc phía sau lưng. */
    frame(kind, facing) {
      if (kind === 'selfie') Object.assign(goal, { yaw: facing, pitch: 0.08, distance: 2.9 });
      else if (kind === 'wide') Object.assign(goal, { yaw: facing + Math.PI, pitch: 0.22, distance: 13 });
      else Object.assign(goal, { yaw: facing + Math.PI, pitch: 0.2, distance: 4.6 });
    },
    /** Xoay ra sau lưng, lệch một chút để thấy cả nhân vật lẫn phao câu. */
    frameFishing(facing) {
      const wanted = facing + Math.PI - 0.7;
      goal.yaw += Math.atan2(Math.sin(wanted - goal.yaw), Math.cos(wanted - goal.yaw));
      goal.pitch = 0.5;
      goal.distance = THREE.MathUtils.clamp(goal.distance, 9, 12);
    },
    snapBehind(position) {
      Object.assign(goal, { yaw: 0, pitch: 0.36, distance: 9 });
      Object.assign(now, { yaw: 0, pitch: 0.5, distance: 15 }); // Hạ dần xuống khi vừa cập bến
      focus.set(position.x, position.y + 1.2, position.z);
    },
    updateLobby(time, dt) {
      const yaw = Math.sin(time * 0.09) * 0.75;
      const portrait = window.innerHeight > window.innerWidth && window.innerWidth <= 760;
      const panel = document.querySelector('#lobby .panel');
      const panelW = panel?.offsetWidth ?? 0;
      const panelH = panel?.offsetHeight ?? 0;
      applyOffset(portrait ? 0 : panelW * 0.55, portrait ? panelH * 0.5 : 0, dt);
      desired.set(LOBBY_SPOT.x, LOBBY_SPOT.y + 1.15, LOBBY_SPOT.z);
      const distance = portrait ? 8.6 : 6.4;
      place(desired, yaw, 0.2, distance);
      return yaw;
    },
    /** @param {boolean} lift đẩy khung hình lên để bảng câu cá không che nhân vật (màn hình dọc). */
    update(dt, position, lift = false) {
      applyOffset(0, lift && window.innerHeight > window.innerWidth ? window.innerHeight * 0.17 : 0, dt);
      now.yaw = damp(now.yaw, goal.yaw, 16, dt);
      now.pitch = damp(now.pitch, goal.pitch, 10, dt);
      now.distance = damp(now.distance, goal.distance, 7, dt);
      desired.set(position.x, position.y + 1.2 + photoLift, position.z);
      focus.lerp(desired, 1 - Math.exp(-11 * dt));
      place(focus, now.yaw, now.pitch, now.distance);
    },
  };
}
