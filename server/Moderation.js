// Báo cáo, tắt tiếng, cấm và nhật ký quản trị. Mọi thứ lưu trong cơ sở dữ liệu nên còn nguyên sau khi khởi động lại.
import { createHmac, randomBytes } from 'node:crypto';
import { REPORT_REASONS } from '../shared/config.js';
import { createFilter } from './profanity.js';

export { REPORT_REASONS };

const IP_BAN_MS = 24 * 3_600_000; // Cấm theo địa chỉ mạng chỉ kéo dài tối đa một ngày để đỡ ảnh hưởng người dùng chung mạng
const STRIKE_WINDOW = 5 * 60_000;
const STRIKE_LIMIT = 4;
const AUTO_MUTE_MS = 5 * 60_000;

export class Moderation {
  constructor(db, { filter = createFilter(), metrics = null } = {}) {
    this.db = db;
    this.filter = filter;
    this.metrics = metrics;
    let secret = db.getMeta('ip_secret');
    if (!secret) { secret = randomBytes(24).toString('hex'); db.setMeta('ip_secret', secret); }
    this.secret = secret;
    this.strikes = new Map(); // id hồ sơ -> các lần bị lọc gần đây
  }

  /** Không lưu địa chỉ IP thô, chỉ lưu bản băm có khóa bí mật. */
  ipHash(ip) {
    return ip ? createHmac('sha256', this.secret).update(String(ip)).digest('hex').slice(0, 20) : null;
  }

  // ---------- Xử phạt ----------
  /** Hình phạt còn hiệu lực của một hồ sơ (và địa chỉ mạng với lệnh cấm). */
  active(kind, { profile, ip = null }, now = Date.now()) {
    const row = this.db.get(
      `SELECT * FROM sanctions WHERE kind = ? AND revoked = 0 AND (until IS NULL OR until > ?)
         AND (profile = ? OR (? = 'ban' AND ip IS NOT NULL AND ip = ? AND at > ?))
       ORDER BY id DESC LIMIT 1`,
      kind, now, profile ?? '', kind, ip ?? '', now - IP_BAN_MS,
    );
    return row;
  }

  sanction({ kind, profile, ip = null, name, reason, minutes = null, by }) {
    const now = Date.now();
    const until = Number.isFinite(minutes) && minutes > 0 ? now + minutes * 60_000 : null;
    const cleanReason = String(reason ?? '').slice(0, 200) || 'Vi phạm nội quy';
    const result = this.db.run(
      'INSERT INTO sanctions (kind, profile, ip, name, reason, at, until, by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      kind, profile, kind === 'ban' ? ip : null, String(name).slice(0, 40), cleanReason, now, until, String(by).slice(0, 40),
    );
    this.db.audit(by, kind, { profile, name, minutes, reason: cleanReason });
    this.metrics?.count(`sanction_${kind}`);
    return this.db.get('SELECT * FROM sanctions WHERE id = ?', Number(result.lastInsertRowid));
  }

  revoke(id, by) {
    const row = this.db.get('SELECT * FROM sanctions WHERE id = ? AND revoked = 0', id);
    if (!row) return null;
    this.db.run('UPDATE sanctions SET revoked = 1 WHERE id = ?', id);
    this.db.audit(by, `un${row.kind}`, { id, profile: row.profile, name: row.name });
    return row;
  }

  listSanctions({ onlyActive = true, limit = 100 } = {}, now = Date.now()) {
    return onlyActive
      ? this.db.all('SELECT * FROM sanctions WHERE revoked = 0 AND (until IS NULL OR until > ?) ORDER BY id DESC LIMIT ?', now, limit)
      : this.db.all('SELECT * FROM sanctions ORDER BY id DESC LIMIT ?', limit);
  }

  /** Mô tả thân thiện để báo cho người bị phạt. */
  describe(row, now = Date.now()) {
    const minutes = row.until ? Math.max(1, Math.ceil((row.until - now) / 60_000)) : 0;
    const span = minutes < 60 ? `${minutes} phút` : minutes < 2880 ? `${Math.round(minutes / 60)} giờ` : `${Math.round(minutes / 1440)} ngày`;
    const until = row.until ? ` trong khoảng ${span} nữa` : ' vĩnh viễn';
    return `${row.kind === 'ban' ? 'Bạn đã bị cấm vào đảo' : 'Bạn đang bị tắt tiếng'}${until}. Lý do: ${row.reason}.`;
  }

