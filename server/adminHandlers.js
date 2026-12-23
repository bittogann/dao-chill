// Quản trị viên điều hành ngay trong game. Đăng nhập bằng ADMIN_TOKEN; từ đó kết nối này (và chỉ nó) có quyền quản trị.
// Quyền luôn được kiểm tra lại ở máy chủ cho từng thao tác, client chỉ là giao diện.
import { EVENTS } from '../shared/config.js';
import { RateLimiter } from './rateLimiter.js';

const reply = (ack, data) => { if (typeof ack === 'function') ack(data); };
const fail = (error) => ({ ok: false, error });
export const ADMIN_ROOM = 'admins';

/** Tên đóng vai quản trị: chỉ quản trị viên đã đăng nhập mới được dùng. */
export function looksOfficial(name) {
  const flat = String(name ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/đ/g, 'd').replace(/[^a-z0-9]/g, '');
  return /admin|quantri|quanly|moderator|dieuhanh|gamemaster|hotro|support|staff|^gm\d*$|^mod\d*$/.test(flat);
}

export function createAdminHandlers(io, socket, { manager, mod, db, adminCore: core, adminAuth: auth, metrics }) {
  const loginLimiter = new RateLimiter(3, 0.05);
  const limiter = new RateLimiter(20, 5);
  const me = () => manager.getRoomOf(socket.id)?.players.get(socket.id) ?? null;
  const by = () => `quản trị: ${me()?.nickname ?? 'ẩn danh'}`.slice(0, 40);
  const alert = (text) => io.to(ADMIN_ROOM).emit(EVENTS.ADMIN_ALERT, { reports: core.openReports(), text: text ?? null });

  function setBadge(on) {
    socket.data.admin = on;
    if (on) socket.join(ADMIN_ROOM); else socket.leave(ADMIN_ROOM);
    const room = manager.getRoomOf(socket.id);
    const player = room?.players.get(socket.id);
    if (!player) return;
    player.admin = on;
    io.to(room.id).emit(EVENTS.ADMIN_BADGE, { id: socket.id, admin: on });
  }

  socket.on('disconnect', () => { if (socket.data.admin) db.audit('hệ thống', 'admin_disconnect', { name: me()?.nickname }); });

  socket.on(EVENTS.ADMIN_LOGIN, (payload, ack) => {
    if (!auth.enabled) return reply(ack, fail('Máy chủ chưa bật công cụ quản trị (cần đặt ADMIN_TOKEN).'));
    if (!loginLimiter.tryTake()) return reply(ack, fail('Thử quá nhanh, chờ một lát nhé.'));
    const result = auth.check(payload?.token, socket.data.ip);
    if (!result.ok) return reply(ack, fail(result.error));
    setBadge(true);
    db.audit(by(), 'admin_login', { ip: mod.ipHash(socket.data.ip) });
    return reply(ack, { ok: true, reports: core.openReports(), sanctions: core.sanctions().length });
  });

  socket.on(EVENTS.ADMIN_ACT, (payload, ack) => {
    if (!socket.data.admin) { metrics?.count('admin_denied'); return reply(ack, fail('Bạn không có quyền quản trị.')); }
    if (!limiter.tryTake()) return reply(ack, fail('Chậm lại một chút.'));
    const body = payload && typeof payload === 'object' ? payload : {};
    const { action } = body;
    const who = by();

    // Không tự xử phạt chính mình
    const guard = () => {
      const t = core.target(body);
      if (t.error) return fail(t.error);
      if (t.here.some(({ player }) => player.id === socket.id) || t.profile === me()?.profile?.id) return fail('Bạn không thể tự xử phạt chính mình.');
      if (t.here.some(({ player }) => player.admin)) return fail('Không xử phạt quản trị viên khác trong game.');
      return null;
    };
    const punish = (kind) => {
      const refused = guard();
      if (refused) return refused;
      const result = core[kind](body, who);
      if (result.ok && Number.isInteger(body.reportId)) core.resolve(body.reportId, 'resolved', who);
      alert();
      const verb = { mute: 'Đã tắt tiếng', kick: 'Đã mời ra', ban: 'Đã cấm' }[kind];
      return { ...result, message: result.ok ? `${verb} ${result.name}.` : (result.error ?? 'Người này không còn trên đảo.') };
    };

    switch (action) {
      case 'overview':
        return reply(ack, { ok: true, reports: core.reports('open'), players: core.players(), sanctions: core.sanctions(), open: core.openReports() });
      case 'reports':
        return reply(ack, { ok: true, reports: core.reports(body.status) });
      case 'resolve': {
        const result = core.resolve(body.id, body.status, who);
        alert();
        return reply(ack, { ...result, open: core.openReports() });
      }
      case 'mute': case 'kick': case 'ban':
        return reply(ack, punish(action));
      case 'unsanction': {
        const result = core.unsanction(body.id, who);
        return reply(ack, { ...result, message: result.ok ? 'Đã gỡ hình phạt.' : 'Không tìm thấy hình phạt.' });
      }
      case 'notice': {
        const result = core.notice(body.text, who);
        return reply(ack, { ...result, message: result.ok ? 'Đã gửi thông báo toàn đảo.' : result.error });
      }
      case 'audit':
        return reply(ack, { ok: true, audit: core.audit() });
      case 'backup': {
        const result = core.backup();
        return reply(ack, { ...result, message: result.ok ? 'Đã sao lưu.' : 'Chưa sao lưu được (chưa cấu hình thư mục sao lưu).' });
      }
      case 'logout':
        setBadge(false);
        db.audit(who, 'admin_logout', {});
        return reply(ack, { ok: true });
      default:
        return reply(ack, fail('Thao tác không hợp lệ.'));
    }
  });
}
