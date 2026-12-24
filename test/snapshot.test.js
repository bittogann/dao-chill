// Sao lưu đám mây: dùng một "GitHub giả" chạy ngay trong test.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { createSnapshot, decrypt, encrypt, snapshotFromEnv, toDelete } from '../server/CloudSnapshot.js';
import { GameDatabase } from '../server/Database.js';

const SECRET = 'khoa-bi-mat-rat-dai-123';
let fake;
let base;
let dir;
const state = { release: null, blobs: new Map(), nextId: 1, fail: 0, requests: [] };

before(async () => {
  dir = mkdtempSync(path.join(tmpdir(), 'snap-test-'));
  fake = createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    state.requests.push(`${req.method} ${url.pathname}`);
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      const send = (code, data) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(data === undefined ? '' : JSON.stringify(data)); };
      if (req.headers.authorization !== 'Bearer tok') return send(401, {});
      if (state.fail > 0) { state.fail -= 1; return send(500, {}); }
      const assets = () => [...state.blobs.entries()].map(([id, a]) => ({ id, name: a.name, url: `${base}/asset/${id}` }));
      const rel = () => ({ id: 7, assets: assets() });
      if (req.method === 'GET' && url.pathname === '/repos/o/r/releases/tags/data') return state.release ? send(200, rel()) : send(404, {});
      if (req.method === 'POST' && url.pathname === '/repos/o/r/releases') { state.release = true; return send(201, rel()); }
      if (req.method === 'POST' && url.pathname === '/repos/o/r/releases/7/assets') {
        const id = state.nextId++;
        state.blobs.set(id, { name: url.searchParams.get('name'), body });
        return send(201, { id });
      }
      const asset = /^\/asset\/(\d+)$/.exec(url.pathname);
      if (req.method === 'GET' && asset) { res.writeHead(200); return res.end(state.blobs.get(Number(asset[1])).body); }
      const del = /^\/repos\/o\/r\/releases\/assets\/(\d+)$/.exec(url.pathname);
      if (req.method === 'DELETE' && del) { state.blobs.delete(Number(del[1])); return send(204); }
      return send(404, {});
    });
  });
  fake.listen(0);
  await once(fake, 'listening');
  base = `http://127.0.0.1:${fake.address().port}`;
});

after(() => { fake.close(); rmSync(dir, { recursive: true, force: true }); });

let clock = Date.parse('2026-12-24T01:00:00Z');
const make = (over = {}) => createSnapshot({
  repo: 'o/r', token: 'tok', secret: SECRET, api: base, uploadApi: base, retryMs: 0, now: () => new Date(clock += 60_000), ...over,
});
const reset = () => { state.release = null; state.blobs.clear(); state.fail = 0; state.requests = []; };

test('mã hóa: khứ hồi đúng, sai khóa và tệp bị sửa đều bị từ chối', () => {
  const plain = Buffer.from('SQLite format 3\0 dữ liệu người chơi'.repeat(50));
  const blob = encrypt(plain, SECRET);
  assert.ok(!blob.includes(Buffer.from('người chơi')), 'không được lộ chữ gốc');
  assert.deepEqual(decrypt(blob, SECRET), plain);
  assert.throws(() => decrypt(blob, 'khoa-khac-rat-dai-12345'), /giải mã/);
  const tampered = Buffer.from(blob);
  tampered[tampered.length - 3] ^= 1;
  assert.throws(() => decrypt(tampered, SECRET), /giải mã/);
  assert.throws(() => decrypt(Buffer.from('rac'), SECRET), /định dạng/);
});

test('giữ 3 bản mới nhất và bản mới nhất mỗi ngày, xóa phần còn lại', () => {
  const names = [];
  for (let d = 1; d <= 12; d += 1) for (const h of ['06', '18']) names.push(`dao-chill-202612${String(d).padStart(2, '0')}T${h}0000Z.enc`);
  const kept = names.filter((n) => !toDelete(names).includes(n));
  assert.ok(kept.includes('dao-chill-20261212T180000Z.enc') && kept.includes('dao-chill-20261212T060000Z.enc') && kept.includes('dao-chill-20261211T180000Z.enc'));
  assert.ok(kept.length <= 3 + 7);
  assert.ok(!toDelete(names).includes('dao-chill-20261212T180000Z.enc'));
  assert.deepEqual(toDelete(['tep-la.txt', 'dao-chill-20261212T180000Z.enc']), []); // Không đụng tệp lạ
});

test('đẩy lên rồi khôi phục vào máy mới: dữ liệu còn nguyên', async () => {
  reset();
  const file = path.join(dir, 'a', 'dao-chill.db');
  const db = new GameDatabase(file);
  db.setMeta('thu', 'xin chào đảo');
  db.run('INSERT INTO profiles (id, data, last_seen) VALUES (?, ?, ?)', 'abc', JSON.stringify({ coins: 123 }), Date.now());
  const snap = make();
  const pushed = await snap.push(db);
  assert.ok(pushed.uploaded, JSON.stringify(pushed));
  assert.ok(![...state.blobs.values()].some((b) => b.body.includes(Buffer.from('xin chào'))), 'bản trên GitHub phải được mã hóa');
  db.close();

  const fresh = path.join(dir, 'b', 'dao-chill.db');
  const restored = await make().restoreIfMissing(fresh);
  assert.equal(restored.restored, true);
  const copy = new GameDatabase(fresh);
  assert.equal(copy.getMeta('thu'), 'xin chào đảo');
  assert.equal(JSON.parse(copy.get('SELECT data FROM profiles WHERE id = ?', 'abc').data).coins, 123);
  copy.close();
});

