// Chat riêng và chặn người chơi. Tin riêng chỉ chuyển thẳng tới người nhận, server không lưu và không ghi log.
import { EVENTS } from '../shared/config.js';
import { RateLimiter } from './rateLimiter.js';
import { canDm } from '../shared/legal.js';
import { sanitizeChat } from './validation.js';

export const MAX_BLOCKED = 200;
const reply = (ack, data) => { if (typeof ack === 'function') ack(data); };
const fail = (error) => ({ ok: false, error });

/** owner có đang chặn other không. */
export const blocks = (owner, other) => Boolean(owner?.profile?.blocked.includes(other?.profile?.id));

/** Những người trong đảo mà player đang chặn (id kết nối hiện tại). */
export const blockedIn = (room, player) => [...room.players.values()].filter((p) => blocks(player, p)).map((p) => p.id);

/** Gọi khi có người mới vào: ai từng chặn họ phải biết id mới để tiếp tục ẩn. */
export function announceArrival(io, room, newcomer) {
  for (const player of room.players.values()) {
    if (blocks(player, newcomer)) io.to(player.id).emit(EVENTS.DM_BLOCKED, { ids: blockedIn(room, player) });
  }
}

export function createDmHandlers(io, socket, { manager, store, mod }) {
  const sends = new RateLimiter(5, 1);
  const edits = new RateLimiter(6, 1);

  function on(event, limiter, handler) {
    socket.on(event, (payload, ack) => {
      const room = manager.getRoomOf(socket.id);
      const player = room?.players.get(socket.id);
      if (!player?.profile) return reply(ack, fail('Bạn chưa vào đảo.'));
      if (!limiter.tryTake()) return reply(ack, fail('Bạn thao tác nhanh quá, chậm lại chút nhé!'));
      const to = payload?.to ?? payload?.id;
      const other = typeof to === 'string' && to !== socket.id ? room.players.get(to) : null;
      if (!other?.profile) return reply(ack, fail('Bạn ấy không còn trên đảo.'));
      return handler({ room, player, other, payload }, ack);
    });
  }

  on(EVENTS.DM_SEND, sends, ({ player, other, payload }, ack) => {
    if (!canDm(player.profile.consent?.age)) return reply(ack, fail('Tin nhắn riêng đang tắt ở chế độ an toàn cho bạn dưới 16 tuổi.'));
    if (!canDm(other.profile.consent?.age)) return reply(ack, fail('Bạn ấy hiện không nhận tin nhắn riêng.'));
    const raw = sanitizeChat(payload.text);
    if (!raw) return reply(ack, fail('Tin nhắn trống.'));
    const spoken = mod ? mod.speak(player, raw) : { ok: true, text: raw, filtered: false, notice: null };
    if (!spoken.ok) return reply(ack, spoken);
    const { text } = spoken;
    if (blocks(player, other)) return reply(ack, fail('Bạn đang chặn người này. Bỏ chặn để nhắn tin.'));
    if (blocks(other, player)) return reply(ack, fail('Bạn ấy hiện không nhận tin nhắn của bạn.'));
    const message = { from: player.id, to: other.id, nickname: player.nickname, text, at: Date.now() };
    io.to(other.id).emit(EVENTS.DM_MESSAGE, message);
    return reply(ack, { ok: true, message, filtered: spoken.filtered, notice: spoken.notice });
  });

  on(EVENTS.DM_BLOCK, edits, ({ room, player, other, payload }, ack) => {
    const { profile } = player;
    if (other.profile.id === profile.id) return reply(ack, fail('Không thể tự chặn chính mình.'));
    const rest = profile.blocked.filter((id) => id !== other.profile.id);
    if (payload.blocked === true) rest.push(other.profile.id);
    profile.blocked = rest.slice(-MAX_BLOCKED);
    store.changed(profile);
    return reply(ack, { ok: true, ids: blockedIn(room, player) });
  });
}
