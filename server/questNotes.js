// Cầu nối giữa các hành động đã được máy chủ xác nhận và nhiệm vụ hằng ngày.
// Client không bao giờ tự báo "đã làm xong": chỉ các handler gọi hàm này sau khi tự kiểm tra kết quả.
import { EVENTS } from '../shared/config.js';
import { noteQuest } from '../shared/quests.js';

/** Cộng tiến độ cho các nhiệm vụ cùng loại; báo cho người chơi khi vừa đạt đủ số lần. */
export function questNote(io, store, profile, kind, amount = 1, now = Date.now()) {
  if (!profile) return [];
  const done = noteQuest(profile, kind, amount, now);
  store.changed(profile);
  for (const quest of done) io.to(`wallet:${profile.id}`).emit(EVENTS.QUEST_DONE, quest);
  return done;
}
