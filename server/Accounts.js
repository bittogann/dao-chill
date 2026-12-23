// Tài khoản (tên đăng nhập + mật khẩu) gắn với một hồ sơ chơi.
// Mật khẩu chỉ lưu dạng băm scrypt có muối riêng. Người chơi chưa đăng ký vẫn chơi bằng "mã khách" như cũ.
// Hồ sơ đã có tài khoản chỉ vào được bằng mã phiên (liên kết) do máy chủ cấp khi đăng ký / đăng nhập; mã khách cũ của nó bị vô hiệu.
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt);
const TOKEN = /^[a-f0-9]{32}$/;
const KEY_LENGTH = 64;
const MAX_LINKS = 8; // Số thiết bị đăng nhập cùng lúc cho mỗi tài khoản
export const USERNAME = /^[a-z0-9][a-z0-9_.]{2,19}$/;
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 64;
const WEAK = new Set(['12345678', '123456789', '1234567890', '11111111', '00000000', 'password', 'password1', 'matkhau123', 'matkhau1234', 'qwertyui', 'qwerty123', 'abcd1234', 'iloveyou', 'daochill', 'daochill123']);

const sha = (text) => createHash('sha256').update(text).digest('hex');
export const publicIdOf = (token) => sha(token).slice(0, 16);
const fail = (error, extra = {}) => ({ ok: false, error, ...extra });

export const normalizeName = (name) => (typeof name === 'string' ? name.trim().toLowerCase() : '');

/** Trả lời lý do không hợp lệ (tiếng Việt) hoặc null nếu mật khẩu dùng được. */
export function passwordProblem(password, username = '') {
  if (typeof password !== 'string') return 'Hãy nhập mật khẩu.';
  if (password.length < PASSWORD_MIN) return `Mật khẩu cần ít nhất ${PASSWORD_MIN} ký tự.`;
  if (password.length > PASSWORD_MAX) return `Mật khẩu tối đa ${PASSWORD_MAX} ký tự.`;
  if (WEAK.has(password.toLowerCase()) || /^(.)\1+$/.test(password)) return 'Mật khẩu này quá dễ đoán, hãy chọn mật khẩu khác.';
  if (username && password.toLowerCase() === username) return 'Mật khẩu không được trùng tên đăng nhập.';
  return null;
}

export function usernameProblem(name) {
  if (!name) return 'Hãy nhập tên đăng nhập.';
  if (!USERNAME.test(name)) return 'Tên đăng nhập dài 3–20 ký tự, chỉ gồm chữ không dấu, số, dấu gạch dưới hoặc dấu chấm, và bắt đầu bằng chữ hoặc số.';
  return null;
}

async function derive(password, salt) {
  return (await scryptAsync(password.normalize('NFKC'), Buffer.from(salt, 'hex'), KEY_LENGTH)).toString('hex');
}

export class Accounts {
  constructor(db, { now = () => Date.now() } = {}) {
    this.db = db;
    this.now = now;
    // Dùng để tốn thời gian như thật khi tên đăng nhập không tồn tại (không lộ tên nào có tài khoản)
    this.decoy = { salt: randomBytes(16).toString('hex') };
  }

  /** Mã trong tay người chơi -> id hồ sơ. { id } | { locked: true } (hồ sơ đã có tài khoản mà mã là mã khách cũ) | null (mã sai định dạng). */
  idOf(token) {
    if (typeof token !== 'string' || !TOKEN.test(token)) return null;
    const hash = sha(token);
    const link = this.db.get('SELECT profile_id FROM links WHERE hash = ?', hash);
    if (link) return { id: link.profile_id, linked: true };
    const id = hash.slice(0, 16);
    if (this.db.get('SELECT 1 AS x FROM accounts WHERE profile_id = ?', id)) return { locked: true };
    return { id };
  }

  /** Ghi nhận phiên còn dùng (để dọn phiên bỏ quên). */
  touch(token) {
    if (typeof token === 'string' && TOKEN.test(token)) this.db.run('UPDATE links SET used_at = ? WHERE hash = ?', this.now(), sha(token));
  }

  usernameOf(profileId) {
    return this.db.get('SELECT name FROM accounts WHERE profile_id = ?', profileId)?.name ?? null;
  }

  has(profileId) { return Boolean(this.usernameOf(profileId)); }

  newLink(profileId) {
    const token = randomBytes(16).toString('hex');
    const now = this.now();
    this.db.run('INSERT INTO links (hash, profile_id, created_at, used_at) VALUES (?, ?, ?, ?)', sha(token), profileId, now, now);
    const extra = this.db.all('SELECT hash FROM links WHERE profile_id = ? ORDER BY used_at DESC LIMIT -1 OFFSET ?', profileId, MAX_LINKS);
    for (const row of extra) this.db.run('DELETE FROM links WHERE hash = ?', row.hash);
    return token;
  }

