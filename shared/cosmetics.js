// Trang phục: danh mục, quyền sở hữu, mua và mặc. Thuần túy (không phụ thuộc mạng hay DOM): server là nơi quyết định.
// Màu tóc/áo/quần vẫn miễn phí (chọn ở sảnh hoặc tủ đồ); ở đây là kiểu tóc, mũ, kiểu áo và phụ kiện, mua bằng vỏ sò.

export const SLOTS = Object.freeze([
  { id: 'style', label: 'Tóc', icon: ':hair:' },
  { id: 'hat', label: 'Mũ', icon: ':hat_straw:' },
  { id: 'top', label: 'Áo', icon: ':shirt:' },
  { id: 'acc', label: 'Phụ kiện', icon: ':shades:' },
]);

// price = 0: có sẵn cho mọi người. Giá theo tools/economy-sim.js: món đầu ~5 phút chơi, trọn bộ ~5 giờ chơi (khoảng hai tuần chơi 30 phút mỗi ngày).
export const WARDROBE = Object.freeze({
  style: {
    short:  { name: 'Tóc ngắn',     icon: ':hair_short:', price: 0 },
    bun:    { name: 'Búi tóc',      icon: ':hair_bun:', price: 200 },
    twin:   { name: 'Hai bím',      icon: ':hair_twin:', price: 300 },
    long:   { name: 'Tóc dài',      icon: ':hair_long:', price: 400 },
    spiky:  { name: 'Tóc dựng',     icon: ':hair_spiky:', price: 250 },
    pony:   { name: 'Đuôi ngựa',    icon: ':hair_pony:', price: 275 },
  },
  hat: {
    none:   { name: 'Không đội',    icon: '➖', price: 0 },
    cap:    { name: 'Mũ lưỡi trai', icon: ':hat_cap:', price: 250 },
    straw:  { name: 'Mũ cói',       icon: ':hat_straw:', price: 350 },
    conical: { name: 'Nón lá',      icon: ':hat_conical:', price: 450 },
    beanie: { name: 'Mũ len',       icon: ':hat_beanie:', price: 300 },
    flower: { name: 'Vòng hoa',     icon: ':flower_crown:', price: 550 },
    chef:   { name: 'Mũ đầu bếp',   icon: ':hat_chef:', price: 600 },
    crown:  { name: 'Vương miện',   icon: '👑', price: 2250 },
  },
  top: {
    tee:    { name: 'Áo thun',      icon: ':shirt:', price: 0 },
    hawaii: { name: 'Áo hoa',       icon: ':shirt_flower:', price: 400 },
    stripe: { name: 'Áo sọc',       icon: ':shirt_stripe:', price: 450 },
    hoodie: { name: 'Áo hoodie',    icon: '🧥', price: 650 },
    overall: { name: 'Quần yếm',    icon: ':overall:', price: 500 },
    star:   { name: 'Áo ngôi sao',  icon: ':shirt_star:', price: 750 },
  },
  acc: {
    none:   { name: 'Không đeo',    icon: '➖', price: 0 },
    glasses: { name: 'Kính tròn',   icon: '👓', price: 200 },
    shades: { name: 'Kính râm',     icon: ':shades:', price: 275 },
    scarf:  { name: 'Khăn quàng',   icon: '🧣', price: 325 },
    pack:   { name: 'Ba lô',        icon: '🎒', price: 450 },
    wings:  { name: 'Cánh thiên thần', icon: '🪽', price: 1600, unlock: 'book' }, // Không bán: nhận khi hoàn thành Sổ sưu tầm
  },
});

export const DEFAULT_OUTFIT = Object.freeze({ style: 'short', hat: 'none', top: 'tee', acc: 'none' });

/** Tiệm Xinh trên đảo (đối xứng với quầy nước dừa). */
export const BOUTIQUE = Object.freeze({ x: 10.2, z: 9, reach: 3.2 });
export const isNearBoutique = (x, z, slack = 0) => Math.hypot(x - BOUTIQUE.x, z - BOUTIQUE.z) <= BOUTIQUE.reach + slack;

export const MAX_OWNED = 64;

const key = (slot, id) => `${slot}:${id}`;
const isSlot = (slot) => typeof slot === 'string' && Object.hasOwn(WARDROBE, slot);
export const wearable = (slot, id) => isSlot(slot) && typeof id === 'string' && Object.hasOwn(WARDROBE[slot], id);
export const wearPrice = (slot, id) => (wearable(slot, id) ? WARDROBE[slot][id].price : 0);

/** Đồ có sẵn (giá 0) luôn thuộc về người chơi, không cần lưu. */
export const owns = (profile, slot, id) => wearable(slot, id) && (WARDROBE[slot][id].price === 0 || profile.owned.includes(key(slot, id)));

/** Chỉ giữ lại đồ có thật và đúng ô; thứ tự theo danh mục. */
export function cleanOwned(list) {
  if (!Array.isArray(list)) return [];
  const set = new Set(list.filter((k) => typeof k === 'string'));
  const result = [];
  for (const slot of Object.keys(WARDROBE)) {
    for (const [id, item] of Object.entries(WARDROBE[slot])) {
      if (item.price > 0 && set.has(key(slot, id))) result.push(key(slot, id));
    }
  }
  return result.slice(0, MAX_OWNED);
}

/** Bộ đồ hợp lệ: ô nào không có hoặc chưa sở hữu thì về mặc định. */
export function cleanOutfit(outfit, profile) {
  const result = { ...DEFAULT_OUTFIT };
  for (const slot of Object.keys(WARDROBE)) {
    const id = outfit?.[slot];
    if (owns(profile, slot, id)) result[slot] = id;
  }
  return result;
}

/** Phần trang phục gắn vào appearance gửi cho mọi người chơi. */
export const outfitOf = (profile) => cleanOutfit(profile.outfit, profile);
/** Diện mạo phát cho cả đảo: trang phục + thú cưng đang đi cùng. */
export const lookOf = (profile) => ({ ...outfitOf(profile), pet: profile.pets?.active ?? null });

const fail = (error) => ({ ok: false, error });

export function buyWear(profile, slot, id) {
  if (!wearable(slot, id)) return fail('Món đồ này không có.');
  if (owns(profile, slot, id)) return fail('Bạn đã có món này rồi.');
  if (WARDROBE[slot][id].unlock) return fail('Món này không bán, hãy hoàn thành Sổ sưu tầm để nhận.');
  const price = WARDROBE[slot][id].price;
  if (profile.coins < price) return fail(`Chưa đủ vỏ sò (cần ${price} 🐚).`);
  if (profile.owned.length >= MAX_OWNED) return fail('Tủ đồ đã đầy.');
  profile.coins -= price;
  profile.owned = cleanOwned([...profile.owned, key(slot, id)]);
  return { ok: true, slot, id, price };
}

export function equipWear(profile, slot, id) {
  if (!wearable(slot, id)) return fail('Món đồ này không có.');
  if (!owns(profile, slot, id)) return fail('Bạn chưa mua món này.');
  profile.outfit = { ...outfitOf(profile), [slot]: id };
  return { ok: true, slot, id };
}

export const wardrobeValue = (profile) => profile.owned.reduce((sum, k) => {
  const [slot, id] = k.split(':');
  return sum + wearPrice(slot, id);
}, 0);

/** Tặng món đồ không qua mua (phần thưởng). */
export function grantWear(profile, slot, id) {
  if (!wearable(slot, id) || owns(profile, slot, id)) return;
  profile.owned = cleanOwned([...profile.owned, key(slot, id)]);
}
