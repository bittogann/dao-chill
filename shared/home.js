// Nhà riêng: mỗi người có một bản đảo của mình để bày đồ trang trí và mời bạn bè tới chơi.
// Luật mua / đặt / cất nằm ở đây (thuần túy); server là nơi quyết định, client dùng lại để xem trước.

export const HOME = Object.freeze({
  capacity: 12,        // Số người tối đa trong một nhà
  maxItems: 40,        // Số đồ đặt cùng lúc
  maxStock: 60,        // Số đồ cất trong kho
  placeAhead: 1.8,     // Đặt ngay trước mặt người chơi
  pickupReach: 2.2,
  edge: 26.5,          // Không đặt sát mép nước
});

export const ACCESS = Object.freeze(['friends', 'closed']);

// r: bán kính chiếm chỗ; flat: đồ phẳng (thảm) đặt chồng lên được
export const FURNITURE = Object.freeze({
  flowerpot:  { name: 'Chậu hoa',        icon: '🪴', price: 80,   r: 0.35 },
  fence:      { name: 'Hàng rào',        icon: '🚧', price: 60,   r: 0.55 },
  rug:        { name: 'Thảm tròn',       icon: '🟠', price: 100,  r: 1.15, flat: true },
  bench:      { name: 'Ghế dài',         icon: ':bench:', price: 150,  r: 0.85 },
  table:      { name: 'Bàn tròn',        icon: ':table:', price: 200,  r: 0.95 },
  lantern:    { name: 'Đèn lồng',        icon: '🏮', price: 120,  r: 0.35 },
  umbrella:   { name: 'Dù bãi biển',     icon: '⛱️', price: 250,  r: 0.9 },
  tiki:       { name: 'Đuốc tiki',       icon: ':tiki:', price: 180,  r: 0.35 },
  palm:       { name: 'Cây dừa nhỏ',     icon: '🌴', price: 220,  r: 0.6 },
  hammock:    { name: 'Võng',            icon: '🛏️', price: 400,  r: 1.4 },
  tent:       { name: 'Lều cắm trại',    icon: '⛺', price: 500,  r: 1.4 },
  lighthouse: { name: 'Hải đăng mini',   icon: '🗼', price: 800,  r: 1.0 },
  fountain:   { name: 'Đài phun nước',   icon: '⛲', price: 1200, r: 1.5 },
});

/** Những chỗ cố định của đảo: đặt đồ vào đây sẽ chặn đường hoặc che các hoạt động. [x, z, bán kính] */
export const KEEP_OUT = Object.freeze([
  [0, 0, 4.6],                // Lửa trại và ghế gỗ
  [0, 11, 5],                 // Chỗ cập bến (nơi xuất hiện)
  [-12.5, 8.5, 5],            // Quầy nước dừa
  [12.5, 8.5, 5],             // Tiệm Xinh
  [-4.5, 20.2, 6.5],          // Sân bóng
  [20, -1, 6.5],              // Vườn nấm
  [0, 31, 14],                // Lối ra cầu cảng
].map((z) => Object.freeze(z)));

export const homeRoomId = (profileId) => `home-${profileId}`;
export const ownerOfHomeRoom = (roomId) => /^home-([a-f0-9]{16})$/.exec(String(roomId))?.[1] ?? null;

const round = (v, n = 100) => Math.round(v * n) / n;
const fail = (error) => ({ ok: false, error });
const known = (id) => typeof id === 'string' && Object.hasOwn(FURNITURE, id);

export function usable(x, z) {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
  if (Math.hypot(x, z) > HOME.edge) return false;
  return !KEEP_OUT.some(([kx, kz, kr]) => Math.hypot(x - kx, z - kz) < kr);
}

