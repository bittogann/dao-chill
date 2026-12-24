// Sao lưu đám mây cho nơi hosting xóa ổ đĩa mỗi lần khởi động (ví dụ Render miễn phí).
//  - Cứ vài phút (và khi máy chủ tắt) chụp một bản cơ sở dữ liệu, NÉN + MÃ HÓA (AES-256-GCM) rồi đẩy lên
//    một Release riêng tư của GitHub.
//  - Khi khởi động mà chưa có tệp dữ liệu, tải bản mới nhất về và giải mã.
//  - Nếu không xác định được dữ liệu cũ (GitHub lỗi, sai khóa, bản hỏng) thì KHÔNG khởi động với dữ liệu rỗng:
//    ném lỗi để máy chủ dừng và được thử lại, tránh ghi đè bản tốt bằng dữ liệu trống.
// Chỉ dùng fetch/crypto/zlib có sẵn của Node, không thêm thư viện.
import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';

const MAGIC = Buffer.from('DCS1');
const SQLITE_HEADER = Buffer.from('SQLite format 3\0');
const NAME = /^dao-chill-(\d{8}T\d{6}Z)\.enc$/;
const MAX_BYTES = 80 * 1024 * 1024;

export function encrypt(plain, secret) {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', scryptSync(secret, salt, 32), iv);
  const body = Buffer.concat([cipher.update(gzipSync(plain)), cipher.final()]);
  return Buffer.concat([MAGIC, salt, iv, cipher.getAuthTag(), body]);
}

export function decrypt(blob, secret) {
  if (blob.length < 48 || !blob.subarray(0, 4).equals(MAGIC)) throw new Error('Tệp sao lưu không đúng định dạng');
  const salt = blob.subarray(4, 20);
  const iv = blob.subarray(20, 32);
  const tag = blob.subarray(32, 48);
  const decipher = createDecipheriv('aes-256-gcm', scryptSync(secret, salt, 32), iv);
  decipher.setAuthTag(tag);
  try {
    return gunzipSync(Buffer.concat([decipher.update(blob.subarray(48)), decipher.final()]));
  } catch {
    throw new Error('Không giải mã được bản sao lưu (sai SNAPSHOT_KEY hoặc tệp bị hỏng)');
  }
}

const stampOf = (date) => date.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');

