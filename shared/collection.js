// Sổ sưu tầm: gặp lần đầu mỗi loài cá, côn trùng, món ăn, nấm thì được ghi vào sổ; đủ một trang thì nhận thưởng,
// đủ cả bốn trang thì nhận thêm món đồ chỉ có ở đây (Cánh thiên thần). Thuần túy; server quyết định.
import { BUGS } from './bugs.js';
import { DISHES } from './dishes.js';
import { FISH, MUSHROOMS } from './activities.js';
export { discover, NEW_TAG } from './dex.js';

const fishIds = Object.keys(FISH).filter((id) => !FISH[id].calm); // Chiếc ủng cũ không tính là loài cá

export const BOOK = Object.freeze({
  fish:     { name: 'Cá',        icon: '🐟', ids: fishIds,                    reward: { coins: 1200 } },
  bug:      { name: 'Côn trùng', icon: '🦋', ids: Object.keys(BUGS),          reward: { coins: 500 } },
  dish:     { name: 'Món ăn',    icon: '🍳', ids: Object.keys(DISHES),        reward: { coins: 400 } },
  mushroom: { name: 'Nấm',       icon: '🍄', ids: Object.keys(MUSHROOMS),     reward: { coins: 300 } },
});
export const PAGE_IDS = Object.freeze(Object.keys(BOOK));
/** Thưởng khi đã nhận đủ bốn trang. */
export const BOOK_ALL = Object.freeze({ coins: 2000, wear: Object.freeze({ slot: 'acc', id: 'wings' }) });
export const BOOK_PAGES = Object.freeze([...PAGE_IDS, 'all']);

/** Mọi thứ có thể ghi vào sổ (cũng là các khóa hợp lệ của profile.dex). */
export const COLLECTIBLES = Object.freeze({ ...FISH, ...BUGS, ...DISHES, ...MUSHROOMS });

export const cleanBook = (list) => (Array.isArray(list) ? BOOK_PAGES.filter((id) => list.includes(id)) : []);


/** Tiến độ từng trang và cả sổ. */
export function bookProgress(profile) {
  const claimed = profile.book ?? [];
  const pages = PAGE_IDS.map((id) => {
    const found = BOOK[id].ids.filter((x) => profile.dex[x]).length;
    const total = BOOK[id].ids.length;
    return { id, found, total, complete: found === total, claimed: claimed.includes(id) };
  });
  const found = pages.reduce((s, p) => s + p.found, 0);
  const total = pages.reduce((s, p) => s + p.total, 0);
  const allReady = pages.every((p) => p.claimed);
  return { pages, found, total, all: { ready: allReady, claimed: claimed.includes('all') } };
}

const fail = (error) => ({ ok: false, error });

/** Nhận thưởng một trang (hoặc 'all'). grant là hàm cấp đồ trang phục, để tránh vòng import. */
export function claimBook(profile, page, grant) {
  if (!BOOK_PAGES.includes(page)) return fail('Không có trang này.');
  const progress = bookProgress(profile);
  profile.book ??= [];
  if (profile.book.includes(page)) return fail('Bạn đã nhận thưởng trang này rồi.');
  if (page === 'all') {
    if (!progress.all.ready) return fail('Nhận thưởng đủ bốn trang trước nhé.');
    profile.coins += BOOK_ALL.coins;
    grant(profile, BOOK_ALL.wear.slot, BOOK_ALL.wear.id);
    profile.book = cleanBook([...profile.book, 'all']);
    return { ok: true, page, message: `Hoàn thành Sổ sưu tầm! +${BOOK_ALL.coins} 🐚 và 🪽 Cánh thiên thần, vào Tủ đồ để mặc.` };
  }
  if (!progress.pages.find((p) => p.id === page).complete) return fail('Trang này chưa đủ loài.');
  profile.coins += BOOK[page].reward.coins;
  profile.book = cleanBook([...profile.book, page]);
  return { ok: true, page, message: `Đủ trang ${BOOK[page].name}! +${BOOK[page].reward.coins} 🐚` };
}
