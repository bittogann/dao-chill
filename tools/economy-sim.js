// Mô phỏng thu nhập để cân bằng game: node tools/economy-sim.js
// Dùng đúng bảng số và hàm tính của game (shared/), chỉ giả định thêm nhịp thao tác của một người chơi tập trung.
// Mục tiêu thiết kế (vỏ sò mỗi phút chơi thật): câu cá ~40, bắt côn trùng ~30, trồng nấm 4 ô ~25 (phần lớn là chờ),
// nấu ăn cộng thêm giá trị cho nguyên liệu rẻ. Trọn bộ tủ đồ ≈ 5-6 giờ chơi, món đầu tiên mua được trong ~5 phút.
import { FARM, FISH, FISHING, ITEMS, MUSHROOMS, ECONOMY } from '../shared/activities.js';
import { BUG, BUG_SPOTS, BUG_TABLE, BUGS, rollBug } from '../shared/bugs.js';
import { COOK, RECIPES } from '../shared/cooking.js';
import { DISHES } from '../shared/dishes.js';
import { WARDROBE } from '../shared/cosmetics.js';
import { awardCatch, bagValue, createProfile, rollFish } from '../shared/economy.js';
import { MOVEMENT } from '../shared/config.js';
import { REWARDS } from '../shared/streak.js';

// Giả định về nhịp thao tác (giây)
const A = {
  aim: 2.5,          // Chỉnh lực ném
  reactionBite: 0.6, // Giật cần khi cá cắn
  fight: 6,          // Giằng co trung bình
  recast: 2,         // Thu cá và chuẩn bị ném lại
  fishSkill: 0.92,   // Tỷ lệ không hụt nhịp giật
  cleanRate: 0.5,    // Tỉ lệ giằng co sạch (thưởng +25%)
  bugAction: 1.2,    // Bấm bắt
  plotVisit: 2.5,    // Đi tới ô + bấm
};
const rng = Math.random;
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

// ---------- Câu cá ----------
function fishing({ pro, deep = false, power = 0.85, n = 60_000 }) {
  const profile = createProfile('sim');
  profile.rod = pro ? 1 : 0;
  let seconds = 0;
  let value = 0;
  for (let i = 0; i < n; i += 1) {
    const wait = (FISHING.castDelay[0] + FISHING.castDelay[1]) / 2000 * (pro ? 0.75 : 1) + (FISHING.maxNibbles / 2) * ((FISHING.gap[0] + FISHING.gap[1]) / 2000);
    seconds += A.aim + wait + A.reactionBite + A.recast;
    const id = rollFish({ rod: profile.rod, deep, power }, rng);
    const win = A.fishSkill * (1 - 0.5 * FISH[id].difficulty);
    if (rng() > win) continue; // Cá thoát
    seconds += A.fight;
    const before = profile.coins;
    awardCatch(profile, id, rng() ** 1.6, rng() < A.cleanRate);
    value += profile.coins - before + FISH[id].price;
  }
  return { perMin: (value / seconds) * 60, perCatch: value / n, secPerAttempt: seconds / n };
}

// ---------- Côn trùng ----------
const speed = MOVEMENT.WALK_SPEED; // Đi nhẹ mới bắt được
function bugs({ minutes = 30, players = 1 }) {
  // Mô phỏng một người đi tuyến gần nhất; (players - 1) người khác cũng hái ngẫu nhiên làm cạn nguồn.
  const spots = BUG_SPOTS.map((s) => ({ ...s, type: rollBug(s.kind), readyAt: 0 }));
  let t = 0;
  let pos = { x: 0, z: 12 };
  let value = 0;
  const end = minutes * 60;
  const othersRate = (players - 1) * 0.1; // Mỗi người khác hái ~1 con mỗi 10 giây
  let nextOther = 1 / Math.max(othersRate, 1e-9);
  while (t < end) {
    while (othersRate && nextOther < t) {
      const free = spots.filter((s) => s.readyAt <= nextOther);
      if (free.length) { const s = free[Math.floor(rng() * free.length)]; s.readyAt = nextOther + BUG.respawn / 1000; s.type = rollBug(s.kind); }
      nextOther += 1 / othersRate;
    }
    const ready = spots.filter((s) => s.readyAt <= t);
    if (!ready.length) { t = Math.min(...spots.map((s) => s.readyAt)); continue; }
    ready.sort((a, b) => Math.hypot(a.x - pos.x, a.z - pos.z) - Math.hypot(b.x - pos.x, b.z - pos.z));
    const s = ready[0];
    t += Math.hypot(s.x - pos.x, s.z - pos.z) / speed + A.bugAction;
    pos = s;
    if (s.readyAt > t) continue;
    value += BUGS[s.type].price;
    s.readyAt = t + BUG.respawn / 1000;
    s.type = rollBug(s.kind);
  }
  return { perMin: (value / end) * 60, perBug: value / Math.max(1, (value / (value / end)) ), supplyPerMin: (BUG_SPOTS.length / (BUG.respawn / 1000)) * 60 };
}

// ---------- Trồng nấm (4 ô, người chơi tưới ngay sau khi gieo) ----------
function farm(type) {
  const m = MUSHROOMS[type];
  const wall = (m.grow * (1 - FARM.waterCut)) / 1000 + A.plotVisit; // Từ lúc tưới đến lúc hái xong ô, rồi gieo lại
  const attention = A.plotVisit * 3;                                  // Gieo + tưới + hái
  const cycle = Math.max(wall + A.plotVisit * 2, attention * FARM.maxPerPlayer); // Cạnh tranh thời gian của người chơi
  const profit = m.price * (1 + FARM.bonusChance) - m.cost;
  return { perMin: ((FARM.maxPerPlayer * profit) / cycle) * 60, attentionShare: (attention * FARM.maxPerPlayer) / cycle };
}

