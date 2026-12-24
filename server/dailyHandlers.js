// Quà đăng nhập hằng ngày: xem tình trạng và nhận thưởng. Giờ lấy từ server, người chơi không thể tự khai ngày.
import { EVENTS } from '../shared/config.js';
import { publicProfile } from '../shared/economy.js';
import { claimQuest } from '../shared/quests.js';
import { claimDaily, dailyStatus } from '../shared/streak.js';
import { RateLimiter } from './rateLimiter.js';

const reply = (ack, data) => { if (typeof ack === 'function') ack(data); };

export function createDailyHandlers(io, socket, { manager, store, clock = Date.now }) {
  const limiter = new RateLimiter(4, 0.5);
  const questLimiter = new RateLimiter(8, 1);
  const profileOf = () => manager.getRoomOf(socket.id)?.players.get(socket.id)?.profile ?? null;

  socket.on(EVENTS.DAILY_INFO, (_payload, ack) => {
    const profile = profileOf();
    if (!profile) return reply(ack, { ok: false, error: 'Bạn chưa vào đảo.' });
    if (!limiter.tryTake()) return reply(ack, { ok: false, error: 'Chậm lại một chút nhé!' });
    return reply(ack, { ok: true, daily: dailyStatus(profile, clock()), profile: publicProfile(profile, clock()) }); // Kèm hồ sơ để bảng nhiệm vụ không bị cũ khi qua nửa đêm
  });

  socket.on(EVENTS.DAILY_CLAIM, (_payload, ack) => {
    const profile = profileOf();
    if (!profile) return reply(ack, { ok: false, error: 'Bạn chưa vào đảo.' });
    if (!limiter.tryTake()) return reply(ack, { ok: false, error: 'Chậm lại một chút nhé!' });
    const now = clock();
    const result = claimDaily(profile, now);
    if (result.ok) {
      store.changed(profile);
      io.to(`wallet:${profile.id}`).emit(EVENTS.PROFILE, { profile: publicProfile(profile) });
    }
    return reply(ack, { ...result, daily: dailyStatus(profile, now), profile: publicProfile(profile) });
  });

  socket.on(EVENTS.QUEST_CLAIM, (payload, ack) => {
    const profile = profileOf();
    if (!profile) return reply(ack, { ok: false, error: 'Bạn chưa vào đảo.' });
    if (!questLimiter.tryTake()) return reply(ack, { ok: false, error: 'Chậm lại một chút nhé!' });
    const result = claimQuest(profile, payload?.index, clock());
    if (result.ok) {
      store.changed(profile);
      io.to(`wallet:${profile.id}`).emit(EVENTS.PROFILE, { profile: publicProfile(profile, clock()) });
    }
    return reply(ack, { ...result, profile: publicProfile(profile, clock()) });
  });
}
