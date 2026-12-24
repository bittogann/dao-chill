// Nhiệm vụ hằng ngày: mỗi ngày 3 nhiệm vụ, mỗi người một bộ riêng. Thuần túy; máy chủ là nơi đếm tiến độ và trả thưởng.
// Ngày tính theo cùng múi giờ với quà đăng nhập (0 giờ giờ Việt Nam).
import { dayOf } from './streak.js';

/** Bốn nhóm; mỗi ngày bốc 3 nhóm khác nhau rồi mỗi nhóm một nhiệm vụ, để bộ nhiệm vụ luôn đa dạng. */
export const GROUPS = Object.freeze(['fish', 'farm', 'craft', 'fun']);

/** kind: loại sự kiện máy chủ báo; target: số lần; coins: thưởng. Chỉ dùng emoji đã có trong bộ icon. */
export const QUESTS = Object.freeze({
  fish3:    { group: 'fish',  kind: 'fish',    target: 3, coins: 45, icon: '🎣', text: 'Câu được 3 con cá' },
  fish5:    { group: 'fish',  kind: 'fish',    target: 5, coins: 70, icon: '🐟', text: 'Câu được 5 con cá' },
  rare1:    { group: 'fish',  kind: 'rare',    target: 1, coins: 60, icon: '🦈', text: 'Câu được 1 con cá hiếm' },
  plant2:   { group: 'farm',  kind: 'plant',   target: 2, coins: 35, icon: '🌱', text: 'Gieo 2 ô nấm' },
  harvest2: { group: 'farm',  kind: 'harvest', target: 2, coins: 50, icon: '🍄', text: 'Thu hoạch 2 cây nấm' },
  water3:   { group: 'farm',  kind: 'water',   target: 3, coins: 35, icon: '💧', text: 'Tưới nước cho 3 ô nấm' },
  cook2:    { group: 'craft', kind: 'cook',    target: 2, coins: 60, icon: '🍳', text: 'Nấu thành công 2 món' },
  bug4:     { group: 'craft', kind: 'bug',     target: 4, coins: 45, icon: '🦋', text: 'Bắt 4 con côn trùng' },
  shell6:   { group: 'craft', kind: 'shell',   target: 6, coins: 35, icon: '🐚', text: 'Nhặt 6 vỏ sò trên bãi biển' },
  game2:    { group: 'fun',   kind: 'game',    target: 2, coins: 40, icon: '🥥', text: 'Chơi 2 ván Hứng dừa' },
  gift1:    { group: 'fun',   kind: 'gift',    target: 1, coins: 35, icon: '🎁', text: 'Tặng quà cho một người chơi khác' },
});

export const QUEST_COUNT = 3;
export const BONUS = Object.freeze({ coins: 80 }); // Nhận đủ cả 3 nhiệm vụ

export const emptyQuests = () => ({ day: 0, ids: [], prog: [], claimed: [], bonus: 0 });

/** Dọn dữ liệu lưu (an toàn với dữ liệu hỏng). */
export function cleanQuests(raw) {
  const ids = Array.isArray(raw?.ids) ? raw.ids : [];
  const valid = Number.isSafeInteger(raw?.day) && raw.day > 0 && ids.length === QUEST_COUNT
    && new Set(ids).size === QUEST_COUNT && ids.every((id) => typeof id === 'string' && Object.hasOwn(QUESTS, id));
  if (!valid) return emptyQuests();
  const num = (v, max) => (Number.isSafeInteger(v) && v > 0 ? Math.min(v, max) : 0);
  return {
    day: raw.day,
    ids: [...ids],
    prog: ids.map((id, i) => num(raw.prog?.[i], QUESTS[id].target)),
    claimed: ids.map((_, i) => (raw.claimed?.[i] ? 1 : 0)),
    bonus: raw.bonus ? 1 : 0,
  };
}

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

