// Chế độ chụp ảnh: tạo dáng, chọn góc máy, bầu trời, bộ lọc, khung rồi lưu ảnh PNG về máy.
// Ảnh chỉ được ghép ngay trên máy người chơi: không gửi lên máy chủ, không có tên người chơi trong ảnh.
import { EMOTES } from '../../shared/config.js';
import { MOODS } from './world/environment.js';
import { drawIcon, preloadIcons } from './ui/icons.js';

preloadIcons(['palm']); // Dấu nhỏ ở góc ảnh

const $ = (id) => document.getElementById(id);

/** Bộ lọc dùng cú pháp CSS filter để xem trước và chụp ra giống nhau. */
export const FILTERS = [
  { id: 'none', label: 'Gốc', css: '' },
  { id: 'warm', label: 'Ấm', css: 'sepia(.22) saturate(1.25) contrast(1.05) brightness(1.04)' },
  { id: 'cool', label: 'Mát', css: 'saturate(1.12) hue-rotate(-10deg) contrast(1.04) brightness(1.04)' },
  { id: 'vivid', label: 'Rực rỡ', css: 'saturate(1.5) contrast(1.1)' },
  { id: 'dream', label: 'Mơ', css: 'brightness(1.08) contrast(.92) saturate(1.2) sepia(.12)' },
  { id: 'retro', label: 'Cổ điển', css: 'sepia(.55) contrast(.95) brightness(1.05) saturate(.9)' },
  { id: 'bw', label: 'Đen trắng', css: 'grayscale(1) contrast(1.15)' },
];

export const FRAMES = [
  { id: 'none', label: 'Không khung' },
  { id: 'border', label: 'Viền trắng' },
  { id: 'polaroid', label: 'Polaroid' },
  { id: 'film', label: 'Phim' },
  { id: 'vignette', label: 'Mờ viền' },
];

export const SHOTS = [
  { id: 'selfie', label: 'Tự sướng' },
  { id: 'near', label: 'Gần' },
  { id: 'wide', label: 'Toàn cảnh' },
];

const FONT = "'Baloo 2', 'Nunito', system-ui, -apple-system, 'Segoe UI', sans-serif";
const MAX_SIDE = 3000; // Giới hạn cạnh dài của ảnh để máy yếu không bị đơ

const pad = (n) => String(n).padStart(2, '0');
const stamp = (d = new Date()) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
const fileStamp = (d = new Date()) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;

