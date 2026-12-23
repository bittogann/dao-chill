// Cài đặt của người chơi: lưu trong trình duyệt (không gửi lên máy chủ).
const KEY = 'dao-chill-settings';
const DEFAULTS = { quality: 'auto', saver: false, saverAuto: false, publicChat: true, tutorialDone: false };

export const LEVELS = ['high', 'medium', 'low'];
// ratio: trần độ phân giải (so với màn hình), shadow: cỡ bản đồ bóng (0 = không đổ bóng)
export const GRAPHICS = Object.freeze({
  high: { ratio: 2, shadow: 2048 },
  medium: { ratio: 1.4, shadow: 1024 },
  low: { ratio: 1, shadow: 0 },
});

export function loadSettings() {
  let raw = {};
  try { raw = JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { /* dùng mặc định */ }
  const settings = { ...DEFAULTS };
  if (raw.quality === 'auto' || LEVELS.includes(raw.quality)) settings.quality = raw.quality;
  for (const key of ['saver', 'saverAuto', 'publicChat', 'tutorialDone']) if (typeof raw[key] === 'boolean') settings[key] = raw[key];
  return settings;
}

export function saveSettings(settings) {
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* chế độ riêng tư */ }
}

/** Đoán mức đồ họa ban đầu theo cấu hình máy; sau đó tự hạ tiếp nếu thấy giật. */
export function startLevel() {
  const memory = navigator.deviceMemory ?? 8;
  const cores = navigator.hardwareConcurrency ?? 8;
  const small = Math.min(window.innerWidth, window.innerHeight) < 700;
  if (memory <= 2 || cores <= 2) return 'low';
  if (memory <= 4 || cores <= 4 || (small && window.devicePixelRatio >= 3)) return 'medium';
  return 'high';
}
