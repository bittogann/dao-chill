// Đồng ý điều khoản + nhóm tuổi, quyền xem / tải / xóa dữ liệu của chính mình.
import { EVENTS } from '../shared/config.js';
import { LEGAL, parseConsent, strictest } from '../shared/legal.js';
import { RateLimiter } from './rateLimiter.js';

const reply = (ack, data) => { if (typeof ack === 'function') ack(data); };
const fail = (error) => ({ ok: false, error });
export const NEED_CONSENT = 'Hãy đọc và đồng ý Điều khoản, Chính sách quyền riêng tư và chọn nhóm tuổi trước khi vào đảo.';

/**
 * Kiểm tra trước khi vào đảo. Trả về { ok, grant } với grant là đồng ý hợp lệ client vừa gửi (hoặc null),
 * hoặc { ok:false, needConsent:true } khi máy chủ bắt buộc đồng ý mà người chơi chưa có bản ghi nào còn hiệu lực.
 */
export function consentGate({ store, config, token, payload }) {
  const grant = parseConsent(payload?.consent);
  if (!config?.requireConsent) return { ok: true, grant };
  const who = store.accounts.idOf(token);
  const existing = who?.id ? store.profileById(who.id)?.consent : null;
  if (grant || existing?.v === LEGAL.version) return { ok: true, grant };
  return { ok: false, needConsent: true, error: NEED_CONSENT };
}

/** Ghi lại đồng ý lên hồ sơ. Nhóm tuổi chỉ được chặt hơn, không nới ra sau khi đã khai (muốn đổi phải xóa dữ liệu). */
export function applyConsent(profile, grant, store, now = Date.now()) {
  if (!profile || !grant) return;
  const age = strictest(profile.consent?.age, grant.age);
  if (profile.consent?.v === grant.v && profile.consent.age === age) return;
  profile.consent = { v: grant.v, at: now, age };
  store.changed(profile);
}

/** Bản xuất dữ liệu cá nhân: đúng những gì máy chủ đang lưu về người này. */
export function exportProfile(profile, now = Date.now()) {
  const { id, coins, rod, bag, dex, best, owned, outfit, friends, blocked, streak, book, home, pets, games, quests, consent } = profile;
  return { exportedAt: new Date(now).toISOString(), note: 'Dữ liệu Đảo Chill đang lưu về bạn. Tin nhắn riêng không được lưu. Chat chung chỉ giữ tạm trong bộ nhớ đảo.', id, coins, rod, bag, dex, best, owned, outfit, friends, blockedCount: blocked.length, streak, book, home, pets, games, quests, consent };
}

export function createLegalHandlers(io, socket, { manager, store, mod, metrics }) {
  const exports = new RateLimiter(LEGAL.exportLimit, 0.02);
  const deletes = new RateLimiter(4, 0.01);
  const me = () => manager.getRoomOf(socket.id)?.players.get(socket.id) ?? null;

  socket.on(EVENTS.ACCOUNT_EXPORT, (_payload, ack) => {
    const player = me();
    if (!player?.profile) return reply(ack, fail('Bạn chưa vào đảo.'));
    if (!exports.tryTake()) return reply(ack, fail('Thử lại sau ít phút nhé.'));
    return reply(ack, { ok: true, data: { ...exportProfile(player.profile), account: store.accounts.usernameOf(player.profile.id) ? { username: store.accounts.usernameOf(player.profile.id), note: 'Mật khẩu chỉ được lưu dưới dạng băm một chiều, không thể xem lại.' } : null } });
  });

  socket.on(EVENTS.ACCOUNT_DELETE, (payload, ack) => {
    const player = me();
    if (!player?.profile) return reply(ack, fail('Bạn chưa vào đảo.'));
    if (!deletes.tryTake()) return reply(ack, fail('Thử lại sau ít phút nhé.'));
    if (payload?.confirm !== 'XOA') return reply(ack, fail('Chưa xác nhận xóa.'));
    const { id } = player.profile;
    const nickname = player.nickname;
    store.deleteProfile(id);
    mod?.db.audit('hệ thống', 'account_deleted', { profile: id, name: nickname, by: 'chính chủ' });
    metrics?.count('accounts_deleted');
    reply(ack, { ok: true, message: 'Đã xóa dữ liệu của bạn.' });
    // Ngắt kết nối sau khi đã trả lời; hồ sơ trong bộ nhớ của phòng không còn được lưu lại
    setTimeout(() => socket.disconnect(true), 50).unref();
    return undefined;
  });
}
