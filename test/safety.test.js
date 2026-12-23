import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { io as connect } from 'socket.io-client';
import { createGameServer } from '../server.js';
import { GameDatabase } from '../server/Database.js';
import { loadConfig } from '../server/config.js';
import { createFilter } from '../server/profanity.js';
import { ProgressStore, publicIdOf } from '../server/ProgressStore.js';
import { EVENTS } from '../shared/config.js';
import { groundHeight } from '../shared/world.js';

const dir = mkdtempSync(path.join(tmpdir(), 'dao-safety-'));
const ADMIN = 'quan-tri-thu-nghiem-0123456789';
const clients = [];
let server;
let url;

before(async () => {
  server = createGameServer({
    dbFile: path.join(dir, 'game.db'),
    backupDir: path.join(dir, 'backups'),
    config: { adminToken: ADMIN, maxConnectionsPerIp: 12, incomeAlert: 500 },
  });
  server.httpServer.listen(0);
  await new Promise((resolve) => server.httpServer.once('listening', resolve));
  url = `http://127.0.0.1:${server.httpServer.address().port}`;
});
after(async () => {
  clients.forEach((c) => c.disconnect());
  await server.close();
  rmSync(dir, { recursive: true, force: true });
});

const token = (c) => c.charCodeAt(0).toString(16).padStart(2, '0').repeat(16); // Chìa khóa hợp lệ (32 ký tự hex)
const ask = (socket, event, data = {}) => socket.timeout(2000).emitWithAck(event, data);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const next = (socket, event) => new Promise((resolve) => socket.once(event, resolve));

async function player(nickname, secret) {
  const socket = connect(url, { transports: ['websocket'], forceNew: true });
  clients.push(socket);
  const kicked = [];
  const notices = [];
  const chat = [];
  socket.on(EVENTS.KICKED, (m) => kicked.push(m));
  socket.on(EVENTS.NOTICE, (m) => notices.push(m));
  socket.on(EVENTS.CHAT_MESSAGE, (m) => chat.push(m));
  const res = await ask(socket, EVENTS.JOIN, { nickname, token: token(secret) });
  return { socket, res, kicked, notices, chat, id: publicIdOf(token(secret)) };
}

const admin = async (method, route, body, auth = `Bearer ${ADMIN}`) => {
  const res = await fetch(`${url}/admin/api${route}`, {
    method, headers: { 'content-type': 'application/json', ...(auth ? { authorization: auth } : {}) }, body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => null) };
};

// ---------- Cơ sở dữ liệu ----------
test('chuyển dữ liệu JSON cũ sang SQLite đúng một lần, bỏ qua dữ liệu rác', () => {
  const folder = mkdtempSync(path.join(dir, 'migrate-'));
  const legacy = path.join(folder, 'progress.json');
  const id = '0123456789abcdef';
  writeFileSync(legacy, JSON.stringify({
    profiles: [{ profile: { id, coins: 77, rod: 1, bag: { clam: 3, hack: 99 }, dex: {}, best: {}, blocked: [] }, lastSeen: 5 }, { profile: null }],
    gardens: { 'island-1': [{ type: 'straw', readyAt: 1, total: 5 }, { type: 'bogus', readyAt: 1, total: 5 }] },
  }));
  const dbFile = path.join(folder, 'new.db');
  const store = new ProgressStore(dbFile, { legacyJson: legacy });
  assert.equal(existsSync(legacy), false);
  assert.equal(existsSync(`${legacy}.migrated`), true);
  assert.equal(store.garden('island-1')[0].type, 'straw');
  assert.equal(store.garden('island-1')[1], null);
  store.close();
  const again = new ProgressStore(dbFile);
  const rows = again.db.all('SELECT id FROM profiles');
  assert.deepEqual(rows.map((r) => r.id), [id]);
  assert.equal(JSON.parse(again.db.get('SELECT data FROM profiles WHERE id = ?', id).data).bag.hack, undefined);
  again.close();
});

test('tiến trình còn nguyên khi mở lại, dữ liệu hỏng không làm sập, số dư có trần', () => {
  const file = path.join(dir, 'persist.db');
  const store = new ProgressStore(file);
  const profile = store.openProfile(token('a'));
  profile.coins = 5_000_000;
  profile.bag.clam = 5000;
  store.changed(profile);
  store.close();

  const reopened = new ProgressStore(file);
  const back = reopened.openProfile(token('a'));
  assert.equal(back.coins, 1_000_000);
  assert.equal(back.bag.clam, 999);
  const id = back.id;
  reopened.close();
  const raw = new GameDatabase(file);
  raw.run('UPDATE profiles SET data = ? WHERE id = ?', '{hong', id);
  raw.close();

  const broken = new ProgressStore(file);
  assert.equal(broken.openProfile(token('a')).coins, 20); // Hồ sơ mới thay cho bản hỏng
  broken.close();
});

