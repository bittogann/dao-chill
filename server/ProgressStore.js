// Tiến trình người chơi (balo, vỏ sò, sổ cá, danh sách chặn) và vườn nấm từng đảo, lưu trong SQLite.
// Dữ liệu đang dùng nằm trong bộ nhớ, ghi xuống đĩa gộp lại sau vài giây (write-behind) và khi tắt máy chủ.
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { ECONOMY, FISH, ITEMS, MUSHROOMS } from '../shared/activities.js';
import { cleanOutfit, cleanOwned } from '../shared/cosmetics.js';
import { cleanFriends } from '../shared/friends.js';
import { cleanStreak } from '../shared/streak.js';
import { cleanHome } from '../shared/home.js';
import { cleanPets } from '../shared/pets.js';
import { cleanGames } from '../shared/minigame.js';
import { cleanQuests } from '../shared/quests.js';
import { cleanConsent } from '../shared/legal.js';
import { cleanBook, COLLECTIBLES } from '../shared/collection.js';
import { createProfile, emptyGarden } from '../shared/economy.js';
import { GameDatabase, markMigrated } from './Database.js';
import { Accounts } from './Accounts.js';

const MAX_CACHED = 2000;
const SAVE_DELAY = 2000;
export const LIMITS = Object.freeze({ coins: 1_000_000, perItem: 999, blocked: 200 });

const count = (v, max) => (Number.isSafeInteger(v) && v > 0 ? Math.min(v, max) : 0);
const counts = (source, table) => Object.fromEntries(
  Object.entries(source ?? {}).filter(([k, v]) => Object.hasOwn(table, k) && count(v, LIMITS.perItem)).map(([k, v]) => [k, count(v, LIMITS.perItem)]),
);

export function restoreProfile(raw) {
  const profile = createProfile(String(raw.id));
  const best = Object.fromEntries(Object.entries(raw.best ?? {}).filter(([k, v]) => Object.hasOwn(FISH, k) && Number.isFinite(v) && v > 0));
  const blocked = Array.isArray(raw.blocked) ? raw.blocked.filter((v) => /^[a-f0-9]{16}$/.test(v)).slice(-LIMITS.blocked) : [];
  Object.assign(profile, {
    coins: count(raw.coins, LIMITS.coins), rod: raw.rod ? 1 : 0, bag: counts(raw.bag, ITEMS), dex: counts(raw.dex, COLLECTIBLES), best, blocked,
    owned: cleanOwned(raw.owned), friends: cleanFriends(raw.friends, profile.id), streak: cleanStreak(raw.streak), book: cleanBook(raw.book), home: cleanHome(raw.home), pets: cleanPets(raw.pets), games: cleanGames(raw.games), quests: cleanQuests(raw.quests), consent: cleanConsent(raw.consent),
  });
  profile.outfit = cleanOutfit(raw.outfit, profile);
  return profile;
}

function restoreGarden(raw) {
  return emptyGarden().map((_, i) => {
    const p = raw?.[i];
    return p && Object.hasOwn(MUSHROOMS, p.type) && Number.isFinite(p.readyAt) && p.total > 0 ? p : null;
  });
}

export const publicIdOf = (token) => createHash('sha256').update(token).digest('hex').slice(0, 16);
const worth = (p) => p.coins + Object.entries(p.bag).reduce((sum, [id, n]) => sum + (ITEMS[id]?.price ?? 0) * n, 0) + (p.rod ? ECONOMY.proRodPrice : 0);

export class ProgressStore {
  /**
   * @param {string|GameDatabase|null} source Đường dẫn tệp .db, một GameDatabase đã mở, hoặc null (bộ nhớ, dùng cho test).
   * @param {{ legacyJson?: string|null, pruneDays?: number, onAnomaly?: Function, incomeAlert?: number }} [options]
   */
  constructor(source = null, { legacyJson = null, pruneDays = 0, onAnomaly = null, incomeAlert = 20_000 } = {}) {
    this.db = source instanceof GameDatabase ? source : new GameDatabase(source);
    this.ownsDb = !(source instanceof GameDatabase);
    this.cache = new Map();    // id công khai -> { profile, lastSeen, worth, income: { since, total, flagged } }
    this.gardens = new Map();  // id đảo -> { cells, saved }
    this.dirty = new Set();    // id người chơi chờ ghi
    this.timer = null;
    this.accounts = new Accounts(this.db);
    this.onAnomaly = onAnomaly;
    this.incomeAlert = incomeAlert;
    if (legacyJson) this.importLegacy(legacyJson);
    this.pruned = this.db.prune(pruneDays);
  }