// ---------- Nấu ăn: giá trị cộng thêm so với bán thẳng nguyên liệu ----------
function cooking() {
  const rows = [];
  for (const [id, r] of Object.entries(RECIPES)) {
    const dish = DISHES[r.dish];
    const perfect = 0.6; // Người chơi tập trung lấy đúng lúc
    const gain = dish.price + perfect * Math.round(dish.price * COOK.bonusRate);
    // Chi phí nguyên liệu = giá bán của loại rẻ nhất dùng được
    const cost = r.needs.reduce((sum, need) => {
      const price = need.group === 'fish' ? Math.min(...Object.values(FISH).filter((f) => !f.calm).map((f) => f.price)) : need.group === 'mushroom' ? Math.min(...Object.values(MUSHROOMS).map((x) => x.price)) : ITEMS[need.item].price;
      return sum + price * need.n;
    }, 0);
    rows.push({ recipe: id, ingredients: cost, dish: Math.round(gain), net: Math.round(gain - cost), x: (gain / cost).toFixed(1), sec: r.cook / 1000 });
  }
  return rows;
}

const fmt = (n) => Math.round(n).toString().padStart(4);
console.log('=== Thu nhập (🐚 / phút chơi tập trung) ===');
const f1 = fishing({ pro: false });
const f2 = fishing({ pro: true });
const f3 = fishing({ pro: true, deep: true, power: 0.85 });
console.log(`Câu cá cần thường      ${fmt(f1.perMin)}   (${f1.perCatch.toFixed(1)} 🐚/lượt, ${f1.secPerAttempt.toFixed(0)}s/lượt)`);
console.log(`Câu cá cần xịn         ${fmt(f2.perMin)}`);
console.log(`Câu ở cuối cầu cảng    ${fmt(f3.perMin)}`);
for (const p of [1, 6, 15]) {
  const b = bugs({ players: p });
  console.log(`Côn trùng, ${String(p).padStart(2)} người/đảo ${fmt(b.perMin)}   (nguồn tối đa ${b.supplyPerMin.toFixed(1)} con/phút cả đảo)`);
}
for (const type of Object.keys(MUSHROOMS)) {
  const x = farm(type);
  console.log(`Nấm ${type.padEnd(9)} 4 ô      ${fmt(x.perMin)}   (chiếm ${(x.attentionShare * 100).toFixed(0)}% thời gian tay)`);
}
console.log('\n=== Nấu ăn (giá trị cộng thêm trên nguyên liệu rẻ nhất) ===');
for (const r of cooking()) console.log(`${r.recipe.padEnd(7)} nguyên liệu ${fmt(r.ingredients)} -> món ${fmt(r.dish)} (x${r.x}, lãi ${fmt(r.net)}, ${r.sec}s)`);

// ---------- Tiến trình mua đồ ----------
const REAL = 0.6; // Người chơi thật mất thời gian đi lại, nhìn ngó, hụt nhịp so với người chơi tập trung
const baseline = REAL * (f2.perMin + bugs({ players: 6 }).perMin) / 2; // Trộn các hoạt động
console.log(`\nThu nhập thực tế (đã nhân hiệu suất 0.6) ≈ ${baseline.toFixed(0)} 🐚/phút`);
const daily = mean(REWARDS.map((r) => r.coins + Object.entries(r.items).reduce((s, [id, n]) => s + ITEMS[id].price * n, 0)));
console.log(`Quà đăng nhập trung bình ≈ ${daily.toFixed(0)} 🐚/ngày (= ${(daily / baseline).toFixed(1)} phút chơi)`);
const items = Object.entries(WARDROBE).flatMap(([slot, list]) => Object.entries(list).filter(([, v]) => v.price > 0 && !v.unlock).map(([id, v]) => ({ slot, id, name: v.name, price: v.price })));
const total = items.reduce((s, i) => s + i.price, 0);
const cheapest = Math.min(...items.map((i) => i.price));
console.log(`\n=== Tủ đồ: ${items.length} món, tổng ${total} 🐚 ===`);
console.log(`Món rẻ nhất ${cheapest} 🐚: ${(cheapest / baseline).toFixed(1)} phút chơi (đăng nhập ngày đầu: ${(ECONOMY.startCoins + REWARDS[0].coins) >= cheapest ? 'mua được ngay' : 'chưa đủ'})`);
for (const i of [...items].sort((a, b) => a.price - b.price)) console.log(`  ${i.slot.padEnd(5)} ${i.name.padEnd(16)} ${String(i.price).padStart(5)} 🐚  ~${(i.price / baseline).toFixed(0).padStart(3)} phút`);
console.log(`Trọn bộ: ${(total / baseline / 60).toFixed(1)} giờ chơi tập trung; nếu mỗi ngày chơi 30 phút + quà đăng nhập: ${Math.ceil(total / (baseline * 30 + daily))} ngày`);
console.log(`Cần câu xịn ${ECONOMY.proRodPrice} 🐚: ${(ECONOMY.proRodPrice / f1.perMin).toFixed(1)} phút câu cá`);
