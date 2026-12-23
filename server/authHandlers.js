// Đăng ký, đăng nhập, đăng xuất, đổi mật khẩu. Dùng được ở sảnh (chưa vào đảo).
// Chống dò mật khẩu: thử sai quá nhiều theo tên đăng nhập hoặc theo địa chỉ thì bị khóa tạm.
import { EVENTS } from '../shared/config.js';
import { LEGAL } from '../shared/legal.js';
import { FailureGuard, normalizeName } from './Accounts.js';
import { RateLimiter } from './rateLimiter.js';

const reply = (ack, data) => { if (typeof ack === 'function') ack(data); };
const fail = (error) => ({ ok: false, error });
const LOCKED = 'Bạn thử sai quá nhiều lần. Hãy chờ khoảng 15 phút rồi thử lại nhé.';

/** Phần dùng chung cho mọi kết nối (bộ đếm thử sai nằm ở đây, không theo từng socket). */
export function createAuthShared() {
  return {
    logins: new FailureGuard({ max: 8, windowMs: 15 * 60_000 }),
    signups: new FailureGuard({ max: 6, windowMs: 60 * 60_000 }), // Số tài khoản tạo mỗi giờ từ một địa chỉ
  };
}

export function createAuthHandlers(io, socket, { store, mod, metrics, authShared }) {
  const accounts = store.accounts;
  const own = new RateLimiter(4, 0.2); // Mỗi kết nối: 4 lần dồn, hồi 1 lần / 5 giây
  const ip = () => mod?.ipHash(socket.data.ip) ?? socket.data.ip ?? null;
  const consentOf = (profileId) => {
    const consent = store.profileById(profileId)?.consent;
    return consent?.v === LEGAL.version ? { v: consent.v, age: consent.age } : null;
  };

  socket.on(EVENTS.AUTH_REGISTER, async (payload, ack) => {
    if (!own.tryTake()) return reply(ack, fail('Bạn thao tác nhanh quá, chờ chút nhé!'));
    const address = ip() && `ip:${ip()}`;
    if (authShared.signups.blocked(address)) return reply(ack, fail('Từ mạng này đã tạo quá nhiều tài khoản trong một giờ. Hãy thử lại sau nhé.'));
    const result = await accounts.register({ token: payload?.token, username: payload?.username, password: payload?.password });
    if (!result.ok) return reply(ack, result);
    authShared.signups.fail(address); // Mỗi lần tạo thành công tính một lượt
    metrics?.count('accounts_created');
    return reply(ack, { ok: true, username: result.username, token: result.token });
  });

  socket.on(EVENTS.AUTH_LOGIN, async (payload, ack) => {
    if (!own.tryTake()) return reply(ack, fail('Bạn thao tác nhanh quá, chờ chút nhé!'));
    const name = normalizeName(payload?.username);
    const keys = [`u:${name}`, ip() && `ip:${ip()}`];
    if (authShared.logins.blocked(...keys)) { metrics?.count('login_locked'); return reply(ack, fail(LOCKED)); }
    const result = await accounts.login({ username: payload?.username, password: payload?.password });
    if (!result.ok) {
      authShared.logins.fail(...keys);
      metrics?.count('login_failed');
      return reply(ack, fail(result.error));
    }
    authShared.logins.clear(`u:${name}`);
    metrics?.count('logins');
    return reply(ack, { ok: true, username: result.username, token: result.token, consent: consentOf(result.profileId) });
  });

  socket.on(EVENTS.AUTH_LOGOUT, (payload, ack) => reply(ack, accounts.logout(payload?.token)));

  socket.on(EVENTS.AUTH_PASSWORD, async (payload, ack) => {
    if (!own.tryTake()) return reply(ack, fail('Bạn thao tác nhanh quá, chờ chút nhé!'));
    const who = accounts.idOf(payload?.token);
    const name = who?.linked ? accounts.usernameOf(who.id) : null;
    const keys = [name && `u:${name}`, ip() && `ip:${ip()}`];
    if (authShared.logins.blocked(...keys)) return reply(ack, fail(LOCKED));
    const result = await accounts.changePassword({ token: payload?.token, oldPassword: payload?.oldPassword, newPassword: payload?.newPassword });
    if (!result.ok && result.bad) authShared.logins.fail(...keys);
    else if (result.ok) authShared.logins.clear(...keys);
    return reply(ack, result.ok ? { ok: true } : fail(result.error));
  });
}
