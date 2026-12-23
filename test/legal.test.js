// Đồng ý điều khoản, nhóm tuổi, chế độ an toàn cho trẻ em, xuất / xóa dữ liệu và dọn dữ liệu cũ.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { io as connect } from 'socket.io-client';
import { createGameServer } from '../server.js';
import { GameDatabase } from '../server/Database.js';
import { loadConfig } from '../server/config.js';
import { ProgressStore, publicIdOf, restoreProfile } from '../server/ProgressStore.js';
import { EVENTS } from '../shared/config.js';
import { createProfile, publicProfile } from '../shared/economy.js';
import { canDm, canPublicChat, cleanConsent, LEGAL, parseConsent, strictest } from '../shared/legal.js';

const dir = mkdtempSync(path.join(tmpdir(), 'dao-legal-'));
const clients = [];
let server;
let url;

before(async () => {
  server = createGameServer({ dbFile: path.join(dir, 'game.db'), friendMs: 50, config: { requireConsent: true, maxConnectionsPerIp: 60 } });
  server.httpServer.listen(0);
  await new Promise((r) => server.httpServer.once('listening', r));
  url = `http://127.0.0.1:${server.httpServer.address().port}`;
});
after(async () => {
  clients.forEach((c) => c.disconnect());
  await server.close();
  rmSync(dir, { recursive: true, force: true });
});

const token = (c) => c.charCodeAt(0).toString(16).padStart(2, '0').repeat(16);
const ask = (socket, event, data = {}) => socket.timeout(2000).emitWithAck(event, data);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const consent = (age) => ({ v: LEGAL.version, age });

async function player(nickname, secret, age) {
  const socket = connect(url, { transports: ['websocket'], forceNew: true });
  clients.push(socket);
  const got = { chat: [], dms: [], disconnected: false };
  socket.on(EVENTS.CHAT_MESSAGE, (m) => got.chat.push(m));
  socket.on(EVENTS.DM_MESSAGE, (m) => got.dms.push(m));
  socket.on('disconnect', () => { got.disconnected = true; });
  const res = await ask(socket, EVENTS.JOIN, { nickname, token: token(secret), ...(age ? { consent: consent(age) } : {}) });
  return { socket, res, got, id: publicIdOf(token(secret)) };
}

test('quy tắc nhóm tuổi: ai chat chung, ai nhắn riêng, và chỉ được chặt hơn', () => {
  assert.equal(canPublicChat('u13'), false);
  assert.equal(canPublicChat('u16'), true);
  assert.equal(canDm('u13'), false);
  assert.equal(canDm('u16'), false);
  assert.equal(canDm('adult'), true);
  assert.equal(canDm(undefined), true); // Hồ sơ cũ chưa khai: không hạn chế (máy chủ bật requireConsent sẽ bắt khai)
  assert.equal(strictest('adult', 'u13'), 'u13');
  assert.equal(strictest('u13', 'adult'), 'u13');
  assert.equal(strictest(undefined, 'u16'), 'u16');
  assert.equal(parseConsent({ v: LEGAL.version, age: 'adult' }).age, 'adult');
  assert.equal(parseConsent({ v: 999, age: 'adult' }), null);
  assert.equal(parseConsent({ v: LEGAL.version, age: 'god' }), null);
  assert.equal(parseConsent('x'), null);
  assert.equal(cleanConsent({ v: 1, at: 5, age: 'u16', extra: 1 }).extra, undefined);
  assert.equal(cleanConsent({ v: 1, at: 5, age: 'bogus' }), null);
});

test('hồ sơ lưu bản ghi đồng ý, bỏ dữ liệu rác, và chỉ lộ nhóm tuổi cho client', () => {
  const p = restoreProfile({ id: 'abc', consent: { v: 1, at: 7, age: 'u13', note: 'x' } });
  assert.deepEqual(p.consent, { v: 1, at: 7, age: 'u13' });
  assert.equal(restoreProfile({ id: 'abc', consent: { age: 'adult' } }).consent, null);
  assert.equal(publicProfile(p).age, 'u13');
  assert.equal('consent' in publicProfile(p), false);
  assert.equal(publicProfile(createProfile('zz')).age, null);
});

test('máy chủ bắt buộc đồng ý: không có thì không vào được, có rồi thì lần sau không cần gửi lại', async () => {
  const none = await player('Mai', 'a');
  assert.equal(none.res.ok, false);
  assert.equal(none.res.needConsent, true);
  const bad = await player('Mai', 'a', 'god');
  assert.equal(bad.res.ok, false);
  const stale = connect(url, { transports: ['websocket'], forceNew: true });
  clients.push(stale);
  assert.equal((await ask(stale, EVENTS.JOIN, { nickname: 'Mai', token: token('a'), consent: { v: 0, age: 'adult' } })).ok, false);
  const ok = await player('Mai', 'a', 'adult');
  assert.equal(ok.res.ok, true);
  assert.equal(ok.res.profile.age, 'adult');
  // Vào lại không gửi consent: đã có bản ghi còn hiệu lực
  const again = connect(url, { transports: ['websocket'], forceNew: true });
  clients.push(again);
  assert.equal((await ask(again, EVENTS.JOIN, { nickname: 'Mai', token: token('a') })).ok, true);
});

