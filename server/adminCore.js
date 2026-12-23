// Các thao tác quản trị dùng chung cho trang /admin/ (HTTP) và bảng quản trị trong game (socket).
// Quyền được kiểm tra ở lớp gọi; ở đây chỉ làm việc và ghi nhật ký.
import { createHash, timingSafeEqual } from 'node:crypto';
import { EVENTS } from '../shared/config.js';
import { kick } from './socketHandlers.js';

const digest = (text) => createHash('sha256').update(text).digest();
const FAIL_LIMIT = 10;
const FAIL_WINDOW = 10 * 60_000;
export const minutesOf = (value) => (value === null || value === undefined ? null : Math.min(Math.max(Number(value), 1), 60 * 24 * 365));
const cleanReason = (value) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 200);

/** Kiểm tra mã quản trị, đếm số lần sai theo địa chỉ mạng (dùng chung cho HTTP và game). */
export function createAdminAuth({ config, mod, log }) {
  const expected = config.adminToken ? digest(config.adminToken) : null;
  const failures = new Map();
  return {
    enabled: Boolean(expected),
    check(token, ip) {
      if (!expected) return { ok: false, status: 404, error: 'Công cụ quản trị đang tắt.' };
      const now = Date.now();
      const record = failures.get(ip);
      if (record && now - record.since < FAIL_WINDOW && record.n >= FAIL_LIMIT) return { ok: false, status: 429, error: 'Thử sai quá nhiều lần, hãy chờ rồi thử lại.' };
      if (typeof token !== 'string' || !timingSafeEqual(digest(token), expected)) {
        const fresh = record && now - record.since < FAIL_WINDOW ? record : { n: 0, since: now };
        fresh.n += 1;
        failures.set(ip, fresh);
        if (failures.size > 1000) failures.clear();
        log.warn('admin_auth_failed', { ip: mod.ipHash(ip) });
        return { ok: false, status: 401, error: 'Sai mã quản trị.' };
      }
      failures.delete(ip);
      return { ok: true };
    },
  };
}

export function createAdminCore({ db, mod, manager, io, store, metrics, backup }) {
  const online = () => [...manager.rooms.values()].flatMap((room) => [...room.players.values()].filter((p) => p.profile).map((p) => ({ room, player: p })));
  const find = (profile) => online().filter(({ player }) => player.profile.id === profile);

  /** Xác định người bị xử lý theo mã hồ sơ (16 ký tự hex) hoặc id kết nối đang online. */
  function target({ profile, id }) {
    let profileId = String(profile ?? '');
    if (!profileId && typeof id === 'string') profileId = online().find(({ player }) => player.id === id)?.player.profile.id ?? '';
    if (!/^[a-f0-9]{16}$/.test(profileId)) return { error: 'Mã người chơi không hợp lệ.' };
    const here = find(profileId);
    const name = here[0]?.player.nickname ?? mod.db.get('SELECT name FROM sanctions WHERE profile = ? ORDER BY id DESC LIMIT 1', profileId)?.name
      ?? mod.db.get('SELECT target_name AS name FROM reports WHERE target = ? ORDER BY id DESC LIMIT 1', profileId)?.name ?? 'Không rõ';
    return { profile: profileId, here, name };
  }

  const core = {
    online,
    target,
    players() {
      return online().map(({ room, player }) => {
        const mute = mod.muteOf(player);
        return {
          profile: player.profile.id, id: player.id, nickname: player.nickname, room: room.name, roomId: room.id, kind: room.kind ?? 'island',
          ip: player.ip?.slice(0, 8) ?? null, age: player.profile.consent?.age ?? null, admin: Boolean(player.admin), muted: mute ? (mute.until ?? 0) : null,
        };
      });
    },
    reports: (status) => mod.listReports({ status: ['open', 'resolved', 'dismissed', 'all'].includes(status) ? status : 'open' }),
    openReports: () => mod.db.get("SELECT COUNT(*) AS n FROM reports WHERE status = 'open'").n,
    sanctions: () => mod.listSanctions(),
    audit: () => db.all('SELECT * FROM audit ORDER BY id DESC LIMIT 100'),
    stats: () => ({ ...manager.stats(), counters: metrics.snapshot(), uptime: Math.round((Date.now() - metrics.startedAt) / 1000) }),
    resolve(id, status, by) {
      return { ok: mod.resolveReport(Number(id), status === 'dismissed' ? 'dismissed' : 'resolved', by) };
    },
    mute(input, by) {
      const t = target(input);
      if (t.error) return { ok: false, status: 400, error: t.error };
      const row = mod.sanction({ kind: 'mute', profile: t.profile, name: t.name, reason: cleanReason(input.reason), minutes: minutesOf(input.minutes ?? 10), by });
      for (const { player } of t.here) {
        player.mute = row;
        io.to(player.id).emit(EVENTS.NOTICE, { text: mod.describe(row) });
      }
      return { ok: true, sanction: row, name: t.name };
    },
    kick(input, by) {
      const t = target(input);
      if (t.error) return { ok: false, status: 400, error: t.error };
      const reason = cleanReason(input.reason) || 'vi phạm nội quy';
      const kicked = t.here.filter(({ player }) => kick(io, player.id, `Bạn đã bị mời ra khỏi đảo. Lý do: ${reason}`)).length;
      db.audit(by, 'kick', { profile: t.profile, name: t.name, reason: input.reason });
      metrics.count('kicked_admin');
      return { ok: kicked > 0, kicked, name: t.name };
    },
    ban(input, by) {
      const t = target(input);
      if (t.error) return { ok: false, status: 400, error: t.error };
      const row = mod.sanction({ kind: 'ban', profile: t.profile, ip: t.here[0]?.player.ip ?? null, name: t.name, reason: cleanReason(input.reason), minutes: minutesOf(input.minutes), by });
      for (const { player } of t.here) kick(io, player.id, mod.describe(row));
      return { ok: true, sanction: row, name: t.name };
    },
    unsanction(id, by) {
      const row = mod.revoke(Number(id), by);
      if (!row) return { ok: false, status: 404 };
      for (const { player } of find(row.profile)) if (player.mute?.id === row.id) player.mute = mod.active('mute', { profile: row.profile });
      return { ok: true };
    },
    notice(text, by) {
      const clean = String(text ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 160);
      if (!clean) return { ok: false, status: 400, error: 'Thiếu nội dung.' };
      io.emit(EVENTS.NOTICE, { text: clean });
      db.audit(by, 'notice', { text: clean });
      return { ok: true };
    },
    backup() {
      store.flush();
      const file = backup();
      return { ok: Boolean(file), file };
    },
  };
  return core;
}