test('sao lưu nhất quán, giữ số bản mới nhất và khôi phục được', () => {
  const file = path.join(dir, 'backup-src.db');
  const db = new GameDatabase(file);
  db.run('INSERT INTO profiles (id, data, last_seen) VALUES (?, ?, ?)', 'aaaaaaaaaaaaaaaa', JSON.stringify({ id: 'aaaaaaaaaaaaaaaa', coins: 9 }), 1);
  const folder = path.join(dir, 'bk');
  for (let i = 0; i < 4; i += 1) db.backup(folder, { keep: 2, now: new Date(Date.UTC(2026, 0, 1, i)) });
  const files = readdirSync(folder).sort();
  assert.equal(files.length, 2);
  const copy = new GameDatabase(path.join(folder, files.at(-1)));
  assert.equal(JSON.parse(copy.get('SELECT data FROM profiles').data).coins, 9);
  copy.close();
  db.close();
});

test('cảnh báo khi một hồ sơ kiếm quá nhiều trong một giờ', () => {
  const alerts = [];
  const store = new ProgressStore(null, { incomeAlert: 100, onAnomaly: (a) => alerts.push(a) });
  const p = store.openProfile(token('b'));
  p.coins += 60; store.changed(p);
  assert.equal(alerts.length, 0);
  p.coins += 60; store.changed(p);
  p.coins += 500; store.changed(p);
  assert.equal(alerts.length, 1); // Chỉ báo một lần mỗi giờ
  assert.equal(alerts[0].profile, p.id);
  store.close();
});

test('đọc cấu hình môi trường, giá trị sai quay về mặc định', () => {
  const c = loadConfig({ PORT: 'abc', ADMIN_TOKEN: 'ngan', TRUST_PROXY: '1', ROOM_CAPACITY: '99999' }, '/srv/app');
  assert.equal(c.port, 3000);
  assert.equal(c.adminToken, '');
  assert.equal(c.adminTokenTooShort, true);
  assert.equal(c.trustProxy, 1);
  assert.equal(c.roomCapacity, 24);
  assert.equal(c.dbFile, path.join('/srv/app', 'data', 'dao-chill.db'));
});

// ---------- Bộ lọc ----------
test('bộ lọc từ tục: che từ xấu, không che từ bình thường', () => {
  const f = createFilter({ extra: ['# ghi chú', 'tuchoi'] });
  const clean = (t) => f.clean(t).text;
  assert.equal(clean('địt mẹ'), '*** mẹ');
  assert.equal(clean('s h i t'), '*******');
  assert.equal(clean('f.u.c.k you'), '******* you');
  assert.equal(clean('b1tch'), '*****');
  assert.equal(clean('tuchoi nhé'), '****** nhé');
  for (const fine of ['Các bạn đi đâu đấy', 'nấm shiitake', 'cocktail', 'assistant', 'có lon nước', 'đi chơi', 'hoc sinh gioi', 'class pass']) assert.equal(f.clean(fine).flagged, false, fine);
});

// ---------- Chat, báo cáo, kiểm duyệt ----------
test('chat chung và chat riêng đều che từ tục; tên tục bị thay', async () => {
  const a = await player('An', 'a');
  const b = await player('Binh', 'b');
  const rude = await player('fuck', 'c');
  assert.match(rude.res.players.find((p) => p.id === rude.res.selfId).nickname, /^Khách \d{4}$/);

  const sent = await ask(a.socket, EVENTS.CHAT_SEND, { text: 'đồ shit nè' });
  assert.equal(sent.ok, true);
  assert.equal(sent.filtered, true);
  await sleep(80);
  assert.equal(b.chat.at(-1).text, 'đồ **** nè');

  const heard = next(b.socket, EVENTS.DM_MESSAGE);
  const dm = await ask(a.socket, EVENTS.DM_SEND, { to: b.socket.id, text: 'vcl thật' });
  assert.equal(dm.message.text, '*** thật');
  assert.equal((await heard).text, '*** thật');
  [a, b, rude].forEach((p) => p.socket.disconnect());
});

