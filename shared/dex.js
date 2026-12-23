// Ghi nhận loài đã gặp (không import gì khác để mọi module luật dùng được mà không vòng import).
export const NEW_TAG = ' 📖 Loài mới trong sổ!';

/** Ghi một loài vào sổ. Trả về true nếu là lần đầu. */
export function discover(profile, id) {
  const isNew = !profile.dex[id];
  profile.dex[id] = (profile.dex[id] ?? 0) + 1;
  return isNew;
}
