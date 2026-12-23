// Quản trị viên điều hành ngay trong game: đăng nhập, quyền, xử lý báo cáo, huy hiệu, chống mạo danh.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { io as connect } from 'socket.io-client';
import { createGameServer } from '../server.js';
import { looksOfficial } from '../server/adminHandlers.js';
import { publicIdOf } from '../server/ProgressStore.js';
import { EVENTS } from '../shared/config.js';
import { homeRoomId } from '../shared/home.js';

const dir = mkdtempSync(path.join(tmpdir(), 'dao-admin-'));
const SECRET = 'quan-tri-trong-game-0123456789';
const clients = [];
let server;
let url;

before(async () => {
  server = createGameServer({ dbFile: path.join(dir, 'game.db'), backupDir: path.join(dir, 'b'), friendMs: 50, config: { adminToken: SECRET, maxConnectionsPerIp: 40 } });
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
const act = (p, body) => ask(p.socket, EVENTS.ADMIN_ACT, body);

async function player(nickname, secret, roomId) {
  const socket = connect(url, { transports: ['websocket'], forceNew: true });
  clients.push(socket);
  const got = { kicked: [], notices: [], alerts: [], badges: [], chat: [] };
  socket.on(EVENTS.KICKED, (m) => got.kicked.push(m));
  socket.on(EVENTS.NOTICE, (m) => got.notices.push(m));
  socket.on(EVENTS.ADMIN_ALERT, (m) => got.alerts.push(m));
  socket.on(EVENTS.ADMIN_BADGE, (m) => got.badges.push(m));
  socket.on(EVENTS.CHAT_MESSAGE, (m) => got.chat.push(m));
  const res = await ask(socket, EVENTS.JOIN, { nickname, token: token(secret), roomId });
  return { socket, res, ...got, id: publicIdOf(token(secret)) };
}

test('nhận diện tên giả danh quản trị', () => {
  for (const bad of ['Admin', 'ADMIN_01', 'Quản Trị Viên', 'quan.tri', 'Điều hành', 'GM', 'mod2', 'Moderator', 'Hỗ trợ', 'a d m i n']) assert.equal(looksOfficial(bad), true, bad);
  for (const good of ['Mai', 'Bé Na', 'Modest', 'Gấu Con', 'Rùa']) assert.equal(looksOfficial(good), false, good);
});

test('người thường không đặt được tên quản trị, không dùng được lệnh quản trị', async () => {
  const fake = await player('Admin', 'a');
  assert.match(fake.res.players.find((p) => p.id === fake.socket.id).nickname, /^Khách \d{4}$/);
  assert.equal((await act(fake, { action: 'overview' })).ok, false);
  assert.equal((await act(fake, { action: 'ban', profile: publicIdOf(token('b')) })).ok, false);
  assert.equal((await ask(fake.socket, EVENTS.ADMIN_LOGIN, { token: 'sai-sai-sai-sai-sai' })).ok, false);
  assert.equal((await act(fake, { action: 'overview' })).ok, false); // Đăng nhập sai không cấp quyền
  assert.equal((await ask(fake.socket, EVENTS.ADMIN_LOGIN, { token: { $ne: 1 } })).ok, false);
});

test('đăng nhập quản trị: huy hiệu, báo cáo trực tiếp, xử lý và giải quyết báo cáo', async () => {
  const boss = await player('Chu Dao', 'c');
  const mai = await player('Mai', 'd');
  const lan = await player('Lan', 'e');
  const login = await ask(boss.socket, EVENTS.ADMIN_LOGIN, { token: SECRET });
  assert.equal(login.ok, true);
  await sleep(100);
  assert.ok(mai.badges.some((b) => b.id === boss.socket.id && b.admin === true));
  // Người vào sau thấy huy hiệu trong danh sách; tin nhắn của quản trị có cờ admin
  const late = await player('Nam', 'f');
  assert.equal(late.res.players.find((p) => p.id === boss.socket.id).admin, true);
  assert.equal(late.res.players.find((p) => p.id === mai.socket.id).admin, undefined);
  await ask(boss.socket, EVENTS.CHAT_SEND, { text: 'Chào cả đảo' });
  await sleep(80);
  assert.equal(mai.chat.at(-1).admin, true);
  await ask(mai.socket, EVENTS.CHAT_SEND, { text: 'chào' });
  await sleep(80);
  assert.equal(boss.chat.at(-1).admin, undefined);

  // Báo cáo mới đẩy thẳng tới quản trị viên
  assert.equal((await ask(lan.socket, EVENTS.REPORT, { id: mai.socket.id, reason: 'abuse', note: 'chửi bậy' })).ok, true);
  await sleep(100);
  assert.equal(boss.alerts.at(-1).reports, 1);
  assert.match(boss.alerts.at(-1).text, /Mai/);
  assert.equal(mai.alerts.length, 0);

  const overview = await act(boss, { action: 'overview' });
  assert.equal(overview.reports.length, 1);
  assert.equal(overview.reports[0].target, mai.id);
  assert.ok(overview.players.some((p) => p.profile === mai.id && p.roomId.startsWith('island-')));

  // Xử lý ngay từ báo cáo: tắt tiếng + tự giải quyết báo cáo
  const muted = await act(boss, { action: 'mute', profile: mai.id, minutes: 10, reason: 'chửi bậy', reportId: overview.reports[0].id });
  assert.equal(muted.ok, true);
  assert.match(muted.message, /Mai/);
  assert.match(mai.notices.at(-1).text, /tắt tiếng/);
  assert.match((await ask(mai.socket, EVENTS.CHAT_SEND, { text: 'alo' })).error, /chửi bậy/);
  assert.equal((await act(boss, { action: 'reports' })).reports.length, 0);
  const sanctions = (await act(boss, { action: 'overview' })).sanctions;
  assert.equal((await act(boss, { action: 'unsanction', id: sanctions[0].id })).ok, true);
  assert.equal((await ask(mai.socket, EVENTS.CHAT_SEND, { text: 'alo' })).ok, true);

  // Chọn người theo id kết nối (từ danh sách người trên đảo)
  assert.equal((await act(boss, { action: 'mute', id: lan.socket.id, minutes: 1 })).ok, true);
  // Thông báo, mời ra, cấm
  const notice = new Promise((r) => mai.socket.once(EVENTS.NOTICE, r));
  assert.equal((await act(boss, { action: 'notice', text: 'Bảo trì 22h' })).ok, true);
  assert.equal((await notice).text, 'Bảo trì 22h');
  assert.equal((await act(boss, { action: 'notice', text: '   ' })).ok, false);
  assert.equal((await act(boss, { action: 'kick', profile: late.id, reason: 'thử' })).kicked, 1);
  assert.match(late.kicked[0].message, /thử/);
  const ban = await act(boss, { action: 'ban', profile: mai.id, minutes: 5, reason: 'phá đảo' });
  assert.equal(ban.ok, true);
  await sleep(80);
  assert.equal(mai.kicked.length, 1);
  await act(boss, { action: 'unsanction', id: ban.sanction.id });

  // Nhật ký ghi tên quản trị viên
  const audit = (await act(boss, { action: 'audit' })).audit;
  assert.ok(audit.some((r) => r.action === 'admin_login'));
  assert.ok(audit.some((r) => r.action === 'ban' && r.actor.includes('Chu Dao')));

  // Đăng xuất thu hồi quyền và huy hiệu
  assert.equal((await act(boss, { action: 'logout' })).ok, true);
  assert.equal((await act(boss, { action: 'overview' })).ok, false);
  await sleep(80);
  assert.equal(lan.badges.at(-1).admin, false);
});

test('quản trị không tự phạt mình, không phạt quản trị khác', async () => {
  const boss = await player('Chu Dao 2', 'g');
  const other = await player('Chu Dao 3', 'h');
  assert.equal((await ask(boss.socket, EVENTS.ADMIN_LOGIN, { token: SECRET })).ok, true);
  assert.equal((await ask(other.socket, EVENTS.ADMIN_LOGIN, { token: SECRET })).ok, true);
  assert.match((await act(boss, { action: 'ban', profile: boss.id })).error, /chính mình/);
  assert.match((await act(boss, { action: 'kick', id: other.socket.id })).error, /quản trị viên khác/);
  assert.equal((await act(boss, { action: 'mute', profile: 'zz' })).ok, false);
  assert.equal((await act(boss, { action: 'hack' })).ok, false);
});

test('quản trị vào xem nhà riêng của người bị báo cáo, người thường thì không', async () => {
  const owner = await player('Chu Nha', 'i');
  const home = homeRoomId(owner.id);
  const boss = await player('Chu Dao 4', 'j');
  const stranger = await player('Nguoi La', 'k');
  assert.equal((await ask(owner.socket, EVENTS.JOIN, { nickname: 'Chu Nha', token: token('i'), roomId: home })).ok, true);
  const refused = await ask(stranger.socket, EVENTS.JOIN, { nickname: 'Nguoi La', token: token('k'), roomId: home });
  assert.equal(refused.ok, false);
  assert.equal(refused.stay, true);
  await ask(boss.socket, EVENTS.ADMIN_LOGIN, { token: SECRET });
  const visit = await ask(boss.socket, EVENTS.JOIN, { nickname: 'Chu Dao 4', token: token('j'), roomId: home });
  assert.equal(visit.ok, true);
  assert.equal(visit.room.id, home);
  const audit = (await act(boss, { action: 'audit' })).audit;
  assert.ok(audit.some((r) => r.action === 'admin_visit_home'));
  // Quản trị viên vào rồi vẫn không sửa được đồ trong nhà
  const edit = await ask(boss.socket, EVENTS.HOME_ACT, { action: 'access', access: 'closed' });
  assert.equal(edit.ok, false);
});

test('máy chủ chưa đặt ADMIN_TOKEN thì không đăng nhập quản trị được', async () => {
  const off = createGameServer({});
  off.httpServer.listen(0);
  await new Promise((r) => off.httpServer.once('listening', r));
  const socket = connect(`http://127.0.0.1:${off.httpServer.address().port}`, { transports: ['websocket'], forceNew: true });
  const res = await ask(socket, EVENTS.ADMIN_LOGIN, { token: SECRET });
  assert.equal(res.ok, false);
  socket.disconnect();
  await off.close();
});

test('thử mã quản trị dồn dập thì bị chặn tạm, kể cả khi sau đó nhập đúng', async () => {
  const guarded = createGameServer({ config: { adminToken: SECRET } });
  guarded.httpServer.listen(0);
  await new Promise((r) => guarded.httpServer.once('listening', r));
  const socket = connect(`http://127.0.0.1:${guarded.httpServer.address().port}`, { transports: ['websocket'], forceNew: true });
  let last;
  for (let i = 0; i < 12; i += 1) {
    last = await ask(socket, EVENTS.ADMIN_LOGIN, { token: `sai-${i}` });
    if (i < 2) assert.equal(last.ok, false);
    await sleep(25);
  }
  // Bộ giới hạn tốc độ của kết nối chặn trước khi tới lần nhập đúng (bộ khóa theo địa chỉ mạng của trang /admin/ vẫn đã có test riêng)
  const right = await ask(socket, EVENTS.ADMIN_LOGIN, { token: SECRET });
  assert.equal(right.ok, false);
  socket.disconnect();
  await guarded.close();
});
