// Bắt côn trùng: dữ liệu và luật thuần túy. Côn trùng đậu sẵn ở hoa, bãi cỏ và thân dừa; đi nhẹ lại gần mới bắt được,
// chạy thì chúng sợ bay mất. Server quyết định loại và kết quả.
export const BUGS = Object.freeze({
  ladybug:   { name: 'Bọ Rùa',       icon: '🐞', price: 3 },
  cricket:   { name: 'Dế Mèn',       icon: '🦗', price: 4 },
  butterfly: { name: 'Bướm Vàng',    icon: '🦋', price: 6 },
  bee:       { name: 'Ong Mật',      icon: '🐝', price: 7 },
  beetle:    { name: 'Bọ Cánh Cứng', icon: '🪲', price: 16 },
  firefly:   { name: 'Đom Đóm',      icon: ':bug_firefly:', price: 45 },
});

// Loại hay gặp theo từng kiểu chỗ đậu (trọng số)
export const BUG_TABLE = Object.freeze({
  flower: { butterfly: 45, bee: 35, ladybug: 20 },
  grass: { cricket: 60, ladybug: 30, firefly: 10 },
  palm: { beetle: 75, ladybug: 15, firefly: 10 },
});

export const BUG = Object.freeze({
  reach: 1.5,
  respawn: 120_000,
  spookRespawn: 25_000,  // Bị hoảng thì chỗ đó vắng một lúc
  spookMs: 1300,        // Vừa chạy trong khoảng này thì côn trùng bay mất
});

const FLOWERS = [[7, 6], [-7.5, 5], [10, -3], [5.5, -11], [-3, -13.5], [-10, -2], [3.5, -6.5], [-12, -6]];
const GRASS = [[0, -6], [-6, -7], [15, -12], [-16, 7], [16, 3]];
const PALM_SPOTS = [[-17.5, 15.5], [12.5, 20], [23, -9], [-9, -21.5]];

export const BUG_SPOTS = Object.freeze([
  ...FLOWERS.map(([x, z]) => ({ x: x + 0.9, z: z + 0.6, kind: 'flower' })),
  ...GRASS.map(([x, z]) => ({ x, z, kind: 'grass' })),
  ...PALM_SPOTS.map(([x, z]) => {
    const k = 1 - 0.4 / Math.hypot(x, z); // Sát gốc, phía trong đảo
    return { x: x * k, z: z * k, kind: 'palm' };
  }),
].map((s) => Object.freeze(s)));

export function rollBug(kind, rng = Math.random) {
  const table = Object.entries(BUG_TABLE[kind] ?? BUG_TABLE.grass);
  let ticket = rng() * table.reduce((sum, [, w]) => sum + w, 0);
  for (const [id, weight] of table) {
    ticket -= weight;
    if (ticket < 0) return id;
  }
  return table[0][0];
}

/** Trạng thái các chỗ đậu: loại hiện có và mốc giờ xuất hiện. */
export const createBugs = (rng = Math.random) => BUG_SPOTS.map((s) => ({ type: rollBug(s.kind, rng), readyAt: 0 }));

/** Gửi thời gian còn lại (0 = đang đậu, bắt được) để không phụ thuộc đồng hồ máy khách. */
export const serializeBugs = (bugs, now = Date.now()) => bugs.map((b) => ({ type: b.type, ms: Math.max(0, b.readyAt - now) }));

import { discover, NEW_TAG } from './dex.js';
const fail = (error) => ({ ok: false, error });

/**
 * Bắt một con. calm = người chơi không chạy trong BUG.spookMs vừa qua.
 * Chạy ồn ào: côn trùng bay mất (chỗ đó vắng một lúc) và không được gì.
 */
export function catchBug(bugs, profile, index, { now = Date.now(), calm = true, rng = Math.random } = {}) {
  const spot = Number.isInteger(index) ? BUG_SPOTS[index] : null;
  if (!spot) return fail('Ở đây không có gì để bắt.');
  const bug = bugs[index];
  if (now < bug.readyAt) return fail('Con này bay đi mất rồi.');
  const type = bug.type;
  if (!calm) {
    bug.readyAt = now + BUG.spookRespawn;
    bug.type = rollBug(spot.kind, rng);
    return { ok: false, spooked: true, type, error: `${BUGS[type].icon} bay mất rồi! Đi nhẹ thôi, đừng chạy.` };
  }
  bug.readyAt = now + BUG.respawn;
  bug.type = rollBug(spot.kind, rng);
  profile.bag[type] = (profile.bag[type] ?? 0) + 1;
  const isNew = discover(profile, type);
  return { ok: true, item: type, isNew, message: `Bắt được ${BUGS[type].icon} ${BUGS[type].name}!${isNew ? NEW_TAG : ''}` };
}
