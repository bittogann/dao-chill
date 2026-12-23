// Giờ trên đảo và thời tiết. Không cần máy chủ lưu gì: tất cả suy ra từ đồng hồ, nên mọi người trên đảo thấy cùng một bầu trời.
// Một "ngày" trên đảo dài SKY.dayMs thật. Thời tiết đổi theo từng khoảng SKY.slotMs, mỗi khoảng có kết quả cố định theo số thứ tự.

export const SKY = Object.freeze({
  dayMs: 20 * 60_000,
  slotMs: 6 * 60_000,
  blendShare: 0.2, // Phần đầu mỗi khoảng dùng để chuyển dần từ thời tiết trước sang thời tiết mới
});

// [giờ, tên bầu trời]: nội suy giữa hai mốc liền kề
const KEYS = [[0, 'night'], [4.8, 'night'], [6.2, 'dawn'], [8, 'day'], [16.2, 'day'], [18, 'sunset'], [19.6, 'night'], [24, 'night']];

export const PHASES = Object.freeze({ dawn: 'Bình minh', day: 'Ban ngày', sunset: 'Hoàng hôn', night: 'Ban đêm' });

/** Số thực ngẫu nhiên cố định cho một số nguyên (mọi máy cho cùng kết quả). */
export function hash01(n) {
  let x = (Math.imul(n | 0, 0x9e3779b1) ^ 0x85ebca6b) >>> 0;
  x = Math.imul(x ^ (x >>> 15), 0x2c1b3c6d) >>> 0;
  x = Math.imul(x ^ (x >>> 12), 0x297a2d39) >>> 0;
  return ((x ^ (x >>> 15)) >>> 0) / 4294967296;
}

/** Độ dày mây / mưa mục tiêu của một khoảng: 0 quang, ~0.5 nhiều mây, 1 mưa. */
function slotTarget(slot) {
  const r = hash01(slot * 7 + 3);
  if (r < 0.55) return 0;
  if (r < 0.8) return 0.5;
  return 1;
}

/** @returns {{ level: number, kind: 'clear'|'cloudy'|'rain', rain: number, cloud: number }} */
export function weatherAt(now = Date.now()) {
  const slot = Math.floor(now / SKY.slotMs);
  const into = (now - slot * SKY.slotMs) / SKY.slotMs;
  const t = Math.min(1, into / SKY.blendShare);
  const ease = t * t * (3 - 2 * t);
  const level = slotTarget(slot - 1) + (slotTarget(slot) - slotTarget(slot - 1)) * ease;
  const kind = level >= 0.75 ? 'rain' : level >= 0.3 ? 'cloudy' : 'clear';
  return { level, kind, rain: Math.max(0, (level - 0.6) / 0.4), cloud: Math.min(1, level / 0.6) };
}

/** @returns {{ hour: number, from: string, to: string, t: number, phase: string, weather: ReturnType<typeof weatherAt> }} */
export function skyAt(now = Date.now()) {
  const hour = ((now % SKY.dayMs) / SKY.dayMs) * 24;
  let i = 0;
  while (i < KEYS.length - 2 && hour >= KEYS[i + 1][0]) i += 1;
  const [h0, from] = KEYS[i];
  const [h1, to] = KEYS[i + 1];
  const t = h1 > h0 ? Math.min(1, Math.max(0, (hour - h0) / (h1 - h0))) : 0;
  const phase = t < 0.5 ? from : to;
  return { hour, from, to, t, phase, weather: weatherAt(now) };
}

export const clockText = (hour) => `${String(Math.floor(hour)).padStart(2, '0')}:${String(Math.floor((hour % 1) * 60)).padStart(2, '0')}`;
