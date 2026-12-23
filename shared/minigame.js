// Trò chơi nhỏ "Hứng dừa". Vòng chơi sinh ra từ một hạt giống do máy chủ cấp, nên cả hai bên tính được điểm tối đa có thể đạt.
// Máy chủ không xem được người chơi đỡ trúng gì, nhưng chặn được điểm bịa: điểm không thể vượt mức tối đa của vòng,
// phải chơi đủ thời gian, và thưởng có trần theo từng ván và từng ngày.
import { dayOf } from './streak.js';

export const GAME = Object.freeze({
  id: 'coconut',
  name: 'Hứng dừa',
  duration: 30_000,   // ms
  dailyPlays: 8,      // Số ván có thưởng mỗi ngày
  rate: 0.3,          // Vỏ sò thưởng cho mỗi điểm
  cap: 18,            // Trần thưởng mỗi ván
  graceMs: 1500,      // Cho phép lệch đồng hồ / độ trễ khi nộp điểm
  basket: 0.085,      // Nửa bề rộng giỏ (theo bề rộng màn hình, 0..1)
});

export const ITEMS = Object.freeze({
  coconut: { icon: '🥥', points: 1, label: 'Dừa' },
  shell:   { icon: '🐚', points: 3, label: 'Vỏ sò' },
  gold:    { icon: '🌟', points: 5, label: 'Sao vàng' },
  rock:    { icon: '🪨', points: -2, label: 'Đá' },
});

/** Bộ sinh số ngẫu nhiên có hạt giống (mulberry32). */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** @returns {{ at: number, x: number, fall: number, kind: keyof typeof ITEMS }[]} at = lúc bắt đầu rơi (ms), fall = thời gian rơi tới giỏ (ms) */
export function makeRound(seed) {
  const random = rng(seed);
  const items = [];
  let t = 700;
  while (t < GAME.duration - 1200) {
    const r = random();
    const kind = r < 0.13 ? 'rock' : r < 0.18 ? 'gold' : r < 0.34 ? 'shell' : 'coconut';
    items.push({ at: Math.round(t), x: Math.round((0.07 + random() * 0.86) * 1000) / 1000, fall: Math.round(1500 + random() * 600 - (t / GAME.duration) * 350), kind });
    t += 360 + random() * 340;
  }
  return items;
}

export const maxScore = (round) => round.reduce((sum, item) => sum + Math.max(0, ITEMS[item.kind].points), 0);

/** Giỏ ở vị trí `basketX` có đỡ được vật rơi này không (tính tại lúc nó chạm giỏ). */
export const caught = (item, basketX) => Math.abs(item.x - basketX) <= GAME.basket + 0.03;

export const rewardFor = (score) => Math.min(GAME.cap, Math.floor(Math.max(0, score) * GAME.rate));

export const emptyGames = () => ({ day: 0, plays: 0, best: 0 });
export function cleanGames(raw) {
  const int = (v, max) => (Number.isSafeInteger(v) && v > 0 ? Math.min(v, max) : 0);
  return { day: int(raw?.day, 1_000_000), plays: int(raw?.plays, 1000), best: int(raw?.best, 10_000) };
}

/** Số ván có thưởng còn lại hôm nay. */
export const playsLeft = (games, now = Date.now()) => Math.max(0, GAME.dailyPlays - (games.day === dayOf(now) ? games.plays : 0));

/** Ghi kết quả một ván hợp lệ vào hồ sơ và trả thưởng. */
export function settle(profile, score, now = Date.now()) {
  const today = dayOf(now);
  const games = profile.games.day === today ? profile.games : { day: today, plays: 0, best: profile.games.best };
  const left = GAME.dailyPlays - games.plays;
  const reward = left > 0 ? rewardFor(score) : 0;
  profile.games = { day: today, plays: games.plays + 1, best: Math.max(games.best, score) };
  profile.coins += reward;
  return { reward, left: Math.max(0, left - 1), rewarded: left > 0 };
}