  /** Nhập tiến trình từ tệp JSON của bản trước (chỉ một lần). */
  importLegacy(file) {
    if (!existsSync(file) || this.db.get('SELECT 1 AS x FROM profiles LIMIT 1')) return;
    let data;
    try {
      data = JSON.parse(readFileSync(file, 'utf8'));
    } catch (error) {
      console.warn(`Không đọc được ${file} để chuyển sang cơ sở dữ liệu:`, error.message);
      return;
    }
    this.db.transaction(() => {
      for (const entry of data.profiles ?? []) {
        if (!entry?.profile?.id) continue;
        const profile = restoreProfile(entry.profile);
        this.db.run('INSERT OR REPLACE INTO profiles (id, data, last_seen) VALUES (?, ?, ?)', profile.id, JSON.stringify(profile), Number(entry.lastSeen) || Date.now());
      }
      for (const [room, garden] of Object.entries(data.gardens ?? {})) {
        this.db.run('INSERT OR REPLACE INTO gardens (room, data) VALUES (?, ?)', room, JSON.stringify(restoreGarden(garden)));
      }
    });
    markMigrated(file);
    console.log(`Đã chuyển ${data.profiles?.length ?? 0} hồ sơ từ ${file} sang cơ sở dữ liệu.`);
  }

  /** Dựng mục trong bộ nhớ từ một hàng đã đọc (hoặc hồ sơ mới nếu chưa có hàng). */
  load(id, row) {
    if (this.cache.size >= MAX_CACHED) this.evict();
    let profile;
    try { profile = row ? restoreProfile(JSON.parse(row.data)) : createProfile(id); } catch { profile = createProfile(id); }
    const entry = { profile, lastSeen: 0, worth: worth(profile), income: { since: Date.now(), total: 0, flagged: false }, stored: Boolean(row) };
    this.cache.set(id, entry);
    return entry;
  }

  /** Token là chìa khóa bí mật của người chơi; cơ sở dữ liệu chỉ lưu bản băm. */
  openProfile(token) {
    // Mã sai, hoặc mã khách của hồ sơ đã có tài khoản (socketHandlers đã chặn trước): coi như khách mới
    const id = this.accounts.idOf(token)?.id ?? publicIdOf(randomBytes(16).toString('hex'));
    const entry = this.cache.get(id) ?? this.load(id, this.db.get('SELECT data FROM profiles WHERE id = ?', id));
    entry.lastSeen = Date.now();
    if (entry.stored) this.dirty.add(id); // Cập nhật lần cuối online
    return entry.profile;
  }

  /** Hồ sơ của một người theo id công khai (kể cả đang offline), hoặc null nếu chưa từng chơi. */
  profileById(id) {
    if (typeof id !== 'string' || !/^[a-f0-9]{16}$/.test(id)) return null;
    const cached = this.cache.get(id);
    if (cached) return cached.profile;
    const row = this.db.get('SELECT data FROM profiles WHERE id = ?', id);
    return row ? this.load(id, row).profile : null;
  }

