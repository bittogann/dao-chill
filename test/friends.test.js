import assert from 'node:assert/strict';
import { after, afterEach, before, test } from 'node:test';
import { io as connect } from 'socket.io-client';
import { createGameServer } from '../server.js';
import { restoreProfile, publicIdOf } from '../server/ProgressStore.js';
import { EVENTS } from '../shared/config.js';
import { cleanFriends, FRIENDS } from '../shared/friends.js';

let server;
let url;
const clients = [];

before(async () => {
  server = createGameServer({ rng: () => 0.5, friendMs: 150 });
  await new Promise((resolve) => server.httpServer.listen(0, resolve));
  url = `http://127.0.0.1:${server.httpServer.address().port}`;
});
after(async () => {
  clients.forEach((c) => c.disconnect());
  await server.close();
});

afterEach(async () => {
  clients.splice(0).forEach((c) => c.disconnect());
  await new Promise((resolve) => setTimeout(resolve, 60));
});

const ask = (socket, event, data = {}) => socket.timeout(2000).emitWithAck(event, data);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const secret = (n) => `f${String(n).padStart(31, '0')}`;
const idOf = (n) => publicIdOf(secret(n));

async function join(nickname, n, roomId) {
  const socket = connect(url, { transports: ['websocket'], forceNew: true });
  clients.push(socket);
  const events = [];
  for (const event of [EVENTS.FRIEND_REQUEST, EVENTS.FRIEND_STATUS, EVENTS.SOCIAL_RESULT]) socket.on(event, (m) => events.push({ event, ...m }));
  const res = await ask(socket, EVENTS.JOIN, { nickname, token: secret(n), roomId });
  return { socket, res, events, id: idOf(n), me: () => server.manager.getRoomOf(socket.id).players.get(socket.id) };
}
const waitFor = async (fn, ms = 1500) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { const v = fn(); if (v) return v; await sleep(20); }
  return null;
};
async function befriend(a, b) {
  await ask(a.socket, EVENTS.FRIEND_ASK, { to: b.socket.id });
  const req = await waitFor(() => b.events.find((e) => e.event === EVENTS.FRIEND_REQUEST && e.nickname));
  assert.ok(req, 'lời mời phải tới nơi');
  return ask(b.socket, EVENTS.FRIEND_REPLY, { from: a.socket.id, accept: true });
}

test('làm sạch dữ liệu: bỏ mục sai định dạng, trùng, chính mình và quá giới hạn', () => {
  const ok = 'a'.repeat(16);
  const list = cleanFriends([{ id: ok, name: ' Lan\n' }, { id: ok, name: 'trùng' }, { id: 'xyz', name: 'sai' }, null, { id: 'b'.repeat(16), name: 5 }, { id: 'c'.repeat(16) }, { id: 'd'.repeat(16), name: 'x'.repeat(50) }], 'c'.repeat(16));
  assert.deepEqual(list.map((f) => f.id), [ok, 'b'.repeat(16), 'd'.repeat(16)]);
  assert.equal(list[0].name, 'Lan');
  assert.equal(list[1].name, 'Bạn đảo');
  assert.equal(list[2].name.length, 16);
  assert.deepEqual(cleanFriends('x', 'a'), []);
  const many = Array.from({ length: 200 }, (_, i) => ({ id: i.toString(16).padStart(16, '0'), name: 'n' }));
  assert.equal(cleanFriends(many, 'z').length, FRIENDS.max);
  assert.equal(restoreProfile({ id: 'abc', friends: [{ id: ok, name: 'A' }, { id: 'zz' }] }).friends.length, 1);
});

