// Bàn phím, joystick ảo, kéo/vuốt xoay camera, cuộn/chụm để zoom.
const MOVE_KEYS = {
  KeyW: [0, 1], ArrowUp: [0, 1], KeyS: [0, -1], ArrowDown: [0, -1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0],
};

export function createInput({ canvas, joystick, knob, camera, isPlaying, onJump, onEmoteKey, onChatKey, onAction, onBag, onEscape, onHold, onBuddy, onAnswer }) {
  const held = new Set();
  const stick = { x: 0, y: 0, pointer: null };

  const markTouch = () => document.body.classList.add('touch');
  if (window.matchMedia('(pointer: coarse)').matches) markTouch();
  window.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') markTouch(); }, true);

  window.addEventListener('keydown', (e) => {
    if (!isPlaying() || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target instanceof HTMLInputElement) return;
    if (e.code === 'Space' || e.code === 'KeyE') onHold(e.code, true); // Giữ để kéo cá
    if (e.code === 'Enter' && !(e.target instanceof HTMLButtonElement)) {
      e.preventDefault();
      onChatKey();
    } else if (e.code === 'Space' && !(e.target instanceof HTMLButtonElement)) {
      e.preventDefault();
      if (!e.repeat) onJump();
    } else if (e.code === 'KeyE') {
      if (!e.repeat) onAction();
    } else if (e.code === 'KeyF') {
      if (!e.repeat) onBuddy();
    } else if (e.code === 'KeyY' || e.code === 'KeyN') {
      if (!e.repeat) onAnswer(e.code === 'KeyY');
    } else if (e.code === 'KeyB') {
      if (!e.repeat) onBag();
    } else if (e.code === 'Escape') {
      onEscape();
    } else if (/^Digit[1-4]$/.test(e.code)) {
      if (!e.repeat) onEmoteKey(Number(e.code.slice(5)) - 1);
    } else if (MOVE_KEYS[e.code] || e.code.startsWith('Shift')) {
      e.preventDefault();
      held.add(e.code);
    }
  });
  window.addEventListener('keyup', (e) => {
    held.delete(e.code);
    if (e.code === 'Space' || e.code === 'KeyE') onHold(e.code, false);
  });
  window.addEventListener('blur', () => { held.clear(); onHold(null, false); });
  window.addEventListener('focusin', (e) => { if (e.target instanceof HTMLInputElement) held.clear(); });

  // Joystick ảo
  function moveStick(e) {
    const rect = joystick.getBoundingClientRect();
    const radius = 52;
    let dx = e.clientX - (rect.left + rect.width / 2);
    let dy = e.clientY - (rect.top + rect.height / 2);
    const length = Math.hypot(dx, dy);
    if (length > radius) { dx *= radius / length; dy *= radius / length; }
    stick.x = dx / radius;
    stick.y = -dy / radius;
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
  }
  function releaseStick(e) {
    if (e && e.pointerId !== stick.pointer) return;
    stick.pointer = null;
    stick.x = 0;
    stick.y = 0;
    knob.style.transform = '';
  }
  joystick.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    stick.pointer = e.pointerId;
    joystick.setPointerCapture(e.pointerId);
    moveStick(e);
  });
  joystick.addEventListener('pointermove', (e) => { if (e.pointerId === stick.pointer) moveStick(e); });
  joystick.addEventListener('pointerup', releaseStick);
  joystick.addEventListener('pointercancel', releaseStick);
  joystick.addEventListener('lostpointercapture', releaseStick);

  // Camera: một ngón/chuột để xoay, hai ngón để zoom
  const pointers = new Map();
  let pinch = 0;
  const pinchDistance = () => {
    const [a, b] = [...pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) pinch = pinchDistance();
  });
  canvas.addEventListener('pointermove', (e) => {
    const last = pointers.get(e.pointerId);
    if (!last || !isPlaying()) return;
    const dx = e.clientX - last.x;
    const dy = e.clientY - last.y;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) {
      camera.rotate(-dx * 0.0062, dy * 0.0045);
    } else if (pointers.size === 2) {
      const now = pinchDistance();
      if (pinch > 0 && now > 0) camera.zoom(pinch / now);
      pinch = now;
    }
  });
  const lift = (e) => { pointers.delete(e.pointerId); pinch = 0; };
  canvas.addEventListener('pointerup', lift);
  canvas.addEventListener('pointercancel', lift);
  canvas.addEventListener('lostpointercapture', lift);
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (isPlaying()) camera.zoom(Math.exp(e.deltaY * 0.0012));
  }, { passive: false });

  return {
    /** Hướng di chuyển theo màn hình: x sang phải, y tiến lên, độ lớn 0..1. */
    read() {
      let x = stick.x;
      let y = stick.y;
      let run = Math.hypot(x, y) > 0.82;
      for (const code of held) {
        const dir = MOVE_KEYS[code];
        if (dir) { x += dir[0]; y += dir[1]; }
      }
      if (held.has('ShiftLeft') || held.has('ShiftRight')) run = true;
      const length = Math.hypot(x, y);
      if (length < 0.15) return { x: 0, y: 0, run: false, moving: false };
      return { x: x / length, y: y / length, run, moving: true };
    },
    reset() { held.clear(); releaseStick(); pointers.clear(); },
  };
}
