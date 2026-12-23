// Thưởng đăng nhập liên tiếp: mỗi ngày nhận một lần, chuỗi 7 ngày lặp lại. Thuần túy; server quyết định.
// Ngày tính theo múi giờ cố định của game (không theo đồng hồ máy khách) để ai cũng chung một mốc nửa đêm.
import { ITEMS } from './activities.js';

export const STREAK = Object.freeze({
  tzOffsetMin: 7 * 60,   // UTC+7: nửa đêm giờ Việt Nam
  graceDays: 1,          // Được bỏ lỡ tối đa 1 ngày mà chuỗi không đứt
  maxCount: 99_999,
});

const DAY_MS = 86_400_000;
/** Chỉ số ngày (số nguyên) của một mốc thời gian theo múi giờ của game. */
export const dayOf = (now) => Math.floor((now + STREAK.tzOffsetMin * 60_000) / DAY_MS);

/** Phần thưởng của ngày thứ 1..7 trong chuỗi. coins + items (id -> số lượng). */
export const REWARDS = Object.freeze([
  { coins: 200, items: {} },
  { coins: 225, items: {} },
  { coins: 250, items: { coconut: 2 } },
  { coins: 275, items: {} },
  { coins: 300, items: { starfish: 1 } },
  { coins: 350, items: {} },
  { coins: 600, items: { pearl: 1 } },
]);
export const CYCLE = REWARDS.length;

/** Dọn dẹp dữ liệu lưu (an toàn với dữ liệu hỏng). */
export function cleanStreak(raw) {
  const day = Number.isSafeInteger(raw?.day) && raw.day >= 0 ? raw.day : 0;
  const count = Number.isSafeInteger(raw?.count) && raw.count > 0 ? Math.min(raw.count, STREAK.maxCount) : 0;
  return day && count ? { day, count } : { day: 0, count: 0 };
}

/**
 * Tình trạng hiện tại: nếu nhận hôm nay thì sẽ là ngày thứ mấy của chuỗi.
 * claimable: hôm nay chưa nhận; count: số ngày chuỗi đã tích lũy (sau lần nhận gần nhất, đã tính đứt chuỗi).
 */
export function dailyStatus(profile, now = Date.now()) {
  const today = dayOf(now);
  const { day, count } = cleanStreak(profile.streak);
  const claimable = day !== today;
  const gap = today - day;
  const alive = day > 0 && gap >= 0 && gap <= STREAK.graceDays + 1;
  const base = alive ? count : 0;
  const next = claimable ? Math.min(base + 1, STREAK.maxCount) : count;
  const cycleDay = ((next - 1) % CYCLE) + 1;
  return {
    claimable,
    count: claimable ? base : count, // Chuỗi đang có
    next,                            // Số ngày sau khi nhận (hoặc đang ở)
    cycleDay,                        // 1..7: ô nào trong lịch sẽ được nhận / vừa nhận
    broken: claimable && day > 0 && !alive,
    rewards: REWARDS.map((r) => ({ coins: r.coins, items: { ...r.items } })),
  };
}

/** Nhận thưởng hôm nay. */
export function claimDaily(profile, now = Date.now()) {
  const status = dailyStatus(profile, now);
  if (!status.claimable) return { ok: false, error: 'Hôm nay bạn đã nhận quà rồi, mai quay lại nhé!' };
  const reward = REWARDS[status.cycleDay - 1];
  profile.streak = { day: dayOf(now), count: status.next };
  profile.coins += reward.coins;
  for (const [id, n] of Object.entries(reward.items)) if (ITEMS[id]) profile.bag[id] = (profile.bag[id] ?? 0) + n;
  const parts = [`+${reward.coins} 🐚`, ...Object.entries(reward.items).map(([id, n]) => `${n} ${ITEMS[id].icon}`)];
  return {
    ok: true, reward, cycleDay: status.cycleDay, count: status.next,
    message: `Quà ngày ${status.cycleDay}/${CYCLE}: ${parts.join(' · ')}`,
  };
}
