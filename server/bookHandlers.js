// Sổ sưu tầm: nhận thưởng khi đủ một trang hoặc cả sổ. Kiểm tra tiến độ trên server từ chính hồ sơ.
import { EVENTS } from '../shared/config.js';
import { claimBook } from '../shared/collection.js';
import { grantWear, lookOf } from '../shared/cosmetics.js';
import { publicProfile } from '../shared/economy.js';
import { RateLimiter } from './rateLimiter.js';

const reply = (ack, data) => { if (typeof ack === 'function') ack(data); };

export function createBookHandlers(io, socket, { manager, store }) {
  const limiter = new RateLimiter(8, 1);

  socket.on(EVENTS.BOOK_CLAIM, (payload, ack) => {
    const room = manager.getRoomOf(socket.id);
    const player = room?.players.get(socket.id);
    const profile = player?.profile;
    if (!profile) return reply(ack, { ok: false, error: 'Bạn chưa vào đảo.' });
    if (!limiter.tryTake()) return reply(ack, { ok: false, error: 'Chậm lại một chút nhé!' });
    const result = claimBook(profile, typeof payload?.page === 'string' ? payload.page : '', grantWear);
    if (result.ok) {
      store.changed(profile);
      player.appearance = { ...player.appearance, ...lookOf(profile) };
      io.to(`wallet:${profile.id}`).emit(EVENTS.PROFILE, { profile: publicProfile(profile) });
    }
    return reply(ack, { ...result, profile: publicProfile(profile) });
  });
}