  // ---------- Từ tục ----------
  /** Che từ tục; lọc nhiều lần liên tiếp thì tự tắt tiếng vài phút. */
  screen(profileId, text, now = Date.now()) {
    const { text: out, flagged } = this.filter.clean(text);
    if (!flagged) return { text: out, flagged: false, autoMute: false };
    this.metrics?.count('chat_filtered');
    const recent = (this.strikes.get(profileId) ?? []).filter((t) => now - t < STRIKE_WINDOW);
    recent.push(now);
    this.strikes.set(profileId, recent);
    if (this.strikes.size > 5000) this.strikes.clear();
    const autoMute = recent.length >= STRIKE_LIMIT;
    if (autoMute) this.strikes.delete(profileId);
    return { text: out, flagged: true, autoMute };
  }

  /** Tắt tiếng đang có hiệu lực của người chơi đang online (lưu trên đối tượng người chơi). */
  muteOf(player, now = Date.now()) {
    const row = player?.mute;
    return row && (row.until === null || row.until > now) ? row : null;
  }

  /** Cửa chung cho chat chung và chat riêng: kiểm tra tắt tiếng, che từ tục, tự tắt tiếng khi lặp lại. */
  speak(player, text, now = Date.now()) {
    const row = this.muteOf(player, now);
    if (row) return { ok: false, error: this.describe(row) };
    const screened = this.screen(player.profile.id, text, now);
    let notice = null;
    if (screened.autoMute) {
      player.mute = this.sanction({
        kind: 'mute', profile: player.profile.id, name: player.nickname, reason: 'Dùng từ ngữ không phù hợp nhiều lần', minutes: AUTO_MUTE_MS / 60_000, by: 'tự động',
      });
      notice = `Bạn bị tắt tiếng ${AUTO_MUTE_MS / 60_000} phút vì dùng từ ngữ không phù hợp nhiều lần.`;
    }
    return { ok: true, text: screened.text, filtered: screened.flagged, notice };
  }

  /** Xóa dữ liệu quá hạn lưu giữ (xem DEPLOY.md, mục Quyền riêng tư). */
  purge({ reportDays, sanctionDays, auditDays }) {
    const removed = this.db.purge({ reportDays, sanctionDays, auditDays });
    if (removed) this.metrics?.count('purged_rows', removed);
    return removed;
  }

  // ---------- Báo cáo ----------
  addReport({ reporter, reporterName, target, targetName, room, reason, note, evidence }, now = Date.now()) {
    if (!Object.hasOwn(REPORT_REASONS, reason)) return { ok: false, error: 'Hãy chọn lý do báo cáo.' };
    const recent = this.db.get('SELECT COUNT(*) AS n FROM reports WHERE reporter = ? AND at > ?', reporter, now - 10 * 60_000).n;
    if (recent >= 3) return { ok: false, error: 'Bạn gửi nhiều báo cáo quá, hãy chờ một lát nhé.' };
    if (this.db.get('SELECT 1 AS x FROM reports WHERE reporter = ? AND target = ? AND at > ?', reporter, target, now - 3_600_000)) {
      return { ok: false, error: 'Bạn đã báo cáo người này rồi, đội ngũ sẽ xem xét.' };
    }
    const result = this.db.run(
      'INSERT INTO reports (at, reporter, target, target_name, reporter_name, room, reason, note, evidence) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      now, reporter, target, targetName, reporterName, room, reason, note, JSON.stringify(evidence ?? []),
    );
    this.metrics?.count('reports');
    return { ok: true, id: Number(result.lastInsertRowid) };
  }

  listReports({ status = 'open', limit = 100 } = {}) {
    const rows = status === 'all'
      ? this.db.all('SELECT * FROM reports ORDER BY id DESC LIMIT ?', limit)
      : this.db.all('SELECT * FROM reports WHERE status = ? ORDER BY id DESC LIMIT ?', status, limit);
    // Số người khác nhau đã báo cáo cùng một người trong 24 giờ qua, để ưu tiên xử lý
    return rows.map((r) => ({
      ...r,
      evidence: JSON.parse(r.evidence),
      distinct: this.db.get('SELECT COUNT(DISTINCT reporter) AS n FROM reports WHERE target = ? AND at > ?', r.target, Date.now() - 86_400_000).n,
    }));
  }

  resolveReport(id, status, by) {
    if (!['resolved', 'dismissed'].includes(status)) return false;
    const done = this.db.run("UPDATE reports SET status = ?, handled_by = ? WHERE id = ? AND status = 'open'", status, String(by).slice(0, 40), id);
    if (Number(done.changes)) this.db.audit(by, `report_${status}`, { id });
    return Boolean(Number(done.changes));
  }
}
