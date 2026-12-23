// Dữ liệu và vị trí của các hoạt động. Chỉnh cân bằng game ở file này.
import { BUGS } from './bugs.js';
import { DISHES } from './dishes.js';
import { isOnPier, WORLD } from './world.js';

// weight: độ hay gặp, price: giá bán, difficulty: 0..1 khi giằng co, kg: [nhỏ nhất, lớn nhất].
export const FISH = Object.freeze({
  anchovy:  { name: 'Cá Cơm',        icon: '🐟', price: 5,   weight: 32, difficulty: 0.1,  kg: [0.05, 0.3], color: '#a9c7d8' },
  scad:     { name: 'Cá Nục',        icon: '🐟', price: 9,   weight: 24, difficulty: 0.2,  kg: [0.2, 0.9],  color: '#6f9ec2' },
  clown:    { name: 'Cá Hề',         icon: '🐠', price: 16,  weight: 14, difficulty: 0.3,  kg: [0.1, 0.4],  color: '#ff8a3d' },
  grouper:  { name: 'Cá Mú',         icon: '🐠', price: 24,  weight: 10, difficulty: 0.45, kg: [1, 8],      color: '#b5805a' },
  puffer:   { name: 'Cá Nóc',        icon: '🐡', price: 32,  weight: 7,  difficulty: 0.55, kg: [0.4, 2.5],  color: '#e8c35a', rare: true },
  tuna:     { name: 'Cá Ngừ',        icon: '🐟', price: 48,  weight: 5,  difficulty: 0.7,  kg: [6, 40],     color: '#34618f', rare: true },
  shark:    { name: 'Cá Mập Con',    icon: '🦈', price: 90,  weight: 2,  difficulty: 0.85, kg: [10, 60],    color: '#8d9aa8', rare: true },
  sunset:   { name: 'Cá Hoàng Hôn',  icon: '🌟', price: 180, weight: 1,  difficulty: 1,    kg: [3, 15],     color: '#ffcc33', rare: true },
  boot:     { name: 'Chiếc Ủng Cũ',  icon: '👢', price: 1,   weight: 5,  difficulty: 0,    kg: [0.8, 0.9],  color: '#7a5a45', calm: true },
});

export const MUSHROOMS = Object.freeze({
  straw:    { name: 'Nấm Rơm',       icon: '🍄', color: '#d9b98c', cost: 0,  price: 3,   grow: 30_000 },
  shiitake: { name: 'Nấm Hương',     icon: '🍄', color: '#9a6038', cost: 6,  price: 10,  grow: 75_000 },
  lingzhi:  { name: 'Nấm Linh Chi',  icon: '🍄', color: '#c9402f', cost: 18, price: 25,  grow: 150_000 },
  glow:     { name: 'Nấm Dạ Quang',  icon: '✨', color: '#52e5d0', cost: 40, price: 55,  grow: 300_000 },
});

// Đồ nhặt được trên đảo.
export const GOODS = Object.freeze({
  coconut:  { name: 'Quả Dừa',   icon: '🥥', price: 8 },
  clam:     { name: 'Nghêu Hoa', icon: '🦪', price: 3 },
  starfish: { name: 'Sao Biển',  icon: '⭐', price: 10 },
  pearl:    { name: 'Ngọc Trai', icon: '🔮', price: 45 },
});

export const ITEMS = Object.freeze({ ...FISH, ...MUSHROOMS, ...GOODS, ...BUGS, ...DISHES });

export const FISHING = Object.freeze({
  castDelay: [1500, 3200],   // Chờ trước nhịp đầu tiên
  gap: [900, 1800],          // Giữa các lần cá rỉa mồi
  maxNibbles: 2,
  window: 1200,              // Thời gian để giật cần khi cá cắn
  proWindow: 1750,
  grace: 600,                // Bù độ trễ mạng
  deepBoost: 2,              // Cuối cầu cảng: cá hiếm dễ gặp hơn
  proBoost: 1.5,
  farBoost: 0.4,             // Ném càng xa càng dễ gặp cá hiếm
  perfectCastBoost: 1.35,
  perfectCast: [0.76, 0.94], // Vùng "ném đẹp" trên thanh lực
  aimPeriod: 1800,           // Một chu kỳ thanh lực chạy lên xuống
  perfectHook: 750,          // Giật trong khoảng này sau khi cắn là "giật đẹp"
  bigSize: 0.8,              // Cá thuộc nhóm to nhất được thưởng thêm
  timeSlack: 1500,           // Sai số đồng hồ khi kiểm tra thời gian giằng co
});

export const FARM = Object.freeze({
  maxPerPlayer: 4,
  waterCut: 0.35,            // Tưới giảm 35% thời gian còn lại
  helpReward: 2,             // Tưới giúp người khác
  bonusChance: 0.35,         // Nấm được tưới có thể cho 2 cây
  wildAfter: 600_000,        // Chín quá 10 phút thì ai cũng hái được
});

export const ECONOMY = Object.freeze({ startCoins: 20, proRodPrice: 600 });

export const GARDEN = Object.freeze({
  plots: Object.freeze([-4, -2.2, -0.4, 1.4].flatMap((z) => [18, 19.8, 21.6].map((x) => Object.freeze({ x, z })))),
  reach: 1.5,
});

export const SHOP = Object.freeze({ x: -10.2, z: 9, reach: 3 }); // Ngay trước mái quầy

export const PIER_FISHING_Z = 28.5;
export const SHORE_FISHING_R = 25;

/**
 * Nếu đứng tại (x, z) câu được thì trả về hướng quay mặt, vị trí phao và vùng nước sâu.
 * Tính được hoàn toàn từ vị trí, nên không cần đồng bộ phao qua mạng.
 */
export function fishingSpot(x, z) {
  if (isOnPier(x, z) && z >= PIER_FISHING_Z) {
    const deep = z >= 38;
    if (z >= WORLD.pier.endZ - 2.2) return { yaw: 0, deep, bobber: { x, z: WORLD.pier.endZ + 2.8 } };
    const side = x >= 0 ? 1 : -1;
    return { yaw: side * Math.PI / 2, deep, bobber: { x: side * (WORLD.pier.halfWidth + 2.1), z } };
  }
  const r = Math.hypot(x, z);
  if (r < SHORE_FISHING_R || r > WORLD.walkRadius + 0.05) return null;
  const reach = Math.max(r + 3, 30.4);
  return { yaw: Math.atan2(x, z), deep: false, bobber: { x: (x / r) * reach, z: (z / r) * reach } };
}

/** Ô nấm gần nhất trong tầm với, hoặc -1. */
export function nearestPlot(x, z, slack = 0) {
  let best = -1;
  let distance = GARDEN.reach + slack;
  GARDEN.plots.forEach((p, i) => {
    const d = Math.hypot(p.x - x, p.z - z);
    if (d < distance) { best = i; distance = d; }
  });
  return best;
}

export const isNearPlot = (index, x, z, slack = 0) => {
  const p = GARDEN.plots[index];
  return Boolean(p) && Math.hypot(p.x - x, p.z - z) <= GARDEN.reach + slack;
};

export const isPerfectCast = (power) => power >= FISHING.perfectCast[0] && power <= FISHING.perfectCast[1];

/** Vị trí phao theo lực ném 0..1. */
export function castBobber(spot, x, z, power = 0.5) {
  const k = 0.75 + 0.6 * power;
  return { x: x + (spot.bobber.x - x) * k, z: z + (spot.bobber.z - z) * k };
}

export const isNearShop = (x, z, slack = 0) => Math.hypot(SHOP.x - x, SHOP.z - z) <= SHOP.reach + slack;