test('không đổi thì không đẩy lại; đổi thì đẩy bản mới', async () => {
  reset();
  const db = new GameDatabase(path.join(dir, 'c', 'dao-chill.db'));
  db.setMeta('v', '1');
  const snap = make();
  assert.ok((await snap.push(db)).uploaded);
  assert.equal((await snap.push(db)).skipped, 'unchanged');
  db.setMeta('v', '2');
  assert.ok((await snap.push(db)).uploaded);
  assert.equal(state.blobs.size, 2);
  assert.equal(snap.status().uploads, 2);
  db.close();
});

test('có tệp dữ liệu tại chỗ thì không tải đè; kho trống thì bắt đầu mới', async () => {
  reset();
  const file = path.join(dir, 'd', 'dao-chill.db');
  const empty = await make().restoreIfMissing(file);
  assert.deepEqual(empty, { restored: false, reason: 'empty-remote' });
  new GameDatabase(file).close();
  const local = await make().restoreIfMissing(file);
  assert.equal(local.reason, 'local');
});

test('GitHub lỗi tạm thời: thử lại rồi khôi phục được', async () => {
  reset();
  const db = new GameDatabase(path.join(dir, 'e', 'dao-chill.db'));
  db.setMeta('k', 'v');
  await make().push(db);
  db.close();
  state.fail = 2;
  const out = path.join(dir, 'f', 'dao-chill.db');
  assert.equal((await make().restoreIfMissing(out)).restored, true);
});

test('KHÔNG khởi động với dữ liệu rỗng khi GitHub hỏng hoặc sai khóa', async () => {
  reset();
  const db = new GameDatabase(path.join(dir, 'g', 'dao-chill.db'));
  db.setMeta('k', 'v');
  await make().push(db);
  db.close();

  const a = path.join(dir, 'h', 'dao-chill.db');
  state.fail = 99;
  await assert.rejects(make().restoreIfMissing(a), /Máy chủ dừng/);
  assert.equal(existsSync(a), false, 'không được tạo tệp rỗng');

  state.fail = 0;
  const b = path.join(dir, 'i', 'dao-chill.db');
  await assert.rejects(make({ secret: 'sai-khoa-nhung-van-rat-dai' }).restoreIfMissing(b), /giải mã/);
  assert.equal(existsSync(b), false);
});

test('đẩy thất bại thì ghi lỗi, không ném lỗi làm sập game', async () => {
  reset();
  const db = new GameDatabase(path.join(dir, 'j', 'dao-chill.db'));
  state.fail = 99;
  const result = await make().push(db);
  assert.ok(result.error);
  db.close();
});

test('cấu hình từ biến môi trường: tắt, đủ, hoặc thiếu thì báo rõ', () => {
  assert.equal(snapshotFromEnv({}), null);
  assert.ok(snapshotFromEnv({ SNAPSHOT_REPO: 'o/r', SNAPSHOT_TOKEN: 'tok', SNAPSHOT_KEY: SECRET }));
  assert.throws(() => snapshotFromEnv({ SNAPSHOT_REPO: 'o/r' }), /SNAPSHOT_TOKEN.*SNAPSHOT_KEY|SNAPSHOT_KEY/);
  assert.throws(() => snapshotFromEnv({ SNAPSHOT_REPO: 'sai', SNAPSHOT_TOKEN: 'x', SNAPSHOT_KEY: SECRET }), /SNAPSHOT_REPO/);
  assert.throws(() => snapshotFromEnv({ SNAPSHOT_REPO: 'o/r', SNAPSHOT_TOKEN: 'x', SNAPSHOT_KEY: 'ngan' }), /16 ký tự/);
});

test('khôi phục đọc đúng nội dung tệp (không bỏ sót byte)', async () => {
  reset();
  const file = path.join(dir, 'k', 'dao-chill.db');
  const db = new GameDatabase(file);
  for (let i = 0; i < 300; i += 1) db.run('INSERT INTO profiles (id, data, last_seen) VALUES (?, ?, ?)', `p${i}`, 'x'.repeat(200), i);
  await make().push(db);
  db.close();
  const out = path.join(dir, 'l', 'dao-chill.db');
  await make().restoreIfMissing(out);
  const copy = new GameDatabase(out);
  assert.equal(copy.get('SELECT COUNT(*) AS n FROM profiles').n, 300);
  copy.close();
  assert.ok(readFileSync(out).subarray(0, 15).toString() === 'SQLite format 3');
});

test('tắt máy chủ êm thì đẩy bản cuối, /healthz báo trạng thái', async () => {
  reset();
  const { createGameServer } = await import('../server.js');
  const file = path.join(dir, 'm', 'dao-chill.db');
  const snap = make();
  const server = createGameServer({ dbFile: file, backupDir: path.join(dir, 'm', 'bk'), snapshot: snap });
  await new Promise((resolve) => server.httpServer.listen(0, resolve));
  const res = await fetch(`http://127.0.0.1:${server.httpServer.address().port}/healthz`);
  const health = await res.json();
  assert.ok(health.snapshot && 'uploads' in health.snapshot, JSON.stringify(health));
  server.db.setMeta('cuoi', 'bản cuối');
  await server.close();
  assert.equal(state.blobs.size >= 1, true, 'phải có bản đẩy lúc tắt');
  const out = path.join(dir, 'n', 'dao-chill.db');
  await make().restoreIfMissing(out);
  const copy = new GameDatabase(out);
  assert.equal(copy.getMeta('cuoi'), 'bản cuối');
  copy.close();
});