test('kết bạn cần cả hai đồng ý; hai bên cùng thấy nhau trong danh sách và được lưu lại', async () => {
  const a = await join('Lan', 1);
  const b = await join('Minh', 2);
  const sent = await ask(a.socket, EVENTS.FRIEND_ASK, { to: b.socket.id });
  assert.equal(sent.ok, true);
  assert.deepEqual((await ask(a.socket, EVENTS.FRIEND_LIST)).friends, []); // Chưa đồng ý thì chưa là bạn
  const req = await waitFor(() => b.events.find((e) => e.event === EVENTS.FRIEND_REQUEST));
  assert.equal(req.nickname, 'Lan');
  const done = await ask(b.socket, EVENTS.FRIEND_REPLY, { from: a.socket.id, accept: true });
  assert.equal(done.ok, true);

  const la = (await ask(a.socket, EVENTS.FRIEND_LIST)).friends;
  const lb = (await ask(b.socket, EVENTS.FRIEND_LIST)).friends;
  assert.equal(la.length, 1);
  assert.equal(la[0].id, b.id);
  assert.equal(la[0].online, true);
  assert.equal(la[0].room.id, a.res.room.id);
  assert.equal(lb[0].id, a.id);
  assert.ok(await waitFor(() => a.events.find((e) => e.friend?.added)), 'bên mời được báo đã thành bạn');

  server.store.flush();
  const stored = server.store.db.get('SELECT data FROM profiles WHERE id = ?', a.id);
  assert.deepEqual(JSON.parse(stored.data).friends.map((f) => f.id), [b.id]);
  const again = await ask(a.socket, EVENTS.FRIEND_ASK, { to: b.socket.id });
  assert.equal(again.ok, false);
  assert.match(again.error, /đã là bạn/);
});

test('từ chối, hết hạn, rời đảo: không thành bạn', async () => {
  const a = await join('Hoa', 3);
  const b = await join('Nam', 4);
  await ask(a.socket, EVENTS.FRIEND_ASK, { to: b.socket.id });
  await waitFor(() => b.events.find((e) => e.event === EVENTS.FRIEND_REQUEST));
  await ask(b.socket, EVENTS.FRIEND_REPLY, { from: a.socket.id, accept: false });
  assert.equal(a.me().profile.friends.length, 0);
  assert.equal(b.me().profile.friends.length, 0);
  // Không có lời mời thì không trả lời được
  assert.equal((await ask(b.socket, EVENTS.FRIEND_REPLY, { from: a.socket.id, accept: true })).ok, false);
  // Người mời rời đảo trước khi được trả lời
  await ask(a.socket, EVENTS.FRIEND_ASK, { to: b.socket.id });
  await waitFor(() => b.events.filter((e) => e.event === EVENTS.FRIEND_REQUEST).length >= 2);
  a.socket.disconnect();
  const closed = await waitFor(() => b.events.find((e) => e.closed));
  assert.ok(closed);
  assert.equal((await ask(b.socket, EVENTS.FRIEND_REPLY, { from: a.socket.id, accept: true })).ok, false);
  assert.equal(b.me().profile.friends.length, 0);
});

test('người đã chặn thì không gửi/nhận được lời mời; không tự kết bạn; kiểm tra dữ liệu gửi lên', async () => {
  const a = await join('Chặn', 5);
  const b = await join('BịChặn', 6);
  await ask(a.socket, EVENTS.DM_BLOCK, { id: b.socket.id, blocked: true });
  assert.equal((await ask(a.socket, EVENTS.FRIEND_ASK, { to: b.socket.id })).ok, false);
  assert.equal((await ask(b.socket, EVENTS.FRIEND_ASK, { to: a.socket.id })).ok, false);
  for (const payload of [{ to: a.socket.id }, { to: 'khong-co' }, { to: { $ne: 1 } }, {}, null]) {
    assert.equal((await ask(a.socket, EVENTS.FRIEND_ASK, payload)).ok, false, JSON.stringify(payload));
  }
  for (const payload of [{ from: 5, accept: true }, null, {}]) assert.equal((await ask(a.socket, EVENTS.FRIEND_REPLY, payload)).ok, false);
  for (const payload of [{ id: '../x' }, { id: { a: 1 } }, null]) assert.equal((await ask(a.socket, EVENTS.FRIEND_REMOVE, payload)).ok, false);
});