/** Vẽ khung và dấu "Đảo Chill" lên ctx kích thước W×H (xem trước và ảnh chụp dùng chung hàm này). */
export function drawFrame(ctx, W, H, frame, date = new Date()) {
  const u = Math.min(W, H);
  ctx.save();
  ctx.clearRect(0, 0, W, H);
  let markX = W - u * 0.03;
  let markY = H - u * 0.03;
  let markColor = 'rgba(255,255,255,.92)';
  let shadow = true;
  let size = Math.max(11, u * 0.034);
  if (frame === 'border') {
    const b = u * 0.028;
    ctx.fillStyle = '#fffdf6';
    ctx.fillRect(0, 0, W, b); ctx.fillRect(0, H - b, W, b); ctx.fillRect(0, 0, b, H); ctx.fillRect(W - b, 0, b, H);
    markX = W - b - u * 0.025; markY = H - b - u * 0.022;
  } else if (frame === 'polaroid') {
    const side = u * 0.05;
    const bottom = u * 0.2;
    ctx.fillStyle = '#fffdf6';
    ctx.fillRect(0, 0, W, side); ctx.fillRect(0, 0, side, H); ctx.fillRect(W - side, 0, side, H); ctx.fillRect(0, H - bottom, W, bottom);
    ctx.fillStyle = '#4a3b2a';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.font = `800 ${Math.round(u * 0.06)}px ${FONT}`;
    ctx.fillText('Đảo Chill', W / 2, H - bottom * 0.62);
    ctx.font = `600 ${Math.round(u * 0.033)}px ${FONT}`;
    ctx.fillStyle = '#8a7a64';
    ctx.fillText(stamp(date), W / 2, H - bottom * 0.28);
    ctx.restore();
    return;
  } else if (frame === 'film') {
    const bar = u * 0.1;
    ctx.fillStyle = '#16120e';
    ctx.fillRect(0, 0, W, bar); ctx.fillRect(0, H - bar, W, bar);
    ctx.fillStyle = '#efe2c4';
    const hole = bar * 0.34;
    const gap = hole * 2.1;
    for (let x = gap / 2; x < W; x += gap) {
      ctx.beginPath(); ctx.roundRect(x, bar * 0.18, hole, hole * 0.8, hole * 0.2); ctx.fill();
      ctx.beginPath(); ctx.roundRect(x, H - bar * 0.18 - hole * 0.8, hole, hole * 0.8, hole * 0.2); ctx.fill();
    }
    ctx.fillStyle = '#ff9d2e';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.font = `700 ${Math.round(u * 0.035)}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.fillText(`ĐẢO CHILL  ${stamp(date)}`, u * 0.04, H - bar * 0.5);
    ctx.restore();
    return;
  } else if (frame === 'vignette') {
    const g = ctx.createRadialGradient(W / 2, H / 2, u * 0.38, W / 2, H / 2, Math.hypot(W, H) * 0.55);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(20,12,30,.55)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }
  // Dấu nhỏ ở góc dưới: giúp người xem biết ảnh chụp từ game nào
  ctx.textAlign = 'right';
  ctx.textBaseline = 'bottom';
  ctx.font = `800 ${Math.round(size)}px ${FONT}`;
  if (frame === 'border') { markColor = '#8a7a64'; shadow = false; }
  if (shadow) { ctx.shadowColor = 'rgba(0,40,60,.55)'; ctx.shadowBlur = size * 0.3; ctx.shadowOffsetY = size * 0.06; }
  ctx.fillStyle = markColor;
  const label = 'Đảo Chill';
  ctx.fillText(label, markX, markY);
  const iconPx = size * 1.25;
  drawIcon(ctx, 'palm', markX - ctx.measureText(label).width - iconPx * 0.65, markY - size * 0.45, iconPx);
  ctx.restore();
}

/** Bản tự cài đặt của vài hàm CSS filter, dùng khi trình duyệt (Safari cũ) chưa hỗ trợ ctx.filter. */
export function applyFilterPixels(data, css) {
  const steps = [...css.matchAll(/([a-z-]+)\(([-\d.]+)(deg)?\)/g)].map((m) => [m[1], parseFloat(m[2])]);
  const matrixOf = (name, v) => {
    if (name === 'sepia') {
      const s = 1 - Math.min(1, v);
      return [0.393 + 0.607 * s, 0.769 - 0.769 * s, 0.189 - 0.189 * s, 0.349 - 0.349 * s, 0.686 + 0.314 * s, 0.168 - 0.168 * s, 0.272 - 0.272 * s, 0.534 - 0.534 * s, 0.131 + 0.869 * s];
    }
    if (name === 'grayscale') {
      const s = 1 - Math.min(1, v);
      return [0.2126 + 0.7874 * s, 0.7152 - 0.7152 * s, 0.0722 - 0.0722 * s, 0.2126 - 0.2126 * s, 0.7152 + 0.2848 * s, 0.0722 - 0.0722 * s, 0.2126 - 0.2126 * s, 0.7152 - 0.7152 * s, 0.0722 + 0.9278 * s];
    }
    if (name === 'saturate') {
      return [0.213 + 0.787 * v, 0.715 - 0.715 * v, 0.072 - 0.072 * v, 0.213 - 0.213 * v, 0.715 + 0.285 * v, 0.072 - 0.072 * v, 0.213 - 0.213 * v, 0.715 - 0.715 * v, 0.072 + 0.928 * v];
    }
    if (name === 'hue-rotate') {
      const a = (v * Math.PI) / 180;
      const c = Math.cos(a);
      const s = Math.sin(a);
      return [0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928, 0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.140, 0.072 - c * 0.072 - s * 0.283, 0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072];
    }
    return null;
  };
  for (let i = 0; i < data.length; i += 4) {
    let r = data[i] / 255;
    let g = data[i + 1] / 255;
    let b = data[i + 2] / 255;
    for (const [name, v] of steps) {
      if (name === 'brightness') { r *= v; g *= v; b *= v; } else if (name === 'contrast') {
        r = (r - 0.5) * v + 0.5; g = (g - 0.5) * v + 0.5; b = (b - 0.5) * v + 0.5;
      } else {
        const m = matrixOf(name, v);
        if (!m) continue;
        const nr = m[0] * r + m[1] * g + m[2] * b;
        const ng = m[3] * r + m[4] * g + m[5] * b;
        const nb = m[6] * r + m[7] * g + m[8] * b;
        r = nr; g = ng; b = nb;
      }
      r = Math.min(1, Math.max(0, r)); g = Math.min(1, Math.max(0, g)); b = Math.min(1, Math.max(0, b));
    }
    data[i] = r * 255; data[i + 1] = g * 255; data[i + 2] = b * 255;
  }
}

function filterSupported(ctx) {
  try { ctx.filter = 'grayscale(1)'; const ok = ctx.filter === 'grayscale(1)'; ctx.filter = 'none'; return ok; } catch { return false; }
}

const toBlob = (canvas) => new Promise((resolve) => {
  try { canvas.toBlob((blob) => resolve(blob), 'image/png'); } catch { resolve(null); }
});

export function createPhoto({ renderer, scene, camera, rig, environment, canvas, getFacing, onPose, onChange, hud, audio, canStart }) {
  const state = { on: false, pose: null, shot: 'near', mood: 'auto', filter: 'none', frame: 'none', tab: 'pose', lift: 0, lastUrl: null, lastBlob: null, busy: false };
  const app = $('app');
  const overlay = $('photo-overlay');
  const optionsEl = $('photo-options');
  const tabsEl = $('photo-tabs');
  const result = $('photo-result');
  const shutter = $('photo-shutter');

  const poses = [{ id: null, label: 'Đứng yên', icon: '🧍' }, ...Object.entries(EMOTES).filter(([, e]) => !e.pair).map(([id, e]) => ({ id, label: e.label, icon: e.icon }))];
  const moods = [
    { id: 'auto', label: 'Theo giờ đảo', icon: '🕒' },
    ...Object.entries(MOODS).map(([id, m]) => ({ id, label: m.label, icon: { day: '☀️', dawn: '🌅', sunset: '🌇', night: '🌙' }[id] })),
    { id: 'cloudy', label: 'Nhiều mây', icon: '☁️' },
    { id: 'rain', label: 'Mưa', icon: '🌧️' },
  ];
  const TABS = [
    { id: 'pose', icon: '🧍', label: 'Dáng', items: poses, key: 'pose' },
    { id: 'shot', icon: '🎥', label: 'Góc máy', items: SHOTS, key: 'shot' },
    { id: 'sky', icon: '🌤️', label: 'Bầu trời', items: moods, key: 'mood' },
    { id: 'filter', icon: '🎨', label: 'Bộ lọc', items: FILTERS, key: 'filter' },
    { id: 'frame', icon: '🖼️', label: 'Khung', items: FRAMES, key: 'frame' },
  ];

  function paintOverlay() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (overlay.width !== w || overlay.height !== h) { overlay.width = w; overlay.height = h; }
    drawFrame(overlay.getContext('2d'), w, h, state.frame);
  }

  function apply(key, value) {
    state[key] = value;
    if (key === 'pose') onPose(value);
    else if (key === 'shot') rig.frame(value, getFacing());
    else if (key === 'mood') environment.setMood(value);
    else if (key === 'filter') canvas.style.filter = FILTERS.find((f) => f.id === value)?.css || '';
    else if (key === 'frame') paintOverlay();
  }

  function renderOptions() {
    const tab = TABS.find((t) => t.id === state.tab);
    optionsEl.replaceChildren();
    for (const item of tab.items) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'chip';
      button.setAttribute('aria-pressed', String(state[tab.key] === item.id));
      if (item.icon) { const i = document.createElement('i'); i.textContent = item.icon; button.append(i); }
      button.append(document.createTextNode(item.label));
      button.addEventListener('click', () => { apply(tab.key, item.id); renderOptions(); });
      optionsEl.append(button);
    }
    if (tab.id === 'shot') {
      const wrap = document.createElement('label');
      wrap.className = 'lift';
      wrap.append(document.createTextNode('Cao / thấp'));
      const range = document.createElement('input');
      range.type = 'range'; range.min = '-0.3'; range.max = '1.2'; range.step = '0.05'; range.value = String(state.lift);
      range.setAttribute('aria-label', 'Độ cao điểm nhìn');
      range.addEventListener('input', () => { state.lift = Number(range.value); rig.setLift(state.lift); });
      wrap.append(range);
      optionsEl.append(wrap);
    }
    for (const button of tabsEl.children) button.setAttribute('aria-selected', String(button.dataset.tab === state.tab));
  }

  for (const tab of TABS) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.tab = tab.id;
    button.setAttribute('role', 'tab');
    button.innerHTML = `<i>${tab.icon}</i><span>${tab.label}</span>`;
    button.addEventListener('click', () => { state.tab = tab.id; renderOptions(); });
    tabsEl.append(button);
  }

  function closeResult() {
    result.hidden = true;
    if (state.lastUrl) URL.revokeObjectURL(state.lastUrl);
    state.lastUrl = null;
    state.lastBlob = null;
    $('photo-img').removeAttribute('src');
  }

  function enter() {
    if (state.on) return;
    if (!canStart()) { hud.toast('Hãy xong việc đang làm rồi chụp ảnh nhé.'); return; }
    state.on = true;
    app.classList.add('photo-on');
    $('photo').hidden = false;
    rig.setFree(true);
    rig.setLift(state.lift);
    rig.frame(state.shot, getFacing());
    environment.setMood(state.mood);
    canvas.style.filter = FILTERS.find((f) => f.id === state.filter)?.css || '';
    paintOverlay();
    renderOptions();
    onChange(true);
  }

  function exit() {
    if (!state.on) return;
    closeResult();
    state.on = false;
    app.classList.remove('photo-on');
    $('photo').hidden = true;
    rig.setFree(false);
    environment.setMood(null);
    canvas.style.filter = '';
    state.pose = null;
    onChange(false);
  }

  /** Dựng lại khung hình hiện tại ở độ phân giải cao hơn một chút rồi ghép bộ lọc + khung. */
  async function capture() {
    if (!state.on || state.busy) return;
    state.busy = true;
    try {
      const prevRatio = renderer.getPixelRatio();
      const cssW = window.innerWidth;
      const cssH = window.innerHeight;
      let ratio = Math.max(prevRatio, Math.min(2, window.devicePixelRatio || 1));
      ratio = Math.min(ratio, MAX_SIDE / Math.max(cssW, cssH));
      if (ratio !== prevRatio) renderer.setPixelRatio(ratio);
      renderer.render(scene, camera);
      // Phải vẽ ra ngay trong cùng một tác vụ: bộ đệm WebGL bị xóa sau khi hiển thị.
      const out = document.createElement('canvas');
      out.width = canvas.width;
      out.height = canvas.height;
      const ctx = out.getContext('2d');
      const css = FILTERS.find((f) => f.id === state.filter)?.css ?? '';
      if (css && filterSupported(ctx)) {
        ctx.filter = css;
        ctx.drawImage(canvas, 0, 0);
        ctx.filter = 'none';
      } else {
        ctx.drawImage(canvas, 0, 0);
        if (css) {
          const image = ctx.getImageData(0, 0, out.width, out.height);
          applyFilterPixels(image.data, css);
          ctx.putImageData(image, 0, 0);
        }
      }
      if (ratio !== prevRatio) renderer.setPixelRatio(prevRatio);
      const layer = document.createElement('canvas');
      layer.width = out.width;
      layer.height = out.height;
      drawFrame(layer.getContext('2d'), layer.width, layer.height, state.frame);
      ctx.drawImage(layer, 0, 0);
      const blob = await toBlob(out);
      if (!blob) { hud.toast('Máy chưa lưu được ảnh. Thử giảm đồ họa trong Cài đặt nhé.'); return; }
      showResult(blob, out.width, out.height);
    } catch {
      hud.toast('Chụp chưa được, thử lại nhé.');
    } finally {
      state.busy = false;
    }
  }

  function showResult(blob, w, h) {
    closeResult();
    state.lastBlob = blob;
    state.lastUrl = URL.createObjectURL(blob);
    $('photo-img').src = state.lastUrl;
    $('photo-meta').textContent = `${w}×${h} · PNG · chỉ lưu trên máy bạn. Nếu nút Lưu không tải được, nhấn giữ (hoặc chuột phải) vào ảnh để lưu.`;
    $('photo-share').hidden = !canShare(blob);
    result.hidden = false;
    const flash = $('photo-flash');
    flash.classList.remove('go');
    void flash.offsetWidth;
    flash.classList.add('go');
    audio?.sfx('shutter');
    $('photo-save').focus({ preventScroll: true });
  }

  const fileOf = (blob) => new File([blob], `dao-chill-${fileStamp()}.png`, { type: 'image/png' });
  function canShare(blob) {
    try { return Boolean(navigator.canShare?.({ files: [fileOf(blob)] })); } catch { return false; }
  }

  function save() {
    if (!state.lastBlob) return;
    const link = document.createElement('a');
    link.href = state.lastUrl;
    link.download = `dao-chill-${fileStamp()}.png`;
    document.body.append(link);
    link.click();
    link.remove();
    hud.toast('Đã lưu ảnh về máy!');
  }

  async function share() {
    if (!state.lastBlob) return;
    try {
      await navigator.share({ files: [fileOf(state.lastBlob)], title: 'Đảo Chill', text: 'Mình đang chơi Đảo Chill 🌴' });
    } catch (error) {
      if (error?.name !== 'AbortError') save();
    }
  }

  $('photo-open').addEventListener('click', () => (state.on ? exit() : enter()));
  $('photo-exit').addEventListener('click', exit);
  shutter.addEventListener('click', capture);
  $('photo-save').addEventListener('click', save);
  $('photo-share').addEventListener('click', share);
  $('photo-again').addEventListener('click', closeResult);
  window.addEventListener('resize', () => { if (state.on) paintOverlay(); });
  window.addEventListener('keydown', (e) => {
    if (!state.on) return;
    if (e.key === 'Escape') { if (!result.hidden) closeResult(); else exit(); }
    else if ((e.key === ' ' || e.key === 'Enter') && result.hidden && document.activeElement === document.body) { e.preventDefault(); capture(); }
  });

  return {
    get active() { return state.on; },
    enter,
    exit,
    capture,
    /** Dùng cho kiểm thử: đổi tuỳ chọn mà không cần bấm. */
    set(key, value) { apply(key, value); renderOptions(); },
    state,
  };
}
