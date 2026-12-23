// Trò chơi nhỏ "Hứng dừa" vẽ trên canvas 2D phủ lên màn hình. Máy chủ cấp hạt giống và nhận điểm; ở đây chỉ chơi và vẽ.
import { caught, GAME, ITEMS, makeRound } from '../../shared/minigame.js';
import { drawIcon, iconNameOf, preloadIcons } from './ui/icons.js';

const $ = (id) => document.getElementById(id);

export function createMinigame({ net, hud, audio, onChange, onProfile, canStart }) {
  const app = $('app');
  const root = $('game');
  const canvas = $('game-canvas');
  const ctx = canvas.getContext('2d');
  const panel = $('game-result');
  const state = { on: false, phase: 'idle', round: [], resolved: new Set(), score: 0, basketX: 0.5, target: 0.5, startedAt: 0, floaters: [], keys: new Set(), raf: 0, left: 0, rewarded: true, last: 0 };

  const size = () => {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    return { w, h };
  };

  preloadIcons(['palm', 'basket', ...Object.values(ITEMS).map((i) => iconNameOf(i.icon))]);

  function stopLoop() { cancelAnimationFrame(state.raf); state.raf = 0; }

  function close() {
    stopLoop();
    state.on = false;
    state.phase = 'idle';
    root.hidden = true;
    panel.hidden = true;
    app.classList.remove('game-on');
    onChange?.(false);
  }

  async function start() {
    if (state.on) return;
    if (!canStart()) { hud.toast('Hãy xong việc đang làm rồi chơi nhé.'); return; }
    const info = await net.gameStart();
    if (!info.ok) { hud.toast(info.error); return; }
    state.on = true;
    state.phase = 'countdown';
    state.round = makeRound(info.seed);
    state.resolved = new Set();
    state.score = 0;
    state.floaters = [];
    state.left = info.left;
    state.rewarded = info.rewarded;
    state.basketX = 0.5;
    state.target = 0.5;
    state.startedAt = performance.now() + 3000; // Đếm ngược 3 giây
    state.last = performance.now();
    panel.hidden = true;
    root.hidden = false;
    app.classList.add('game-on');
    onChange?.(true);
    size();
    state.raf = requestAnimationFrame(frame);
  }

  function floater(text, x, y, color) { state.floaters.push({ text, x, y, color, born: performance.now() }); }

  function frame(now) {
    const { w, h } = { w: window.innerWidth, h: window.innerHeight };
    const dt = Math.min(0.05, (now - state.last) / 1000);
    state.last = now;
    const t = now - state.startedAt; // ms kể từ lúc bắt đầu thật
    const unit = Math.min(w, h * 0.8);
    const iconSize = Math.max(30, unit * 0.075);
    const basketY = h * 0.84;
    // Bàn phím: mũi tên hoặc A / D
    const dir = (state.keys.has('ArrowRight') || state.keys.has('KeyD') ? 1 : 0) - (state.keys.has('ArrowLeft') || state.keys.has('KeyA') ? 1 : 0);
    if (dir) state.target = Math.min(0.96, Math.max(0.04, state.target + dir * 1.1 * dt));
    state.basketX += (state.target - state.basketX) * Math.min(1, dt * 22);

    // Nền
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#8fd3ff'); sky.addColorStop(0.7, '#dff6ee'); sky.addColorStop(1, '#f6e7c1');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#f2dca8';
    ctx.fillRect(0, h * 0.9, w, h * 0.1);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `${iconSize * 2.2}px system-ui, "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
    drawIcon(ctx, 'palm', w * 0.08, h * 0.8, iconSize * 3);
    drawIcon(ctx, 'palm', w * 0.93, h * 0.82, iconSize * 3);

    if (state.phase === 'countdown' && t >= 0) { state.phase = 'play'; }
    if (state.phase === 'play') {
      ctx.font = `${iconSize}px system-ui, "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
      state.round.forEach((item, index) => {
        const since = t - item.at;
        if (since < 0) return;
        const progress = since / item.fall;
        if (progress > 1.35) return;
        const y = -iconSize + progress * (basketY - iconSize * 0.2 + iconSize);
        const x = item.x * w;
        if (progress >= 1 && !state.resolved.has(index)) {
          state.resolved.add(index);
          if (caught(item, state.basketX)) {
            const points = ITEMS[item.kind].points;
            state.score = Math.max(0, state.score + points);
            floater(points > 0 ? `+${points}` : `${points}`, x, basketY - iconSize, points > 0 ? '#1d8a3c' : '#c0392b');
            audio?.sfx(points < 0 ? 'thud' : points >= 3 ? 'catch' : 'pick');
          }
        }
        if (progress < 1 || !caught(item, state.basketX)) {
          ctx.globalAlpha = progress > 1 ? Math.max(0, 1 - (progress - 1) * 3) : 1;
          drawIcon(ctx, iconNameOf(ITEMS[item.kind].icon), x, y, iconSize * 1.25);
          ctx.globalAlpha = 1;
        }
      });
      if (t >= GAME.duration) { finish(); }
    }

    // Giỏ
    ctx.font = `${iconSize * 1.7}px system-ui, "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
    drawIcon(ctx, 'basket', state.basketX * w, basketY, iconSize * 2.1);

    // Chữ bay lên
    ctx.font = `800 ${iconSize * 0.7}px system-ui, sans-serif`;
    state.floaters = state.floaters.filter((f) => now - f.born < 700);
    for (const f of state.floaters) {
      const k = (now - f.born) / 700;
      ctx.globalAlpha = 1 - k;
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y - k * 50);
    }
    ctx.globalAlpha = 1;

    // Thông tin trên cùng
    $('game-score').textContent = String(state.score);
    const remaining = state.phase === 'countdown' ? GAME.duration : Math.max(0, GAME.duration - t);
    $('game-time').textContent = `${Math.ceil(remaining / 1000)}s`;
    if (state.phase === 'countdown') {
      ctx.fillStyle = 'rgba(31, 68, 87, .85)';
      ctx.font = `800 ${unit * 0.28}px system-ui, sans-serif`;
      ctx.fillText(String(Math.ceil(-t / 1000)), w / 2, h * 0.4);
      ctx.font = `800 ${unit * 0.05}px system-ui, sans-serif`;
      ctx.fillText('Kéo giỏ sang trái / phải để hứng!', w / 2, h * 0.55);
    }
    if (state.phase !== 'done') state.raf = requestAnimationFrame(frame);
  }

  async function finish() {
    state.phase = 'done';
    stopLoop();
    $('game-result-title').textContent = 'Hết giờ!';
    $('game-result-text').textContent = `Điểm của bạn: ${state.score}. Đang tính thưởng…`;
    $('game-again').hidden = true;
    panel.hidden = false;
    const result = await net.gameFinish(state.score);
    if (!result.ok) {
      $('game-result-text').textContent = `Điểm của bạn: ${state.score}. ${result.error ?? 'Chưa nhận được thưởng.'}`;
    } else {
      if (result.profile) onProfile?.(result.profile);
      const reward = result.reward > 0 ? `Thưởng: +${result.reward} 🐚.` : result.rewarded ? 'Lần này chưa có thưởng, thử lại nhé!' : 'Hôm nay bạn đã hết ván có thưởng, chơi cho vui thôi!';
      $('game-result-title').textContent = state.score >= result.best && state.score > 0 ? '🎉 Kỷ lục mới!' : 'Hết giờ!';
      $('game-result-text').textContent = `Điểm: ${state.score} · Kỷ lục: ${result.best}. ${reward} Còn ${result.left} ván có thưởng hôm nay.`;
      if (result.reward > 0) audio?.sfx('gift');
    }
    $('game-again').hidden = false;
  }

  const setTarget = (clientX) => { state.target = Math.min(0.96, Math.max(0.04, clientX / window.innerWidth)); };
  canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); setTarget(e.clientX); });
  canvas.addEventListener('pointermove', (e) => { if (e.buttons || e.pointerType === 'touch' || e.pointerType === 'mouse') setTarget(e.clientX); });
  window.addEventListener('keydown', (e) => {
    if (!state.on) return;
    if (['ArrowLeft', 'ArrowRight', 'KeyA', 'KeyD'].includes(e.code)) { state.keys.add(e.code); e.preventDefault(); }
    else if (e.code === 'Escape') close();
  });
  window.addEventListener('keyup', (e) => state.keys.delete(e.code));
  window.addEventListener('resize', () => { if (state.on) size(); });
  $('game-exit').addEventListener('click', close);
  $('game-done').addEventListener('click', close);
  $('game-again').addEventListener('click', () => { panel.hidden = true; state.on = false; stopLoop(); start(); });

  return { get active() { return state.on; }, start, exit: close };
}