function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Ba nhiệm vụ của một người trong một ngày: cố định, nên mở lại bao nhiêu lần cũng không đổi. */
export function pickQuests(profileId, day) {
  const random = rng(hash(`${profileId}:${day}`));
  const groups = [...GROUPS];
  const chosen = [];
  while (chosen.length < QUEST_COUNT) chosen.push(groups.splice(Math.floor(random() * groups.length), 1)[0]);
  return chosen.map((group) => {
    const pool = Object.keys(QUESTS).filter((id) => QUESTS[id].group === group);
    return pool[Math.floor(random() * pool.length)];
  });
}

const fresh = (profileId, day) => {
  const ids = pickQuests(profileId, day);
  return { day, ids, prog: ids.map(() => 0), claimed: ids.map(() => 0), bonus: 0 };
};

/** Bộ nhiệm vụ của hôm nay, không sửa hồ sơ (dùng để hiển thị). */
export function currentQuests(profile, now = Date.now()) {
  const today = dayOf(now);
  return profile.quests?.day === today ? profile.quests : fresh(profile.id, today);
}

/** Như trên nhưng ghi vào hồ sơ khi sang ngày mới (dùng khi cộng tiến độ hoặc nhận thưởng). */
export function ensureQuests(profile, now = Date.now()) {
  const today = dayOf(now);
  if (profile.quests?.day !== today) profile.quests = fresh(profile.id, today);
  return profile.quests;
}

/**
 * Máy chủ báo một việc vừa làm xong. Trả về danh sách nhiệm vụ vừa đạt đủ số lần.
 * @returns {{ id: string, text: string, icon: string }[]}
 */
export function noteQuest(profile, kind, amount = 1, now = Date.now()) {
  const state = ensureQuests(profile, now);
  const done = [];
  state.ids.forEach((id, i) => {
    const quest = QUESTS[id];
    if (quest.kind !== kind || state.prog[i] >= quest.target) return;
    state.prog[i] = Math.min(quest.target, state.prog[i] + amount);
    if (state.prog[i] >= quest.target) done.push({ id, text: quest.text, icon: quest.icon });
  });
  return done;
}

/** Nhận thưởng nhiệm vụ thứ `index` (0..2). Nhận đủ cả ba thì được thêm thưởng. */
export function claimQuest(profile, index, now = Date.now()) {
  if (!Number.isInteger(index) || index < 0 || index >= QUEST_COUNT) return { ok: false, error: 'Nhiệm vụ không hợp lệ.' };
  if (profile.quests?.day !== dayOf(now)) return { ok: false, error: 'Nhiệm vụ đã đổi sang ngày mới, mở lại bảng nhé.' };
  const state = profile.quests;
  const quest = QUESTS[state.ids[index]];
  if (state.claimed[index]) return { ok: false, error: 'Bạn đã nhận thưởng nhiệm vụ này rồi.' };
  if (state.prog[index] < quest.target) return { ok: false, error: 'Nhiệm vụ này chưa xong.' };
  state.claimed[index] = 1;
  let coins = quest.coins;
  let message = `Xong "${quest.text}": +${quest.coins} 🐚`;
  if (!state.bonus && state.claimed.every(Boolean)) {
    state.bonus = 1;
    coins += BONUS.coins;
    message += ` · Hoàn thành cả 3 nhiệm vụ: +${BONUS.coins} 🐚`;
  }
  profile.coins += coins;
  return { ok: true, coins, message, bonus: Boolean(state.bonus) };
}

/** Bản gửi cho client. */
export function questStatus(profile, now = Date.now()) {
  const state = currentQuests(profile, now);
  const quests = state.ids.map((id, i) => {
    const q = QUESTS[id];
    return { id, icon: q.icon, text: q.text, target: q.target, coins: q.coins, progress: state.prog[i], done: state.prog[i] >= q.target, claimed: Boolean(state.claimed[i]) };
  });
  return {
    quests,
    bonus: { coins: BONUS.coins, claimed: Boolean(state.bonus) },
    ready: quests.filter((q) => q.done && !q.claimed).length, // Số thưởng đang chờ nhận
  };
}