test('đã khai nhỏ tuổi thì không nới ra bằng cách khai lại là người lớn', async () => {
  const kid = await player('Be Na', 'b', 'u13');
  assert.equal(kid.res.profile.age, 'u13');
  kid.socket.disconnect();
  await sleep(100);
  const liar = await player('Be Na', 'b', 'adult');
  assert.equal(liar.res.ok, true);
  assert.equal(liar.res.profile.age, 'u13');
  liar.socket.disconnect();
});

test('chế độ an toàn: dưới 13 không chat chung; dưới 16 không nhắn riêng và không ai nhắn riêng được cho họ', async () => {
  const kid = await player('Be Nho', 'c', 'u13');
  const teen = await player('Be Lon', 'd', 'u16');
  const adult = await player('Nguoi Lon', 'e', 'adult');
  const adult2 = await player('Nguoi Lon 2', 'f', 'adult');
  const kidChat = await ask(kid.socket, EVENTS.CHAT_SEND, { text: 'xin chào' });
  assert.equal(kidChat.ok, false);
  assert.match(kidChat.error, /dưới 13/);
  assert.equal((await ask(teen.socket, EVENTS.CHAT_SEND, { text: 'chào mọi người' })).ok, true);
  assert.equal((await ask(adult.socket, EVENTS.CHAT_SEND, { text: 'chào' })).ok, true);
  // Nhắn riêng
  assert.match((await ask(kid.socket, EVENTS.DM_SEND, { to: adult.socket.id, text: 'hi' })).error, /dưới 16/);
  assert.match((await ask(teen.socket, EVENTS.DM_SEND, { to: adult.socket.id, text: 'hi' })).error, /dưới 16/);
  assert.equal((await ask(adult.socket, EVENTS.DM_SEND, { to: teen.socket.id, text: 'bé ơi' })).ok, false);
  assert.equal((await ask(adult.socket, EVENTS.DM_SEND, { to: kid.socket.id, text: 'bé ơi' })).ok, false);
  await sleep(100);
  assert.equal(kid.got.dms.length + teen.got.dms.length, 0);
  assert.equal((await ask(adult.socket, EVENTS.DM_SEND, { to: adult2.socket.id, text: 'chào bạn' })).ok, true);
});

test('xuất dữ liệu: đúng những gì đang lưu, không có mã bí mật hay tin nhắn riêng', async () => {
  const a = await player('Mai Xuat', 'g', 'adult');
  const res = await ask(a.socket, EVENTS.ACCOUNT_EXPORT);
  assert.equal(res.ok, true);
  assert.equal(res.data.id, a.id);
  assert.equal(res.data.consent.age, 'adult');
  assert.equal(JSON.stringify(res.data).includes(token('g')), false);
  assert.equal('blocked' in res.data, false);
  assert.equal(typeof res.data.blockedCount, 'number');
  const none = connect(url, { transports: ['websocket'], forceNew: true });
  clients.push(none);
  assert.equal((await ask(none, EVENTS.ACCOUNT_EXPORT)).ok, false); // Chưa vào đảo
});

test('xóa dữ liệu: cần xác nhận, xóa hồ sơ + cây nấm + dấu vết trong bạn bè, và không bị ghi lại khi ngắt kết nối', async () => {
  const gone = await player('Se Xoa', 'h', 'adult');
  const keep = await player('Giu Lai', 'i', 'adult');
  const profile = server.store.profileById(gone.id);
  const other = server.store.profileById(keep.id);
  profile.coins = 777;
  other.friends = [{ id: gone.id, name: 'Se Xoa' }];
  other.blocked = [gone.id];
  server.store.changed(profile);
  server.store.changed(other);
  const cells = server.store.garden('island-1');
  cells[0] = { type: 'straw', owner: gone.id, ownerName: 'Se Xoa', readyAt: Date.now() + 9999, total: 9999, watered: false };
  assert.equal((await ask(gone.socket, EVENTS.ACCOUNT_DELETE, {})).ok, false);
  assert.equal((await ask(gone.socket, EVENTS.ACCOUNT_DELETE, { confirm: 'xoa' })).ok, false);
  assert.equal(server.store.profileById(gone.id)?.coins, 777); // Chưa xác nhận thì chưa xóa
  assert.equal((await ask(gone.socket, EVENTS.ACCOUNT_DELETE, { confirm: 'XOA' })).ok, true);
  await sleep(300);
  assert.equal(gone.got.disconnected, true);
  assert.equal(server.db.get('SELECT 1 AS x FROM profiles WHERE id = ?', gone.id), null);
  assert.equal(other.friends.length, 0);
  assert.equal(other.blocked.length, 0);
  assert.equal(server.store.garden('island-1')[0], null);
  server.store.flush();
  assert.equal(server.db.get('SELECT 1 AS x FROM profiles WHERE id = ?', gone.id), null); // Không bị ghi lại sau khi ngắt kết nối
  assert.ok(server.db.all('SELECT * FROM audit').some((r) => r.action === 'account_deleted'));
  // Vào lại bằng cùng mã: là hồ sơ mới, phải đồng ý lại
  const back = connect(url, { transports: ['websocket'], forceNew: true });
  clients.push(back);
  const res = await ask(back, EVENTS.JOIN, { nickname: 'Se Xoa', token: token('h') });
  assert.equal(res.needConsent, true);
});