/** Dữ liệu nhà lưu trong hồ sơ, đã dọn sạch. */
export function cleanHome(raw) {
  const stock = {};
  for (const [id, n] of Object.entries(raw?.stock ?? {})) {
    if (known(id) && Number.isSafeInteger(n) && n > 0) stock[id] = Math.min(n, HOME.maxStock);
  }
  const items = [];
  for (const item of Array.isArray(raw?.items) ? raw.items : []) {
    if (items.length >= HOME.maxItems) break;
    if (!known(item?.id) || !usable(item.x, item.z)) continue;
    items.push({ id: item.id, x: round(item.x), z: round(item.z), ry: Number.isFinite(item.ry) ? round(item.ry) : 0 });
  }
  return { stock, items, access: ACCESS.includes(raw?.access) ? raw.access : 'friends' };
}

export const emptyHome = () => cleanHome(null);
export const stockCount = (home) => Object.values(home.stock).reduce((a, b) => a + b, 0);

/** Phần gửi cho client (đồ đang đặt được gửi riêng theo trạng thái phòng). */
export const publicHome = (home) => ({ stock: { ...home.stock }, access: home.access, placed: home.items.length });

export function buyFurniture(profile, id) {
  if (!known(id)) return fail('Món đồ này không có.');
  const { home } = profile;
  const price = FURNITURE[id].price;
  if (stockCount(home) >= HOME.maxStock) return fail('Kho đồ đã đầy, hãy đặt bớt ra đảo nhé.');
  if (profile.coins < price) return fail(`Chưa đủ vỏ sò (cần ${price} 🐚).`);
  profile.coins -= price;
  home.stock[id] = (home.stock[id] ?? 0) + 1;
  return { ok: true, id, price };
}

/** Đặt một món từ kho tại (x, z). */
export function placeFurniture(profile, id, x, z, ry) {
  if (!known(id)) return fail('Món đồ này không có.');
  const { home } = profile;
  if (!home.stock[id]) return fail('Bạn chưa có món này trong kho.');
  if (home.items.length >= HOME.maxItems) return fail(`Đảo chỉ đặt được tối đa ${HOME.maxItems} món.`);
  if (!usable(x, z)) return fail('Chỗ này không đặt được (gần lối đi hoặc chỗ chơi). Đi ra chỗ thoáng hơn nhé.');
  const info = FURNITURE[id];
  if (!info.flat) {
    const blocked = home.items.some((o) => !FURNITURE[o.id].flat && Math.hypot(o.x - x, o.z - z) < info.r + FURNITURE[o.id].r);
    if (blocked) return fail('Vướng món khác rồi, đặt xa ra một chút nhé.');
  }
  home.stock[id] -= 1;
  if (!home.stock[id]) delete home.stock[id];
  home.items = [...home.items, { id, x: round(x), z: round(z), ry: Number.isFinite(ry) ? round(ry) : 0 }];
  return { ok: true, id };
}

/** Cất món thứ index về kho. */
export function pickupFurniture(profile, index) {
  const { home } = profile;
  const item = Number.isInteger(index) ? home.items[index] : null;
  if (!item) return fail('Không có món đồ này.');
  if (stockCount(home) >= HOME.maxStock) return fail('Kho đồ đã đầy.');
  home.items = home.items.filter((_, i) => i !== index);
  home.stock[item.id] = (home.stock[item.id] ?? 0) + 1;
  return { ok: true, id: item.id };
}

/** Món đồ gần nhất trong tầm với, hoặc -1. */
export function nearestFurniture(items, x, z, reach = HOME.pickupReach) {
  let best = -1;
  let distance = reach;
  items.forEach((o, i) => {
    const d = Math.hypot(o.x - x, o.z - z);
    if (d <= distance) { best = i; distance = d; }
  });
  return best;
}

/** Vị trí đặt: ngay trước mặt người chơi. */
export const spotAhead = ({ x, z, ry = 0 }) => ({ x: x + Math.sin(ry) * HOME.placeAhead, z: z + Math.cos(ry) * HOME.placeAhead });

export const totalCatalogPrice = () => Object.values(FURNITURE).reduce((s, f) => s + f.price, 0);