test('nói tục lặp lại thì tự bị tắt tiếng vài phút, vào lại vẫn bị', async () => {
  const a = await player('Gấu', 'd');
  await sleep(10);
  let last;
  for (let i = 0; i < 4; i += 1) { last = await ask(a.socket, EVENTS.CHAT_SEND, { text: 'shit' }); await sleep(1300); }
  assert.match(last.notice, /tắt tiếng/);
  const blocked = await ask(a.socket, EVENTS.CHAT_SEND, { text: 'xin chào' });
  assert.equal(blocked.ok, false);
  assert.match(blocked.error, /tắt tiếng/);
  a.socket.disconnect();
  await sleep(50);
  const again = await player('Gấu', 'd');
  assert.match(again.res.notice, /tắt tiếng/);
  assert.equal((await ask(again.socket, EVENTS.CHAT_SEND, { text: 'xin chào' })).ok, false);
  const row = server.mod.active('mute', { profile: again.id });
  server.mod.revoke(row.id, 'test');
  again.socket.disconnect();
}, { timeout: 15000 });

test('báo cáo người chơi: lưu bằng chứng, chặn báo cáo trùng và spam', async () => {
  const a = await player('NanNhan', 'e');
  const b = await player('KeXau', 'f');
  const c = await player('NguoiThu3', 'g');
  await ask(b.socket, EVENTS.CHAT_SEND, { text: 'tin cần làm bằng chứng' });
  assert.equal((await ask(a.socket, EVENTS.REPORT, { id: a.socket.id, reason: 'abuse' })).ok, false); // Tự báo cáo
  assert.equal((await ask(a.socket, EVENTS.REPORT, { id: b.socket.id, reason: 'kỳ lạ' })).ok, false);
  const ok = await ask(a.socket, EVENTS.REPORT, { id: b.socket.id, reason: 'abuse', note: '  chửi‮ tôi  ' });
  assert.equal(ok.ok, true);
  assert.equal((await ask(a.socket, EVENTS.REPORT, { id: b.socket.id, reason: 'spam' })).ok, false); // Trùng trong 1 giờ
  assert.equal((await ask(c.socket, EVENTS.REPORT, { id: b.socket.id, reason: 'abuse' })).ok, true);

  const list = await admin('GET', '/reports');
  const mine = list.body.filter((r) => r.target === b.id);
  assert.equal(mine.length, 2);
  assert.equal(mine[0].distinct, 2);
  const withNote = mine.find((r) => r.reporter === a.id);
  assert.equal(withNote.note, 'chửi tôi');
  assert.equal(withNote.evidence[0].text, 'tin cần làm bằng chứng');
  assert.equal(withNote.target_name, 'KeXau');
  assert.equal((await admin('POST', `/reports/${withNote.id}/resolve`, { status: 'resolved' })).body.ok, true);
  [a, b, c].forEach((p) => p.socket.disconnect());
});

// ---------- Công cụ quản trị ----------
test('API quản trị cần đúng mã, sai nhiều lần thì bị khóa tạm', async () => {
  assert.equal((await admin('GET', '/players', null, null)).status, 401);
  assert.equal((await admin('GET', '/players', null, 'Bearer sai')).status, 401);
  assert.equal((await admin('GET', '/players')).status, 200);
  assert.equal((await fetch(`${url}/metrics`)).status, 401);
  const metrics = await fetch(`${url}/metrics`, { headers: { authorization: `Bearer ${ADMIN}` } });
  assert.match(await metrics.text(), /daochill_online \d+/);
  const health = await (await fetch(`${url}/healthz`)).json();
  assert.equal(health.ok, true);

  const off = createGameServer({});
  off.httpServer.listen(0);
  await new Promise((resolve) => off.httpServer.once('listening', resolve));
  const res = await fetch(`http://127.0.0.1:${off.httpServer.address().port}/admin/api/players`, { headers: { authorization: `Bearer ${ADMIN}` } });
  assert.equal(res.status, 404); // Không đặt ADMIN_TOKEN thì tắt hẳn
  await off.close();
});

