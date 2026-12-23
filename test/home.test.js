import assert from 'node:assert/strict';
import { after, afterEach, before, test } from 'node:test';
import { io as connect } from 'socket.io-client';
import { createGameServer } from '../server.js';
import { publicIdOf, restoreProfile } from '../server/ProgressStore.js';
import { EVENTS } from '../shared/config.js';
import { createProfile } from '../shared/economy.js';
import {
  buyFurniture, cleanHome, FURNITURE, HOME, homeRoomId, KEEP_OUT, nearestFurniture, ownerOfHomeRoom, pickupFurniture, placeFurniture, usable,
} from '../shared/home.js';

const SPOT = { x: -18, z: -12 }; // Chỗ thoáng, ngoài mọi vùng cấm

test('luật mua, đặt, cất', () => {
  const p = createProfile('a');
  p.coins = 1000;
  assert.equal(buyFurniture(p, 'nope').ok, false);
  assert.ok(buyFurniture(p, 'bench').ok);
  assert.equal(p.coins, 1000 - FURNITURE.bench.price);
  assert.equal(placeFurniture(p, 'table', SPOT.x, SPOT.z, 0).ok, false, 'chưa có trong kho');
  assert.ok(placeFurniture(p, 'bench', SPOT.x, SPOT.z, 1.5).ok);
  assert.equal(p.home.stock.bench, undefined);
  assert.equal(p.home.items.length, 1);
  buyFurniture(p, 'bench');
  assert.equal(placeFurniture(p, 'bench', SPOT.x + 0.5, SPOT.z, 0).ok, false, 'vướng nhau');
  assert.ok(placeFurniture(p, 'bench', SPOT.x + 3, SPOT.z, 0).ok);
  assert.equal(nearestFurniture(p.home.items, SPOT.x + 0.2, SPOT.z), 0);
  assert.equal(nearestFurniture(p.home.items, 0, 0), -1);
  assert.ok(pickupFurniture(p, 0).ok);
  assert.equal(p.home.stock.bench, 1);
  assert.equal(pickupFurniture(p, 5).ok, false);
});

test('không đặt được vào lối đi, chỗ chơi, ngoài mép đảo; thảm đặt chồng được', () => {
  for (const [x, z] of KEEP_OUT) assert.equal(usable(x, z), false);
  assert.equal(usable(0, 11), false, 'chỗ cập bến');
  assert.equal(usable(40, 0), false, 'ngoài đảo');
  assert.equal(usable(NaN, 0), false);
  assert.equal(usable(SPOT.x, SPOT.z), true);
  const p = createProfile('a');
  p.coins = 5000;
  for (const id of ['rug', 'table', 'rug']) buyFurniture(p, id);
  assert.ok(placeFurniture(p, 'rug', SPOT.x, SPOT.z, 0).ok);
  assert.ok(placeFurniture(p, 'table', SPOT.x, SPOT.z, 0).ok, 'bàn đặt lên thảm');
  assert.ok(placeFurniture(p, 'rug', SPOT.x, SPOT.z, 0).ok, 'thảm chồng thảm');
});

test('giới hạn kho và số đồ trên đảo; tiền không đủ thì không mua', () => {
  const p = createProfile('a');
  assert.equal(buyFurniture(p, 'fountain').ok, false);
  p.coins = 1e6;
  for (let i = 0; i < HOME.maxStock; i += 1) assert.ok(buyFurniture(p, 'flowerpot').ok);
  assert.equal(buyFurniture(p, 'flowerpot').ok, false);
  let placed = 0;
  for (let i = 0; placed < HOME.maxItems + 5 && i < 400; i += 1) {
    const angle = i * 0.7;
    const r = 8 + (i % 7) * 2.4;
    if (placeFurniture(p, 'flowerpot', Math.cos(angle) * r, Math.sin(angle) * r, 0).ok) placed += 1;
  }
  assert.equal(p.home.items.length, HOME.maxItems);
});

test('dữ liệu nhà lưu hỏng được dọn sạch', () => {
  const home = cleanHome({
    stock: { bench: 3, hack: 5, table: -1, rug: 1.5, palm: 1e9 },
    items: [{ id: 'bench', x: SPOT.x, z: SPOT.z, ry: 1 }, { id: 'nope', x: 1, z: 1 }, { id: 'bench', x: 0, z: 0 }, { id: 'bench', x: 'a', z: 1 }, null, 7],
    access: 'public',
  });
  assert.deepEqual(home.stock, { bench: 3, palm: HOME.maxStock });
  assert.equal(home.items.length, 1);
  assert.equal(home.access, 'friends');
  assert.deepEqual(restoreProfile({ id: 'a', home: 'xyz' }).home, { stock: {}, items: [], access: 'friends' });
  assert.equal(ownerOfHomeRoom(homeRoomId('0123456789abcdef')), '0123456789abcdef');
  assert.equal(ownerOfHomeRoom('home-xyz'), null);
  assert.equal(ownerOfHomeRoom('island-1'), null);
});