test('báo trạng thái online/offline; đổi đảo không bị báo offline; bạn ở đảo khác vẫn thấy tên đảo', async () => {
  const a = await join('Vân', 7);
  const b = await join('Khoa', 8);
  assert.equal((await befriend(a, b)).ok, true);
  a.events.length = 0;
  b.socket.disconnect();
  const off = await waitFor(() => a.events.find((e) => e.event === EVENTS.FRIEND_STATUS && e.friend?.id === b.id && e.friend.online === false), 2000);
  assert.ok(off, 'phải báo bạn đã offline');
  assert.equal((await ask(a.socket, EVENTS.FRIEND_LIST)).friends[0].online, false);

  a.events.length = 0;
  const back = await join('Khoa', 8);
  const on = await waitFor(() => a.events.find((e) => e.event === EVENTS.FRIEND_STATUS && e.friend?.online === true));
  assert.ok(on);
  assert.equal(on.friend.room.id, back.res.room.id);

  // Đổi đảo bằng cách vào lại: không có tin offline xen giữa
  a.events.length = 0;
  await ask(back.socket, EVENTS.JOIN, { nickname: 'Khoa', token: secret(8), roomId: back.res.room.id });
  await sleep(400);
  assert.equal(a.events.filter((e) => e.event === EVENTS.FRIEND_STATUS && e.friend?.online === false).length, 0);
});

test('đến đảo của bạn: vào được qua roomId và danh sách cho biết đảo nào', async () => {
  // Lấp đầy đảo 1 để người sau bị xếp sang đảo khác
  const host = await join('ChủĐảo', 9);
  const roomId = host.res.room.id;
  const guest = await join('KháchĐảo', 10, roomId);
  assert.equal(guest.res.room.id, roomId);
  assert.equal((await befriend(host, guest)).ok, true);
  const jump = await ask(guest.socket, EVENTS.JOIN, { nickname: 'KháchĐảo', token: secret(10), roomId });
  assert.equal(jump.ok, true);
  assert.equal(jump.room.id, roomId);
  const list = (await ask(host.socket, EVENTS.FRIEND_LIST)).friends;
  assert.equal(list[0].room.id, roomId);
});

test('xóa bạn xóa cả hai phía, kể cả khi người kia đang offline, và có thể kết bạn lại', async () => {
  const a = await join('Cúc', 11);
  const b = await join('Đạt', 12);
  assert.equal((await befriend(a, b)).ok, true);
  b.socket.disconnect();
  await sleep(300);
  assert.equal((await ask(a.socket, EVENTS.FRIEND_REMOVE, { id: b.id })).ok, true);
  assert.equal(a.me().profile.friends.length, 0);
  assert.equal(server.store.profileById(b.id).friends.length, 0);
  const again = await join('Đạt', 12);
  assert.equal((await ask(again.socket, EVENTS.FRIEND_LIST)).friends.length, 0);
  assert.equal((await befriend(a, again)).ok, true);
});

test('giới hạn số bạn và tốc độ gửi lời mời', async () => {
  const a = await join('ĐôngBạn', 13);
  a.me().profile.friends = Array.from({ length: FRIENDS.max }, (_, i) => ({ id: (i + 1).toString(16).padStart(16, 'e'), name: 'x' }));
  const b = await join('Thêm', 14);
  const full = await ask(a.socket, EVENTS.FRIEND_ASK, { to: b.socket.id });
  assert.equal(full.ok, false);
  assert.match(full.error, /đầy/);

  const spam = await join('Spam', 15);
  const targets = [];
  for (let i = 0; i < 6; i += 1) targets.push(await join(`Mục${i}`, 20 + i));
  const results = [];
  for (const t of targets) results.push(await ask(spam.socket, EVENTS.FRIEND_ASK, { to: t.socket.id }));
  assert.ok(results.some((r) => r.ok === false && /nhiều|Chậm/.test(r.error)));
});
