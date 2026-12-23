// Nấu ăn ở bếp lửa: công thức, nguyên liệu và trò chơi canh lửa. Thuần túy; server quyết định kết quả.
// Bấm "Lấy ra" đúng lúc món chín (cửa sổ vàng) thì được thưởng thêm; để quá lâu thì cháy mất.
import { FISH, ITEMS, MUSHROOMS } from './activities.js';
import { discover, NEW_TAG } from './dex.js';
import { DISHES } from './dishes.js';

export const FIRE = Object.freeze({ x: 0, z: 0 });
export const COOK = Object.freeze({
  reach: 2.6,            // Đứng cách lửa tối đa (bên ngoài vòng đá)
  window: 2000,          // Món chín rồi, còn bao lâu thì cháy
  perfect: [350, 1250],  // Khoảng "vàng ươm" tính từ lúc chín
  tolerance: 250,        // Bù độ trễ mạng
  bonusRate: 0.5,        // Thưởng thêm khi lấy đúng lúc, theo giá món
});

export const RECIPES = Object.freeze({
  grill:   { name: 'Cá nướng muối ớt', dish: 'grilledFish', cook: 7000, needs: [{ group: 'fish', n: 2 }], hint: 'Hai con cá bất kỳ (tự lấy loại rẻ nhất)' },
  skewer:  { name: 'Xiên nấm nướng',   dish: 'skewer',      cook: 6000, needs: [{ group: 'mushroom', n: 3 }], hint: 'Ba cây nấm bất kỳ (tự lấy loại rẻ nhất)' },
  soup:    { name: 'Súp nghêu dừa',    dish: 'soup',        cook: 9000, needs: [{ item: 'clam', n: 2 }, { item: 'coconut', n: 1 }], hint: 'Hai nghêu và một quả dừa' },
  honey:   { name: 'Dừa nướng mật ong', dish: 'honey',      cook: 8000, needs: [{ item: 'coconut', n: 1 }, { item: 'bee', n: 1 }], hint: 'Một quả dừa và một con ong mật' },
});

// Nhóm nguyên liệu "loại nào cũng được"; cá ủng cũ không ăn được
const GROUPS = Object.freeze({
  fish: Object.keys(FISH).filter((id) => !FISH[id].calm),
  mushroom: Object.keys(MUSHROOMS),
});

export const isNearFire = (x, z, slack = 0) => Math.hypot(x - FIRE.x, z - FIRE.z) <= COOK.reach + slack;
export const hasRecipe = (id) => typeof id === 'string' && Object.hasOwn(RECIPES, id);

const fail = (error) => ({ ok: false, error });

/** Chọn nguyên liệu từ balo (loại rẻ nhất trước). Trả về { ok, take: { id: số lượng } } hoặc lý do thiếu. */
export function planIngredients(bag, recipeId) {
  if (!hasRecipe(recipeId)) return fail('Không có công thức này.');
  const left = { ...bag };
  const take = {};
  for (const need of RECIPES[recipeId].needs) {
    const ids = need.group ? [...GROUPS[need.group]].sort((a, b) => ITEMS[a].price - ITEMS[b].price) : [need.item];
    let want = need.n;
    for (const id of ids) {
      const n = Math.min(want, left[id] ?? 0);
      if (n > 0) { take[id] = (take[id] ?? 0) + n; left[id] -= n; want -= n; }
      if (want === 0) break;
    }
    if (want > 0) return fail('Thiếu nguyên liệu.');
  }
  return { ok: true, take };
}

/** Số phần còn thiếu của mỗi yêu cầu, để giao diện báo "có 1/2". */
export function haveFor(bag, recipeId) {
  return RECIPES[recipeId].needs.map((need) => {
    const ids = need.group ? GROUPS[need.group] : [need.item];
    const have = ids.reduce((sum, id) => sum + (bag[id] ?? 0), 0);
    const label = need.group === 'fish' ? 'cá' : need.group === 'mushroom' ? 'nấm' : `${ITEMS[need.item].icon} ${ITEMS[need.item].name}`;
    return { label, have: Math.min(have, need.n), need: need.n };
  });
}

export function startCook(profile, recipeId) {
  const plan = planIngredients(profile.bag, recipeId);
  if (!plan.ok) return plan;
  for (const [id, n] of Object.entries(plan.take)) {
    profile.bag[id] -= n;
    if (!profile.bag[id]) delete profile.bag[id];
  }
  return plan;
}

export function refund(profile, take) {
  for (const [id, n] of Object.entries(take)) profile.bag[id] = (profile.bag[id] ?? 0) + n;
}

/** Các mốc thời gian (ms từ lúc bắt đầu) theo công thức; scale chỉ để chạy test nhanh. */
export function timeline(recipeId, scale = 1) {
  const ready = RECIPES[recipeId].cook * scale;
  return {
    ready,
    perfect: [ready + COOK.perfect[0] * scale, ready + COOK.perfect[1] * scale],
    burn: ready + COOK.window * scale,
  };
}

/** raw (chưa chín) | good | perfect | burnt, có bù độ trễ mạng. */
export function cookPhase(recipeId, elapsed, scale = 1) {
  const t = timeline(recipeId, scale);
  const slack = COOK.tolerance * scale;
  if (elapsed < t.ready - slack) return 'raw';
  if (elapsed > t.burn + slack) return 'burnt';
  if (elapsed >= t.perfect[0] - slack && elapsed <= t.perfect[1] + slack) return 'perfect';
  return 'good';
}

/** Lấy món ra: ghi vào balo, thưởng thêm nếu đúng lúc. */
export function finishCook(profile, recipeId, elapsed, scale = 1) {
  const phase = cookPhase(recipeId, elapsed, scale);
  if (phase === 'raw') return { ok: false, raw: true, error: 'Chưa chín, đợi thêm chút nhé!' };
  if (phase === 'burnt') return { ok: false, burnt: true, error: 'Cháy khét rồi! Lần sau lấy ra sớm hơn nhé.' };
  const id = RECIPES[recipeId].dish;
  const dish = DISHES[id];
  const bonus = phase === 'perfect' ? Math.round(dish.price * COOK.bonusRate) : 0;
  profile.bag[id] = (profile.bag[id] ?? 0) + 1;
  profile.coins += bonus;
  const isNew = discover(profile, id);
  return {
    ok: true, dish: id, perfect: phase === 'perfect', bonus, isNew,
    message: (phase === 'perfect' ? `Vàng ươm! ${dish.icon} ${dish.name} hoàn hảo, thưởng +${bonus} 🐚` : `Xong rồi! ${dish.icon} ${dish.name}`) + (isNew ? NEW_TAG : ''),
  };
}