test('quản trị: tắt tiếng, bỏ tắt tiếng, đuổi, cấm, bỏ cấm và thông báo', async () => {
  const a = await player('Mot', 'h');
  const b = await player('Hai', 'i');
  const listed = await admin('GET', '/players');
  assert.ok(listed.body.some((p) => p.profile === a.id && p.nickname === 'Mot'));
  assert.equal(listed.body.some((p) => 'ip' in p && p.ip && p.ip.includes('.')), false); // Không lộ địa chỉ IP thô

  const muted = await admin('POST', '/mute', { profile: a.id, minutes: 30, reason: 'thử nghiệm' });
  assert.equal(muted.body.ok, true);
  const refusedChat = await ask(a.socket, EVENTS.CHAT_SEND, { text: 'alo' });
  assert.match(refusedChat.error, /thử nghiệm/);
  assert.equal((await ask(a.socket, EVENTS.DM_SEND, { to: b.socket.id, text: 'alo' })).ok, false);
  await admin('POST', '/unsanction', { id: muted.body.sanction.id });
  assert.equal((await ask(a.socket, EVENTS.CHAT_SEND, { text: 'alo lại' })).ok, true);

  const notice = next(b.socket, EVENTS.NOTICE);
  await admin('POST', '/notice', { text: 'Bảo trì lúc 22h' });
  assert.equal((await notice).text, 'Bảo trì lúc 22h');

  const gone = next(a.socket, 'disconnect');
  assert.equal((await admin('POST', '/kick', { profile: a.id, reason: 'làm phiền' })).body.kicked, 1);
  await gone;
  assert.match(a.kicked[0].message, /làm phiền/);
  assert.equal((await player('Mot', 'h')).res.ok, true); // Đuổi chỉ ngắt kết nối, vào lại được

  const ban = await admin('POST', '/ban', { profile: a.id, minutes: 60, reason: 'phá đảo' });
  assert.equal(ban.body.ok, true);
  await sleep(100);
  const sameKey = await player('Mot', 'h');
  assert.equal(sameKey.res.ok, false);
  assert.equal(sameKey.res.banned, true);
  assert.match(sameKey.res.error, /phá đảo/);
  const sameNetwork = await player('Khac', 'j'); // Cùng địa chỉ mạng trong ngày bị cấm
  assert.equal(sameNetwork.res.ok, false);
  await admin('POST', '/unsanction', { id: ban.body.sanction.id });
  assert.equal((await player('Mot', 'h')).res.ok, true);
  assert.equal((await admin('POST', '/mute', { profile: 'zz' })).status, 400);
  assert.ok((await admin('GET', '/audit')).body.some((r) => r.action === 'ban'));
  b.socket.disconnect();
});

test('chat riêng và báo cáo cũng nằm sau cửa kiểm duyệt khi người gửi bị cấm vào lại', async () => {
  const row = server.mod.sanction({ kind: 'mute', profile: publicIdOf(token('k')), name: 'K', reason: 'x', minutes: 1, by: 'test' });
  const k = await player('Ka', 'k');
  const other = await player('Ha', 'l');
  assert.equal((await ask(k.socket, EVENTS.DM_SEND, { to: other.socket.id, text: 'alo' })).ok, false);
  server.mod.revoke(row.id, 'test');
  [k, other].forEach((p) => p.socket.disconnect());
});

// ---------- Chống gian lận ----------
test('không bay: độ cao và thời gian trên không bị giới hạn', async () => {
  const a = await player('Bay', 'm');
  const b = await player('Xem', 'n');
  const spot = a.res.players.find((p) => p.id === a.res.selfId);
  a.socket.emit(EVENTS.MOVE, { x: spot.x, y: 7, z: spot.z, ry: 0, anim: 'jump' });
  await sleep(100);
  const flown = server.manager.getRoomOf(a.socket.id).players.get(a.socket.id);
  assert.ok(flown.y <= groundHeight(spot.x, spot.z) + 1.31, `y=${flown.y}`);
  await sleep(1700);
  a.socket.emit(EVENTS.MOVE, { x: spot.x, y: groundHeight(spot.x, spot.z) + 0.8, z: spot.z, ry: 0, anim: 'jump' });
  await sleep(100);
  assert.equal(flown.anim, 'idle'); // Nhảy liên tục quá lâu thì coi như đã đáp xuống
  [a, b].forEach((p) => p.socket.disconnect());
});

test('dịch chuyển giả liên tục thì bị ngắt kết nối', async () => {
  const a = await player('Nhanh', 'o');
  for (let i = 0; i < 50; i += 1) a.socket.emit(EVENTS.MOVE, { x: i % 2 ? 80 : -80, y: 0, z: 0, ry: 0, anim: 'run' });
  await sleep(400);
  assert.equal(a.socket.connected, false);
  assert.match(a.kicked[0].message, /không hợp lệ/);
  assert.ok(server.db.all('SELECT * FROM audit WHERE action = ?', 'speed_kick').length >= 1);
});

test('tràn gói tin thì bị ngắt kết nối, kết nối theo địa chỉ có giới hạn', async () => {
  const a = await player('Spam', 'p');
  for (let i = 0; i < 1500; i += 1) a.socket.emit('rac', i);
  await sleep(500);
  assert.equal(a.socket.connected, false);
  assert.match(a.kicked[0].message, /quá nhanh/);

  const open = [];
  for (let i = 0; i < 14; i += 1) {
    const socket = connect(url, { transports: ['websocket'], forceNew: true, reconnection: false });
    clients.push(socket);
    open.push(new Promise((resolve) => { socket.on('connect', () => resolve(true)); socket.on('connect_error', () => resolve(false)); }));
  }
  const results = await Promise.all(open);
  assert.ok(results.filter(Boolean).length <= 12);
  assert.ok(results.includes(false));
});
