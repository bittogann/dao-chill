// Cơ sở dữ liệu SQLite (node:sqlite có sẵn trong Node, không cần cài thêm): tiến trình, vườn nấm, báo cáo, xử phạt, nhật ký.
// Mọi lệnh đều dùng tham số (?), không ghép chuỗi từ dữ liệu người chơi.
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';

const SCHEMA_VERSION = 1;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS profiles (
  id TEXT PRIMARY KEY,
  data TEXT NOT NULL,
  last_seen INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS profiles_last_seen ON profiles (last_seen);
CREATE TABLE IF NOT EXISTS gardens (room TEXT PRIMARY KEY, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  reporter TEXT NOT NULL,
  target TEXT NOT NULL,
  target_name TEXT NOT NULL,
  reporter_name TEXT NOT NULL,
  room TEXT NOT NULL,
  reason TEXT NOT NULL,
  note TEXT NOT NULL,
  evidence TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  handled_by TEXT
);
CREATE INDEX IF NOT EXISTS reports_status ON reports (status, at);
CREATE INDEX IF NOT EXISTS reports_target ON reports (target, at);
CREATE TABLE IF NOT EXISTS sanctions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK (kind IN ('mute', 'ban')),
  profile TEXT NOT NULL,
  ip TEXT,
  name TEXT NOT NULL,
  reason TEXT NOT NULL,
  at INTEGER NOT NULL,
  until INTEGER,
  by TEXT NOT NULL,
  revoked INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS sanctions_profile ON sanctions (profile, revoked);
CREATE INDEX IF NOT EXISTS sanctions_ip ON sanctions (ip, revoked);
CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  detail TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS audit_at ON audit (at);
CREATE TABLE IF NOT EXISTS accounts (
  name TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL UNIQUE,
  salt TEXT NOT NULL,
  hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_login INTEGER
);
CREATE TABLE IF NOT EXISTS links (
  hash TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  used_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS links_profile ON links (profile_id);
`;

export class GameDatabase {
  /** @param {string|null} file null = cơ sở dữ liệu trong bộ nhớ (dùng cho test). */
  constructor(file = null) {
    this.file = file;
    if (file) mkdirSync(path.dirname(file), { recursive: true });
    this.sql = new Map();
    this.db = new DatabaseSync(file ?? ':memory:');
    if (file) {
      this.db.exec('PRAGMA journal_mode = WAL');
      this.db.exec('PRAGMA synchronous = NORMAL');
    }
    this.db.exec('PRAGMA busy_timeout = 3000');
    this.db.exec(SCHEMA);
    this.setMeta('schema', String(SCHEMA_VERSION));
  }

  prepare(text) {
    let statement = this.sql.get(text);
    if (!statement) { statement = this.db.prepare(text); this.sql.set(text, statement); }
    return statement;
  }

  run(text, ...params) { return this.prepare(text).run(...params); }
  get(text, ...params) { return this.prepare(text).get(...params) ?? null; }
  all(text, ...params) { return this.prepare(text).all(...params); }

  transaction(work) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  getMeta(key) { return this.get('SELECT value FROM meta WHERE key = ?', key)?.value ?? null; }
  setMeta(key, value) { this.run('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', key, value); }

  audit(actor, action, detail = {}) {
    this.run('INSERT INTO audit (at, actor, action, detail) VALUES (?, ?, ?, ?)', Date.now(), String(actor).slice(0, 64), action, JSON.stringify(detail).slice(0, 2000));
  }

  /**
   * Sao lưu nhất quán, không cần dừng game (VACUUM INTO). Giữ `keep` bản mới nhất.
   * @returns {string|null} đường dẫn bản sao lưu
   */
  backup(dir, { keep = 14, now = new Date() } = {}) {
    if (!this.file) return null;
    mkdirSync(dir, { recursive: true });
    const stamp = now.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
    let target = path.join(dir, `dao-chill-${stamp}.db`);
    for (let i = 2; existsSync(target); i += 1) target = path.join(dir, `dao-chill-${stamp}-${i}.db`);
    this.db.exec(`VACUUM INTO '${target.replaceAll("'", "''")}'`);
    const files = readdirSync(dir).filter((f) => /^dao-chill-.*\.db$/.test(f))
      .map((f) => ({ f, t: statSync(path.join(dir, f)).mtimeMs }))
      .sort((a, b) => b.t - a.t);
    for (const { f } of files.slice(keep)) rmSync(path.join(dir, f), { force: true });
    return target;
  }

  /** Chụp một bản nhất quán ra `file` (VACUUM INTO), dùng cho sao lưu đám mây. */
  snapshotTo(file) {
    rmSync(file, { force: true });
    this.db.exec(`VACUUM INTO '${file.replaceAll("'", "''")}'`);
    return file;
  }

  /** Xóa người chơi không quay lại sau `days` ngày. */
  prune(days, now = Date.now()) {
    if (!(days > 0)) return 0;
    const cut = now - days * 86_400_000;
    const removed = Number(this.run('DELETE FROM profiles WHERE last_seen < ?', cut).changes);
    // Tài khoản của hồ sơ đã bị dọn (và phiên đăng nhập của nó) cũng bị dọn theo
    this.run('DELETE FROM accounts WHERE created_at < ? AND profile_id NOT IN (SELECT id FROM profiles)', cut);
    this.run('DELETE FROM links WHERE profile_id NOT IN (SELECT profile_id FROM accounts) OR used_at < ?', cut);
    return removed;
  }

  /** Xóa dữ liệu quá hạn lưu giữ: báo cáo đã xử lý, hình phạt đã hết hạn / đã gỡ và nhật ký quản trị. Trả về số dòng đã xóa. */
  purge({ reportDays, sanctionDays, auditDays }, now = Date.now()) {
    const cut = (days) => now - days * 86_400_000;
    let removed = 0;
    if (reportDays > 0) removed += Number(this.run("DELETE FROM reports WHERE status != 'open' AND at < ?", cut(reportDays)).changes);
    if (sanctionDays > 0) removed += Number(this.run('DELETE FROM sanctions WHERE at < ? AND (revoked = 1 OR (until IS NOT NULL AND until < ?))', cut(sanctionDays), cut(sanctionDays)).changes);
    if (auditDays > 0) removed += Number(this.run('DELETE FROM audit WHERE at < ?', cut(auditDays)).changes);
    return removed;
  }

  close() {
    this.sql.clear();
    this.db.close();
  }
}

/** Đổi tệp JSON cũ sang tên .migrated sau khi đã nhập, để lần sau không nhập lại. */
export function markMigrated(file) {
  renameSync(file, `${file}.migrated`);
}
