// Tương tác với người chơi khác và với đồ vật trên đảo: dữ liệu và luật thuần túy.
import { GOODS, ITEMS } from './activities.js';
import { createBall } from './ball.js';
import { createBugs } from './bugs.js';
import { EMOTES } from './config.js';
import { clampToWalkable, groundHeight } from './world.js';

export const SOCIAL = Object.freeze({ reach: 3.2, inviteMs: 10_000 });

export const GATHER = Object.freeze({
  palmReach: 1.3,
  palmCooldown: 45_000,
  coconutChance: 0.75,
  shellReach: 1.2,
  shellRespawn: 60_000,
  seatReach: 1.5,
  kickReach: 1.25,
  drinkCost: 6,
  drinkMs: 40_000,
  drinkSpeed: 1.15,        // Uống nước dừa xong chạy nhanh hơn một chút
});

// [x, z, cao, hướng nghiêng]
export const PALMS = Object.freeze([
  [-20, 13, 5.6, 2.7], [-17.5, 15.5, 4.4, 1.7], [-11, 20.5, 5.2, 1.9], [12.5, 20, 5.8, 0.9], [21.5, 6, 5, 0.1],
  [23, -9, 5.7, -0.5], [11, -21, 5.2, -1.2], [-9, -21.5, 6, -1.9], [-21, -8, 5.1, 3.4], [13.5, -3.5, 5.4, 0.2],
  [-12, -10, 5.9, 3.9], [2, -18, 4.8, -1.5], [19, 14, 4.6, 0.7],
].map(([x, z, height, lean]) => Object.freeze({ x, z, height, lean })));

export const SHELL_SPOTS = Object.freeze([
  [7, 21.5], [4.5, 18.5], [16, 19], [21, 9.5], [24.5, 1], [20.5, -12], [14.5, -18.5],
  [7, -22.5], [-3, -23], [-15, -18], [-18, -11.5], [-20, -3], [-22, 4], [-14.5, 19],
].map(([x, z]) => Object.freeze({ x, z })));

/** Hai chỗ ngồi trên mỗi khúc gỗ quanh lửa trại. */
export const SEATS = Object.freeze([0, 1, 2, 3].flatMap((i) => {
  const a = Math.PI / 4 + (i / 4) * Math.PI * 2;
  return [-0.55, 0.55].map((k) => Object.freeze({
    x: Math.cos(a) * 3.19 - Math.sin(a) * k,
    z: Math.sin(a) * 3.19 + Math.cos(a) * k,
    ry: Math.atan2(-Math.cos(a), -Math.sin(a)),
    lift: 0.47,
  }));
}));

function nearest(list, x, z, reach, usable = () => true) {
  let best = -1;
  let distance = reach;
  list.forEach((p, i) => {
    const d = Math.hypot(p.x - x, p.z - z);
    if (d <= distance && usable(i)) { best = i; distance = d; }
  });
  return best;
}
export const nearestSeat = (x, z, usable) => nearest(SEATS, x, z, GATHER.seatReach, usable);
export const nearestPalm = (x, z) => nearest(PALMS, x, z, GATHER.palmReach);
export const nearestShell = (x, z, usable) => nearest(SHELL_SPOTS, x, z, GATHER.shellReach, usable);
export const within = (a, b, reach) => Boolean(a && b) && Math.hypot(a.x - b.x, a.z - b.z) <= reach;

/** Trạng thái chung của một đảo. */
export const createIslandState = () => ({
  palms: PALMS.map(() => 0),   // Mốc giờ rung lại được
  shells: SHELL_SPOTS.map(() => 0),
  bugs: createBugs(),
  ball: createBall(),
});

/** Gửi thời gian còn lại để không phụ thuộc đồng hồ máy khách. */
export const serializeShells = (state, now = Date.now()) => state.shells.map((readyAt) => Math.max(0, readyAt - now));

const fail = (error) => ({ ok: false, error });
const add = (profile, item) => { profile.bag[item] = (profile.bag[item] ?? 0) + 1; };

export function shakePalm(state, profile, index, now = Date.now(), rng = Math.random) {
  if (!Number.isInteger(index) || !PALMS[index]) return fail('Không có cây dừa này.');
  if (now < state.palms[index]) return fail(`Cây vừa được rung, chờ ${Math.ceil((state.palms[index] - now) / 1000)} giây nữa.`);
  state.palms[index] = now + GATHER.palmCooldown;
  const drop = rng() < GATHER.coconutChance;
  if (drop) add(profile, 'coconut');
  return { ok: true, drop, message: drop ? `Rụng một ${GOODS.coconut.name}! Đã cất vào balo.` : 'Chỉ rụng vài chiếc lá…' };
}

export function rollShell(rng = Math.random) {
  const ticket = rng();
  return ticket < 0.07 ? 'pearl' : ticket < 0.34 ? 'starfish' : 'clam';
}

export function pickShell(state, profile, index, now = Date.now(), rng = Math.random) {
  if (!Number.isInteger(index) || !SHELL_SPOTS[index]) return fail('Chỗ này không có gì để nhặt.');
  if (now < state.shells[index]) return fail('Có người nhặt mất rồi.');
  state.shells[index] = now + GATHER.shellRespawn;
  const item = rollShell(rng);
  add(profile, item);
  return { ok: true, item, message: `Nhặt được ${GOODS[item].icon} ${GOODS[item].name}!` };
}

export function buyDrink(profile) {
  if (profile.coins < GATHER.drinkCost) return fail(`Cần ${GATHER.drinkCost} vỏ sò.`);
  profile.coins -= GATHER.drinkCost;
  return { ok: true, message: 'Mát quá! Bạn chạy nhanh hơn trong chốc lát.' };
}

export function giveItem(from, to, item) {
  if (typeof item !== 'string' || !Object.hasOwn(ITEMS, item) || !(from.bag[item] > 0)) return fail('Trong balo không có món này.');
  from.bag[item] -= 1;
  if (!from.bag[item]) delete from.bag[item];
  add(to, item);
  return { ok: true, message: `Đã tặng ${ITEMS[item].icon} ${ITEMS[item].name}.` };
}

export const isPairAction = (type) => typeof type === 'string' && Object.hasOwn(EMOTES, type) && Boolean(EMOTES[type].pair);

/** Người chủ động bước tới đứng đối diện người được mời. */
export function pairPose(type, anchor, mover) {
  let dx = mover.x - anchor.x;
  let dz = mover.z - anchor.z;
  let d = Math.hypot(dx, dz);
  if (d < 0.05) { dx = Math.sin(anchor.ry); dz = Math.cos(anchor.ry); d = 1; }
  const at = clampToWalkable(anchor.x + (dx / d) * EMOTES[type].pair, anchor.z + (dz / d) * EMOTES[type].pair);
  const ry = Math.atan2(at.x - anchor.x, at.z - anchor.z);
  return {
    anchor: { x: anchor.x, y: groundHeight(anchor.x, anchor.z), z: anchor.z, ry },
    mover: { x: at.x, y: groundHeight(at.x, at.z), z: at.z, ry: Math.atan2(anchor.x - at.x, anchor.z - at.z) },
  };
}