  /** Đăng ký cho hồ sơ của người đang cầm `token`. Trả về mã phiên mới: từ giờ client dùng mã này thay mã khách. */
  async register({ token, username, password }) {
    const name = normalizeName(username);
    const problem = usernameProblem(name) ?? passwordProblem(password, name);
    if (problem) return fail(problem);
    const who = this.idOf(token);
    if (!who?.id) return fail(who?.locked ? 'Nhân vật này đã có tài khoản rồi.' : 'Mã chơi không hợp lệ, hãy tải lại trang.');
    if (this.has(who.id)) return fail('Nhân vật này đã có tài khoản rồi.');
    if (this.db.get('SELECT 1 AS x FROM accounts WHERE name = ?', name)) return fail('Tên đăng nhập này đã có người dùng, hãy chọn tên khác.', { taken: true });
    const salt = randomBytes(16).toString('hex');
    const hash = await derive(password, salt);
    try {
      this.db.transaction(() => {
        this.db.run('INSERT INTO accounts (name, profile_id, salt, hash, created_at, last_login) VALUES (?, ?, ?, ?, ?, ?)', name, who.id, salt, hash, this.now(), this.now());
      });
    } catch {
      return fail('Tên đăng nhập này đã có người dùng, hãy chọn tên khác.', { taken: true });
    }
    return { ok: true, username: name, profileId: who.id, token: this.newLink(who.id) };
  }

  async verify(username, password) {
    const name = normalizeName(username);
    const row = USERNAME.test(name) && typeof password === 'string' && password.length <= 256 ? this.db.get('SELECT * FROM accounts WHERE name = ?', name) : null;
    const salt = row?.salt ?? this.decoy.salt;
    const hash = await derive(typeof password === 'string' ? password.slice(0, 256) : '', salt);
    if (!row) return null;
    const a = Buffer.from(hash, 'hex');
    const b = Buffer.from(row.hash, 'hex');
    return a.length === b.length && timingSafeEqual(a, b) ? row : null;
  }

  /** Đăng nhập: cấp mã phiên mới cho thiết bị này. */
  async login({ username, password }) {
    const row = await this.verify(username, password);
    if (!row) return fail('Sai tên đăng nhập hoặc mật khẩu.', { bad: true });
    this.db.run('UPDATE accounts SET last_login = ? WHERE name = ?', this.now(), row.name);
    return { ok: true, username: row.name, profileId: row.profile_id, token: this.newLink(row.profile_id) };
  }

  logout(token) {
    if (typeof token === 'string' && TOKEN.test(token)) this.db.run('DELETE FROM links WHERE hash = ?', sha(token));
    return { ok: true };
  }

  /** Đổi mật khẩu; mọi thiết bị khác bị đăng xuất, thiết bị đang dùng `token` giữ nguyên. */
  async changePassword({ token, oldPassword, newPassword }) {
    const who = this.idOf(token);
    const name = who?.linked ? this.usernameOf(who.id) : null;
    if (!name) return fail('Bạn chưa đăng nhập.');
    const row = await this.verify(name, oldPassword);
    if (!row) return fail('Mật khẩu hiện tại chưa đúng.', { bad: true });
    const problem = passwordProblem(newPassword, name);
    if (problem) return fail(problem);
    const salt = randomBytes(16).toString('hex');
    const hash = await derive(newPassword, salt);
    this.db.transaction(() => {
      this.db.run('UPDATE accounts SET salt = ?, hash = ? WHERE name = ?', salt, hash, name);
      this.db.run('DELETE FROM links WHERE profile_id = ? AND hash != ?', who.id, sha(token));
    });
    return { ok: true };
  }

  /** Xóa tài khoản và mọi phiên của hồ sơ (khi người chơi xóa dữ liệu). */
  removeProfile(profileId) {
    this.db.run('DELETE FROM accounts WHERE profile_id = ?', profileId);
    this.db.run('DELETE FROM links WHERE profile_id = ?', profileId);
  }
}

/** Giới hạn thử sai: theo tên đăng nhập và theo địa chỉ (băm) để chặn dò mật khẩu. */
export class FailureGuard {
  constructor({ max = 8, windowMs = 15 * 60_000, now = () => Date.now() } = {}) {
    Object.assign(this, { max, windowMs, now });
    this.hits = new Map();
  }

  #fresh(key) {
    const list = (this.hits.get(key) ?? []).filter((t) => this.now() - t < this.windowMs);
    if (list.length) this.hits.set(key, list); else this.hits.delete(key);
    return list;
  }

  blocked(...keys) { return keys.filter(Boolean).some((k) => this.#fresh(k).length >= this.max); }

  fail(...keys) {
    for (const key of keys.filter(Boolean)) this.hits.set(key, [...this.#fresh(key), this.now()]);
    if (this.hits.size > 20_000) this.hits.clear(); // Trần bộ nhớ
  }

  clear(...keys) { for (const key of keys.filter(Boolean)) this.hits.delete(key); }
}