test('xóa dữ liệu cũng dọn người chơi offline: bạn bè lưu trên đĩa được làm sạch', () => {
  const db = new GameDatabase(null);
  const store = new ProgressStore(db);
  const a = 'a'.repeat(16);
  const b = 'b'.repeat(16);
  db.run('INSERT INTO profiles (id, data, last_seen) VALUES (?, ?, ?)', b, JSON.stringify({ id: b, coins: 5, friends: [{ id: a, name: 'A' }], blocked: [a] }), 1);
  db.run('INSERT INTO profiles (id, data, last_seen) VALUES (?, ?, ?)', a, JSON.stringify({ id: a, coins: 9 }), 1);
  db.run('INSERT INTO gardens (room, data) VALUES (?, ?)', 'island-9', JSON.stringify([{ type: 'straw', owner: a, ownerName: 'A', readyAt: 1, total: 5 }, null]));
  assert.equal(store.deleteProfile(a), true);
  assert.equal(db.get('SELECT 1 AS x FROM profiles WHERE id = ?', a), null);
  const left = JSON.parse(db.get('SELECT data FROM profiles WHERE id = ?', b).data);
  assert.deepEqual(left.friends, []);
  assert.deepEqual(left.blocked, []);
  assert.equal(JSON.parse(db.get('SELECT data FROM gardens WHERE room = ?', 'island-9').data)[0], null);
  assert.equal(store.deleteProfile('zz'), false);
  store.close();
});

test('dọn dữ liệu quá hạn: báo cáo đã xử lý, hình phạt hết hạn và nhật ký cũ; giữ báo cáo đang mở và lệnh cấm vĩnh viễn', () => {
  const db = new GameDatabase(null);
  const now = Date.now();
  const old = now - 400 * 86_400_000;
  const report = (status, at) => db.run('INSERT INTO reports (at, reporter, target, target_name, reporter_name, room, reason, note, evidence, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', at, 'r', 't', 'T', 'R', 'island-1', 'abuse', '', '[]', status);
  report('resolved', old); report('open', old); report('dismissed', now);
  const sanction = (kind, until, revoked) => db.run('INSERT INTO sanctions (kind, profile, name, reason, at, until, by, revoked) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', kind, 'p', 'P', 'x', old, until, 'q', revoked);
  sanction('mute', old + 1000, 0); sanction('ban', null, 0); sanction('mute', null, 1);
  db.audit('x', 'old', {});
  db.run('UPDATE audit SET at = ?', old);
  db.audit('x', 'new', {});
  const removed = db.purge({ reportDays: 90, sanctionDays: 365, auditDays: 365 }, now);
  assert.equal(removed, 1 + 2 + 1);
  assert.deepEqual(db.all('SELECT status FROM reports ORDER BY id').map((r) => r.status), ['open', 'dismissed']);
  assert.deepEqual(db.all('SELECT kind FROM sanctions').map((r) => r.kind), ['ban']);
  assert.deepEqual(db.all('SELECT action FROM audit').map((r) => r.action), ['new']);
  assert.equal(db.purge({ reportDays: 0, sanctionDays: 0, auditDays: 0 }, now), 0);
  db.close();
});

test('cấu hình mặc định: bật đồng ý, xóa hồ sơ sau 365 ngày không quay lại, giữ báo cáo 90 ngày', () => {
  const c = loadConfig({}, '/srv/app');
  assert.equal(c.requireConsent, true);
  assert.equal(c.pruneDays, 365);
  assert.equal(c.reportKeepDays, 90);
  assert.equal(c.auditKeepDays, 365);
  assert.equal(loadConfig({ REQUIRE_CONSENT: '0', PRUNE_DAYS: '0' }, '/srv/app').requireConsent, false);
  assert.equal(loadConfig({ PRUNE_DAYS: '0' }, '/srv/app').pruneDays, 0);
});