  /**
   * Xóa hẳn một người chơi theo yêu cầu của họ: hồ sơ, cây nấm họ trồng, và mọi dấu vết trong danh sách bạn bè / chặn của người khác.
   * Báo cáo và hình phạt liên quan an toàn cộng đồng được giữ theo thời hạn riêng (xem Moderation.purge).
   */
  deleteProfile(id) {
    if (typeof id !== 'string' || !/^[a-f0-9]{16}$/.test(id)) return false;
    this.flush();
    const scrub = (profile) => {
      const friends = profile.friends.filter((f) => f.id !== id);
      const blocked = profile.blocked.filter((b) => b !== id);
      const changed = friends.length !== profile.friends.length || blocked.length !== profile.blocked.length;
      if (changed) Object.assign(profile, { friends, blocked });
      return changed;
    };
    this.db.transaction(() => {
      this.db.run('DELETE FROM profiles WHERE id = ?', id);
      this.accounts.removeProfile(id);
      for (const row of this.db.all('SELECT id, data FROM profiles WHERE data LIKE ?', `%${id}%`)) {
        if (this.cache.has(row.id)) continue; // Bản trong bộ nhớ xử lý bên dưới
        try {
          const other = JSON.parse(row.data);
          const friends = (other.friends ?? []).filter((f) => f?.id !== id);
          const blocked = (other.blocked ?? []).filter((b) => b !== id);
          this.db.run('UPDATE profiles SET data = ? WHERE id = ?', JSON.stringify({ ...other, friends, blocked }), row.id);
        } catch { /* hồ sơ hỏng: bỏ qua */ }
      }
      for (const row of this.db.all('SELECT room, data FROM gardens WHERE data LIKE ?', `%${id}%`)) {
        if (this.gardens.has(row.room)) continue;
        try {
          const cells = JSON.parse(row.data).map((p) => (p?.owner === id ? null : p));
          this.db.run('UPDATE gardens SET data = ? WHERE room = ?', JSON.stringify(cells), row.room);
        } catch { /* vườn hỏng: bỏ qua */ }
      }
    });
    this.cache.delete(id);
    this.dirty.delete(id);
    for (const entry of this.cache.values()) if (scrub(entry.profile)) this.dirty.add(entry.profile.id);
    for (const [room, entry] of this.gardens) {
      entry.cells = entry.cells.map((p) => (p?.owner === id ? null : p));
      this.gardens.set(room, entry);
    }
    this.flush();
    return true;
  }

  /** Bỏ bớt hồ sơ đã lưu xuống đĩa và lâu không dùng; hồ sơ chưa ghi thì giữ lại. */
  evict() {
    this.flush();
    const old = [...this.cache.entries()].sort(([, a], [, b]) => a.lastSeen - b.lastSeen);
    for (const [id] of old.slice(0, Math.ceil(MAX_CACHED / 5))) this.cache.delete(id);
  }

  garden(roomId) {
    let entry = this.gardens.get(roomId);
    if (!entry) {
      const row = this.db.get('SELECT data FROM gardens WHERE room = ?', roomId);
      let cells = null;
      try { cells = row ? restoreGarden(JSON.parse(row.data)) : null; } catch { /* vườn hỏng thì làm mới */ }
      entry = { cells: cells ?? emptyGarden(), saved: row?.data ?? null };
      this.gardens.set(roomId, entry);
    }
    return entry.cells;
  }

  /** Gọi sau mỗi thay đổi; ghi gộp lại sau vài giây. */
  changed(profile) {
    const entry = this.cache.get(profile.id);
    if (entry) {
      entry.stored = true;
      const now = Date.now();
      const next = worth(profile);
      if (now - entry.income.since > 3_600_000) entry.income = { since: now, total: 0, flagged: false };
      if (next > entry.worth) entry.income.total += next - entry.worth;
      entry.worth = next;
      if (!entry.income.flagged && entry.income.total > this.incomeAlert) {
        entry.income.flagged = true;
        this.onAnomaly?.({ profile: profile.id, gained: entry.income.total, perHour: true });
      }
      // Trần cứng để dữ liệu hỏng không phình vô hạn
      profile.coins = Math.min(profile.coins, LIMITS.coins);
      for (const id of Object.keys(profile.bag)) profile.bag[id] = Math.min(profile.bag[id], LIMITS.perItem);
      this.dirty.add(profile.id);
    }
    if (this.timer) return;
    this.timer = setTimeout(() => this.flush(), SAVE_DELAY);
    this.timer.unref();
  }

  flush() {
    clearTimeout(this.timer);
    this.timer = null;
    try {
      this.db.transaction(() => {
        for (const id of this.dirty) {
          const entry = this.cache.get(id);
          if (entry) this.db.run('INSERT INTO profiles (id, data, last_seen) VALUES (?, ?, ?) ON CONFLICT (id) DO UPDATE SET data = excluded.data, last_seen = excluded.last_seen', id, JSON.stringify(entry.profile), entry.lastSeen || Date.now());
        }
        for (const [room, entry] of this.gardens) {
          const data = JSON.stringify(entry.cells);
          if (data !== entry.saved) {
            this.db.run('INSERT INTO gardens (room, data) VALUES (?, ?) ON CONFLICT (room) DO UPDATE SET data = excluded.data', room, data);
            entry.saved = data;
          }
        }
      });
      this.dirty.clear();
    } catch (error) {
      console.error('Không lưu được tiến trình:', error.message);
    }
  }

  close() {
    this.flush();
    if (this.ownsDb) this.db.close();
  }
}