// ---------- Qua mạng ----------
let server;
let url;
const clients = [];
before(async () => {
  server = createGameServer({ rng: () => 0.5 });
  await new Promise((resolve) => server.httpServer.listen(0, resolve));
  url = `http://127.0.0.1:${server.httpServer.address().port}`;
});
after(async () => { clients.forEach((c) => c.disconnect()); await server.close(); });
afterEach(async () => { clients.splice(0).forEach((c) => c.disconnect()); await new Promise((r) => setTimeout(r, 60)); });

const ask = (socket, event, data = {}) => socket.timeout(2000).emitWithAck(event, data);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const secret = (n) => `e${String(n).padStart(31, '0')}`;
async function join(name, n, roomId) {
  const socket = connect(url, { transports: ['websocket'], forceNew: true });
  clients.push(socket);
  const events = [];
  for (const e of [EVENTS.HOME_STATE, EVENTS.HOME_KICK]) socket.on(e, (m) => events.push({ e, ...m }));
  const res = await ask(socket, EVENTS.JOIN, { nickname: name, token: secret(n), roomId });
  return { socket, res, events, id: publicIdOf(secret(n)), me: () => server.manager.getRoomOf(socket.id)?.players.get(socket.id) };
}
const waitFor = async (fn, ms = 1500) => { const end = Date.now() + ms; while (Date.now() < end) { const v = fn(); if (v) return v; await sleep(20); } return null; };
const befriend = (a, b) => {
  const pa = server.store.profileById(a.id);
  const pb = server.store.profileById(b.id);
  pa.friends.push({ id: b.id, name: 'B' });
  pb.friends.push({ id: a.id, name: 'A' });
};
const standAt = (p, x, z, ry = 0) => Object.assign(p.me(), { x, z, ry });

test('chủ nhà mua đồ, vào nhà, đặt, cất; tiền và kho đúng', async () => {
  const a = await join('An', 1);
  const profile = server.store.profileById(a.id);
  profile.coins = 500;
  const bought = await ask(a.socket, EVENTS.HOME_ACT, { action: 'buy', id: 'bench' });
  assert.ok(bought.ok);
  assert.equal(bought.profile.coins, 500 - FURNITURE.bench.price);
  assert.equal(bought.profile.home.stock.bench, 1);
  const outside = await ask(a.socket, EVENTS.HOME_ACT, { action: 'place', id: 'bench' });
  assert.equal(outside.ok, false, 'ngoài đảo công cộng không đặt được');

  const home = await join('An', 1, homeRoomId(a.id));
  assert.ok(home.res.ok);
  assert.equal(home.res.room.id, homeRoomId(a.id));
  assert.match(home.res.room.name, /^Nhà của An/);
  assert.equal(home.res.world.home.ownerId, a.id);
  assert.deepEqual(home.res.world.home.items, []);

  standAt(home, SPOT.x, SPOT.z, 0);
  const placed = await ask(home.socket, EVENTS.HOME_ACT, { action: 'place', id: 'bench' });
  assert.ok(placed.ok, placed.error);
  const state = await waitFor(() => home.events.find((e) => e.e === EVENTS.HOME_STATE));
  assert.equal(state.items.length, 1);
  assert.equal(state.items[0].id, 'bench');
  assert.ok(Math.abs(state.items[0].z - (SPOT.z + HOME.placeAhead)) < 0.02, 'đặt ngay trước mặt');

  const far = await ask(home.socket, EVENTS.HOME_ACT, { action: 'pickup', index: 0 });
  assert.equal(far.ok, true, 'đứng gần món đồ nên cất được');
  assert.equal(far.profile.home.stock.bench, 1);
  const bad = await ask(home.socket, EVENTS.HOME_ACT, { action: 'pickup', index: 9 });
  assert.equal(bad.ok, false);
  const junk = await ask(home.socket, EVENTS.HOME_ACT, { action: { $ne: 1 }, id: [] });
  assert.equal(junk.ok, false);
});

test('đồ đã đặt được lưu và hiện lại khi chủ vào nhà lần sau', async () => {
  const a = await join('An', 2);
  server.store.profileById(a.id).coins = 1000;
  await ask(a.socket, EVENTS.HOME_ACT, { action: 'buy', id: 'lantern' });
  const home = await join('An', 2, homeRoomId(a.id));
  standAt(home, SPOT.x, SPOT.z, Math.PI / 2);
  assert.ok((await ask(home.socket, EVENTS.HOME_ACT, { action: 'place', id: 'lantern' })).ok);
  home.socket.disconnect();
  await sleep(100);
  assert.equal(server.manager.rooms.has(homeRoomId(a.id)), false, 'nhà trống thì giải phóng');
  const again = await join('An', 2, homeRoomId(a.id));
  assert.equal(again.res.world.home.items.length, 1);
  assert.equal(again.res.world.home.items[0].id, 'lantern');
});

