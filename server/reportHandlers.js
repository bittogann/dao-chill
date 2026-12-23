// Người chơi báo cáo người khác trong cùng đảo. Bằng chứng là chat chung gần đây của người bị báo cáo do chính máy chủ giữ.
import { EVENTS } from '../shared/config.js';
import { REPORT_REASONS } from './Moderation.js';
import { RateLimiter } from './rateLimiter.js';
import { sanitizeNote } from './validation.js';

const reply = (ack, data) => { if (typeof ack === 'function') ack(data); };

export function createReportHandlers(io, socket, { manager, mod }) {
  const limiter = new RateLimiter(3, 0.02);
  socket.on(EVENTS.REPORT, (payload, ack) => {
    const room = manager.getRoomOf(socket.id);
    const me = room?.players.get(socket.id);
    if (!me?.profile) return reply(ack, { ok: false, error: 'Bạn chưa vào đảo.' });
    if (!limiter.tryTake()) return reply(ack, { ok: false, error: 'Bạn gửi nhiều báo cáo quá, hãy chờ một lát nhé.' });
    const to = payload?.id;
    const target = typeof to === 'string' && to !== socket.id ? room.players.get(to) : null;
    if (!target?.profile) return reply(ack, { ok: false, error: 'Bạn ấy không còn trên đảo.' });
    if (!Object.hasOwn(REPORT_REASONS, payload?.reason)) return reply(ack, { ok: false, error: 'Hãy chọn lý do báo cáo.' });
    const evidence = room.chatHistory
      .filter((m) => m.playerId === target.id)
      .slice(-10)
      .map(({ text, ts }) => ({ text, ts }));
    const result = mod.addReport({
      reporter: me.profile.id,
      reporterName: me.nickname,
      target: target.profile.id,
      targetName: target.nickname,
      room: room.id,
      reason: payload.reason,
      note: sanitizeNote(payload.note),
      evidence,
    });
    if (result.ok) io.to('admins').emit(EVENTS.ADMIN_ALERT, { reports: mod.db.get("SELECT COUNT(*) AS n FROM reports WHERE status = 'open'").n, text: `Báo cáo mới: ${target.nickname} (${REPORT_REASONS[payload.reason]})` });
    return reply(ack, result.ok ? { ok: true, message: 'Đã gửi báo cáo. Cảm ơn bạn đã giúp đảo an toàn hơn!' } : result);
  });
}
