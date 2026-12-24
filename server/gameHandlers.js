// Trò chơi nhỏ: máy chủ cấp ván (hạt giống + giờ bắt đầu), nhận điểm, kiểm tra rồi trả thưởng.
import { randomInt } from 'node:crypto';
import { EVENTS } from '../shared/config.js';
import { publicProfile } from '../shared/economy.js';
import { GAME, makeRound, maxScore, playsLeft, settle } from '../shared/minigame.js';
import { questNote } from './questNotes.js';
import { RateLimiter } from './rateLimiter.js';

const reply = (ack, data) => { if (typeof ack === 'function') ack(data); };
const fail = (error, extra = {}) => ({ ok: false, error, ...extra });

export function createGameHandlers(io, socket, { manager, store, metrics, clock = Date.now }) {
  const limiter = new RateLimiter(4, 0.2);
  let session = null; // { seed, startedAt, max }
  const profileOf = () => manager.getRoomOf(socket.id)?.players.get(socket.id)?.profile ?? null;

  socket.on(EVENTS.GAME_START, (_payload, ack) => {
    const profile = profileOf();
    if (!profile) return reply(ack, fail('Bạn chưa vào đảo.'));
    if (!limiter.tryTake()) return reply(ack, fail('Chậm lại một chút nhé!'));
    const left = playsLeft(profile.games, clock());
    session = null;
    // Hết lượt vẫn cho chơi cho vui, nhưng không có thưởng (nói rõ trước khi chơi)
    const seed = randomInt(1, 2 ** 31);
    session = { seed, startedAt: clock(), max: maxScore(makeRound(seed)) };
    return reply(ack, { ok: true, seed, duration: GAME.duration, left, rewarded: left > 0 });
  });

  socket.on(EVENTS.GAME_FINISH, (payload, ack) => {
    const profile = profileOf();
    if (!profile) return reply(ack, fail('Bạn chưa vào đảo.'));
    if (!limiter.tryTake()) return reply(ack, fail('Chậm lại một chút nhé!'));
    const mine = session;
    session = null; // Mỗi ván chỉ nộp điểm một lần
    if (!mine) return reply(ack, fail('Ván chơi này không còn hiệu lực.'));
    const now = clock();
    const score = payload?.score;
    if (!Number.isSafeInteger(score) || score < 0) return reply(ack, fail('Điểm không hợp lệ.'));
    if (now - mine.startedAt < GAME.duration - GAME.graceMs) { metrics?.count('minigame_early'); return reply(ack, fail('Ván chơi chưa kết thúc.')); }
    if (score > mine.max) { metrics?.count('minigame_overscore'); return reply(ack, fail('Điểm không hợp lệ.')); }
    const result = settle(profile, score, now);
    questNote(io, store, profile, 'game', 1, now);
    store.changed(profile);
    metrics?.count('minigame_plays');
    io.to(`wallet:${profile.id}`).emit(EVENTS.PROFILE, { profile: publicProfile(profile) });
    return reply(ack, { ok: true, score, ...result, best: profile.games.best, profile: publicProfile(profile) });
  });

  socket.on('disconnect', () => { session = null; });
}