test('bạn bè vào thăm được; người lạ, người bị chặn, cửa khóa thì không; bị từ chối vẫn ở chỗ cũ', async () => {
  const owner = await join('Chủ', 3);
  const friend = await join('Bạn', 4);
  const stranger = await join('Lạ', 5);
  befriend(owner, friend);
  const home = await join('Chủ', 3, homeRoomId(owner.id));
  assert.ok(home.res.ok);

  const strangerTry = await ask(stranger.socket, EVENTS.JOIN, { nickname: 'Lạ', token: secret(5), roomId: homeRoomId(owner.id) });
  assert.equal(strangerTry.ok, false);
  assert.equal(strangerTry.stay, true);
  assert.equal(server.manager.getRoomOf(stranger.socket.id).kind, 'island', 'người lạ vẫn ở đảo công cộng');

  const visit = await join('Bạn', 4, homeRoomId(owner.id));
  assert.ok(visit.res.ok);
  assert.equal(visit.res.room.id, homeRoomId(owner.id));
  assert.equal(visit.res.players.length, 2);

  // Khách không được trang trí
  const cheat = await ask(visit.socket, EVENTS.HOME_ACT, { action: 'place', id: 'bench' });
  assert.equal(cheat.ok, false);
  const lock = await ask(visit.socket, EVENTS.HOME_ACT, { action: 'access', access: 'closed' });
  assert.equal(lock.ok, false);
  assert.equal(server.store.profileById(owner.id).home.access, 'friends');

  // Chủ khóa cửa: khách bị mời ra, người khác không vào thêm được
  const locked = await ask(home.socket, EVENTS.HOME_ACT, { action: 'access', access: 'closed' });
  assert.ok(locked.ok);
  assert.ok(await waitFor(() => visit.events.find((e) => e.e === EVENTS.HOME_KICK)), 'khách nhận lệnh ra ngoài');
  const retry = await join('Bạn', 4, homeRoomId(owner.id));
  assert.equal(retry.res.ok, false);
  assert.match(retry.res.error, /khóa cửa/);
  await ask(home.socket, EVENTS.HOME_ACT, { action: 'access', access: 'friends' });
  assert.ok((await join('Bạn', 4, homeRoomId(owner.id))).res.ok);

  // Bị chặn thì không vào
  server.store.profileById(owner.id).blocked.push(friend.id);
  assert.equal((await join('Bạn', 4, homeRoomId(owner.id))).res.ok, false);
  assert.ok(stranger.res.ok);
});

test('chủ nhà rời đi thì khách bị mời ra; không vào được nhà khi chủ không có mặt', async () => {
  const owner = await join('Chủ', 6);
  const friend = await join('Bạn', 7);
  befriend(owner, friend);
  const home = await join('Chủ', 6, homeRoomId(owner.id));
  const visit = await join('Bạn', 7, homeRoomId(owner.id));
  assert.ok(visit.res.ok);
  home.socket.disconnect();
  assert.ok(await waitFor(() => visit.events.find((e) => e.e === EVENTS.HOME_KICK)));
  const late = await join('Bạn', 7, homeRoomId(owner.id));
  assert.equal(late.res.ok, false);
  assert.match(late.res.error, /không ở nhà/);
});

test('không mở nhà của người khác, không dùng id giả', async () => {
  const a = await join('An', 8);
  const b = await join('Bình', 9);
  const own = await join('Bình', 9, homeRoomId(a.id));
  assert.equal(own.res.ok, false, 'không tự mở nhà người khác dù biết id');
  const ghost = await join('Bình', 9, `home-${'f'.repeat(16)}`);
  assert.equal(ghost.res.ok, false, 'nhà của người không có mặt');
  for (const roomId of ['home-xyz', 'home-']) {
    const r = await join('Bình', 9, roomId); // id sai kiểu: coi như không chọn đảo, rơi về đảo công cộng
    assert.ok(r.res.ok);
    assert.match(r.res.room.id, /^island-/);
  }
  assert.ok(b.res.ok);
});

test('nhà không chiếm chỗ của các đảo công cộng và không hiện trên danh sách đảo', async () => {
  const a = await join('An', 10);
  const home = await join('An', 10, homeRoomId(a.id));
  assert.ok(home.res.ok);
  const stats = server.manager.stats();
  assert.ok(stats.rooms.every((r) => r.id.startsWith('island-')));
  assert.ok(stats.online >= 1);
});