/** Giữ 3 bản mới nhất + bản mới nhất của mỗi ngày trong 7 ngày gần đây. Trả về tên các bản cần xóa. */
export function toDelete(names, { newest = 3, days = 7 } = {}) {
  const sorted = names.filter((n) => NAME.test(n)).sort().reverse();
  const keep = new Set(sorted.slice(0, newest));
  const seen = new Set();
  for (const name of sorted) {
    const day = NAME.exec(name)[1].slice(0, 8);
    if (!seen.has(day) && seen.size < days) { seen.add(day); keep.add(name); }
  }
  return sorted.filter((n) => !keep.has(n));
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function createSnapshot({
  repo, token, secret, tag = 'data', minutes = 5, api = 'https://api.github.com', uploadApi = 'https://uploads.github.com',
  fetchImpl = fetch, logger = { info() {}, warn() {}, error() {} }, retryMs = 2000, now = () => new Date(), timeoutMs = 20_000,
}) {
  const state = { lastHash: null, lastAt: null, lastError: null, busy: false, timer: null, uploads: 0 };

  async function call(url, { method = 'GET', body, headers = {}, raw = false } = {}) {
    const response = await fetchImpl(url, {
      method,
      body,
      headers: { Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'dao-chill-snapshot', ...headers },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.status === 404 && !raw) return null;
    if (!response.ok) throw new Error(`GitHub trả lỗi ${response.status} cho ${method} ${new URL(url).pathname}`);
    return raw ? Buffer.from(await response.arrayBuffer()) : (response.status === 204 ? {} : response.json());
  }

  const json = { 'Content-Type': 'application/json', Accept: 'application/vnd.github+json' };

  async function release({ create }) {
    let found = await call(`${api}/repos/${repo}/releases/tags/${tag}`, { headers: { Accept: 'application/vnd.github+json' } });
    if (!found && create) {
      found = await call(`${api}/repos/${repo}/releases`, {
        method: 'POST', headers: json, body: JSON.stringify({ tag_name: tag, name: 'Dữ liệu Đảo Chill (mã hóa)', body: 'Bản sao lưu tự động đã mã hóa. Đừng xóa.', prerelease: true }),
      });
    }
    return found;
  }

  const assetsOf = (rel) => (rel?.assets ?? []).filter((a) => NAME.test(a.name)).sort((a, b) => (a.name < b.name ? 1 : -1));

  /** Nếu chưa có tệp dữ liệu thì tải bản mới nhất. Ném lỗi nếu không chắc chắn về dữ liệu cũ. */
  async function restoreIfMissing(dbFile) {
    if (existsSync(dbFile)) return { restored: false, reason: 'local' };
    let lastError;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      try {
        const rel = await release({ create: false });
        const latest = assetsOf(rel)[0];
        if (!latest) { logger.info('snapshot_none', { hint: 'Chưa có bản sao lưu: bắt đầu với dữ liệu mới' }); return { restored: false, reason: 'empty-remote' }; }
        const blob = await call(latest.url, { headers: { Accept: 'application/octet-stream' }, raw: true });
        const plain = decrypt(blob, secret);
        if (!plain.subarray(0, 16).equals(SQLITE_HEADER)) throw new Error('Bản sao lưu không phải cơ sở dữ liệu SQLite');
        mkdirSync(path.dirname(dbFile), { recursive: true });
        const tmp = `${dbFile}.restoring`;
        writeFileSync(tmp, plain);
        renameSync(tmp, dbFile);
        state.lastHash = createHash('sha256').update(plain).digest('hex');
        logger.info('snapshot_restored', { name: latest.name, bytes: plain.length });
        return { restored: true, name: latest.name };
      } catch (error) {
        lastError = error;
        if (/giải mã|định dạng|SQLite/.test(error.message)) break; // Thử lại cũng vô ích
        logger.warn('snapshot_restore_retry', { attempt: attempt + 1, error: error.message });
        await sleep(retryMs * (attempt + 1));
      }
    }
    throw new Error(`Không khôi phục được dữ liệu từ GitHub: ${lastError.message}. Máy chủ dừng để không ghi đè dữ liệu cũ bằng dữ liệu trống.`);
  }

  /** Chụp, mã hóa và đẩy một bản mới nếu dữ liệu đã đổi. */
  async function push(db) {
    if (state.busy) return { skipped: 'busy' };
    state.busy = true;
    const tmp = path.join(tmpdir(), `dao-chill-snap-${process.pid}-${Date.now()}.db`);
    try {
      db.snapshotTo(tmp);
      const plain = readFileSync(tmp);
      const hash = createHash('sha256').update(plain).digest('hex');
      if (hash === state.lastHash) return { skipped: 'unchanged' };
      if (plain.length > MAX_BYTES) throw new Error(`Cơ sở dữ liệu quá lớn (${plain.length} byte) để sao lưu lên GitHub`);
      const blob = encrypt(plain, secret);
      const rel = await release({ create: true });
      const name = `dao-chill-${stampOf(now())}.enc`;
      await call(`${uploadApi}/repos/${repo}/releases/${rel.id}/assets?name=${encodeURIComponent(name)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/octet-stream', Accept: 'application/vnd.github+json' }, body: blob,
      });
      state.lastHash = hash;
      state.lastAt = now().toISOString();
      state.lastError = null;
      state.uploads += 1;
      logger.info('snapshot_uploaded', { name, bytes: blob.length });
      const fresh = await release({ create: false });
      const names = (fresh?.assets ?? []).map((a) => a.name);
      for (const old of toDelete(names)) {
        const asset = fresh.assets.find((a) => a.name === old);
        await call(`${api}/repos/${repo}/releases/assets/${asset.id}`, { method: 'DELETE' }).catch((error) => logger.warn('snapshot_prune_failed', { error: error.message }));
      }
      return { uploaded: name };
    } catch (error) {
      state.lastError = error.message;
      logger.error('snapshot_failed', error);
      return { error: error.message };
    } finally {
      rmSync(tmp, { force: true });
      state.busy = false;
    }
  }

  function start(db) {
    state.timer = setInterval(() => { push(db); }, minutes * 60_000);
    state.timer.unref();
  }

  const stop = () => { clearInterval(state.timer); state.timer = null; };
  const status = () => ({ enabled: true, lastAt: state.lastAt, lastError: state.lastError, uploads: state.uploads });

  return { restoreIfMissing, push, start, stop, status };
}

/** Đọc cấu hình từ biến môi trường. Không đặt gì cả thì tắt; đặt thiếu thì báo lỗi rõ ràng. */
export function snapshotFromEnv(env, logger) {
  const repo = env.SNAPSHOT_REPO;
  const token = env.SNAPSHOT_TOKEN;
  const secret = env.SNAPSHOT_KEY;
  if (!repo && !token && !secret) return null;
  const problems = [];
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo ?? '')) problems.push('SNAPSHOT_REPO phải có dạng tên-bạn/tên-kho');
  if (!token) problems.push('thiếu SNAPSHOT_TOKEN');
  if ((secret ?? '').length < 16) problems.push('SNAPSHOT_KEY phải dài ít nhất 16 ký tự');
  if (problems.length) throw new Error(`Cấu hình sao lưu đám mây chưa đúng: ${problems.join('; ')}`);
  const minutes = Math.min(60, Math.max(1, Number(env.SNAPSHOT_MINUTES) || 5));
  return createSnapshot({ repo, token, secret, minutes, logger });
}
