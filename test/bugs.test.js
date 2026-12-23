import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { io as connect } from 'socket.io-client';
import { createGameServer } from '../server.js';
import { ITEMS } from '../shared/activities.js';
import {
  BUG, BUG_SPOTS, BUG_TABLE, BUGS, catchBug, createBugs, rollBug, serializeBugs,
} from '../shared/bugs.js';
import { EVENTS } from '../shared/config.js';
import { bagValue, createProfile } from '../shared/economy.js';
import { groundHeight, WORLD } from '../shared/world.js';

let server;
let url;
const clients = [];

before(async () => {
  server = createGameServer({ rng: () => 0.5 });
  await new Promise((resolve) => server.httpServer.listen(0, resolve));
  url = `http://127.0.0.1:${server.httpServer.address().port}`;
});
after(async () => {
  clients.forEach((c) => c.disconnect());
  await server.close();
});

const ask = (socket, event, data = {}) => socket.timeout(2000).emitWithAck(event, data);
const next = (socket, event) => new Promise((resolve) => socket.once(event, resolve));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let n = 0;
async function join(nickname) {
  const socket = connect(url, { transports: ['websocket'], forceNew: true });
  clients.push(socket);
  n += 1;
  const res = await ask(socket, EVENTS.JOIN, { nickname, token: `b${String(n).padStart(31, '0')}` });
  const state = () => server.manager.getRoomOf(socket.id).players.get(socket.id);
  return { socket, res, state };
}
const teleport = (p, spot) => Object.assign(p.state(), { x: spot.x, z: spot.z, y: groundHeight(spot.x, spot.z), lastRunAt: 0 });

test('dữ liệu: mọi loại có trong ITEMS và bán được; chỗ đậu nằm trong đảo; bảng xác suất đúng loại', () => {
  for (const [id, bug] of Object.entries(BUGS)) {
    assert.equal(ITEMS[id], bug);
    assert.ok(bug.name && bug.icon && bug.price > 0);
  }
  assert.equal(bagValue({ butterfly: 2, ladybug: 1 }), 2 * BUGS.butterfly.price + BUGS.ladybug.price);
  assert.ok(BUG_SPOTS.length >= 12);
  for (const spot of BUG_SPOTS) {
    assert.ok(Math.hypot(spot.x, spot.z) < WORLD.walkRadius - 2, `${spot.x},${spot.z} phải trên đất liền`);
    assert.ok(Object.hasOwn(BUG_TABLE, spot.kind));
  }
  for (const table of Object.values(BUG_TABLE)) for (const id of Object.keys(table)) assert.ok(Object.hasOwn(BUGS, id));
  assert.equal(rollBug('flower', () => 0), 'butterfly');
  assert.equal(rollBug('flower', () => 0.9999), 'ladybug');
  assert.ok(Object.hasOwn(BUGS, rollBug('không-có', () => 0.3)));
});

test('bắt được vào balo, rồi vắng một lúc và xuất hiện lại con khác', () => {
  const bugs = createBugs(() => 0);
  const profile = createProfile('x');
  const type = bugs[0].type;
  const r = catchBug(bugs, profile, 0, { now: 1000, rng: () => 0 });
  assert.equal(r.ok, true);
  assert.equal(r.item, type);
  assert.equal(profile.bag[type], 1);
  assert.equal(catchBug(bugs, profile, 0, { now: 1001 }).ok, false);
  assert.equal(serializeBugs(bugs, 1000)[0].ms, BUG.respawn);
  assert.equal(catchBug(bugs, profile, 0, { now: 1000 + BUG.respawn }).ok, true);
  assert.equal(profile.bag[type], 2);
});

test('chạy ồn ào: côn trùng bay mất, không được gì, chỗ đó vắng ngắn hơn', () => {
  const bugs = createBugs(() => 0);
  const profile = createProfile('x');
  const r = catchBug(bugs, profile, 1, { now: 5000, calm: false, rng: () => 0.5 });
  assert.equal(r.ok, false);
  assert.equal(r.spooked, true);
  assert.deepEqual(profile.bag, {});
  assert.equal(serializeBugs(bugs, 5000)[1].ms, BUG.spookRespawn);
});

test('chỉ số lạ không làm hỏng gì', () => {
  const bugs = createBugs();
  const profile = createProfile('x');
  for (const index of [-1, 999, 1.5, '0', null, undefined, NaN, {}, [0]]) assert.equal(catchBug(bugs, profile, index).ok, false, String(index));
  assert.deepEqual(profile.bag, {});
});

test('qua mạng: vào đảo nhận trạng thái côn trùng; bắt phải đứng gần; kết quả cả đảo thấy', async () => {
  const a = await join('Thợ Bắt');
  const watcher = await join('Người Xem');
  assert.equal(a.res.world.bugs.length, BUG_SPOTS.length);
  assert.ok(a.res.world.bugs.every((b) => Object.hasOwn(BUGS, b.type) && b.ms === 0));

  teleport(a, { x: 0, z: -2 });
  assert.equal((await ask(a.socket, EVENTS.BUG_ACT, { spot: 0 })).ok, false); // Ở xa

  teleport(a, BUG_SPOTS[0]);
  const seen = next(watcher.socket, EVENTS.BUGS_STATE);
  const r = await ask(a.socket, EVENTS.BUG_ACT, { spot: 0 });
  assert.equal(r.ok, true, r.error);
  assert.ok(r.profile.bag[r.item] >= 1);
  const state = await seen;
  assert.ok(state.bugs[0].ms > 0);
  assert.equal((await ask(a.socket, EVENTS.BUG_ACT, { spot: 0 })).ok, false); // Đã bắt rồi
  for (const spot of ['0', -1, 99, null, { a: 1 }, 2.5]) assert.equal((await ask(a.socket, EVENTS.BUG_ACT, { spot })).ok, false);
});

test('chạy lại gần thì bị hoảng; server tự đo tốc độ chứ không tin nhãn "đi bộ" của client', async () => {
  const a = await join('Người Chạy');
  const spot = BUG_SPOTS[3];
  // Chạy thật (nhãn run) ngay trước khi bắt
  teleport(a, spot);
  a.socket.emit(EVENTS.MOVE, { x: spot.x, y: a.state().y, z: spot.z, ry: 0, anim: 'run' });
  await sleep(80);
  const scared = await ask(a.socket, EVENTS.BUG_ACT, { spot: 3 });
  assert.equal(scared.ok, false);
  assert.equal(scared.spooked, true);
  assert.deepEqual(a.state().profile.bag, {});

  // Đợi hết thời gian sợ, ở chỗ khác bắt bình thường
  const calm = await join('Người Nhẹ');
  teleport(calm, BUG_SPOTS[4]);
  await sleep(50);
  assert.equal((await ask(calm.socket, EVENTS.BUG_ACT, { spot: 4 })).ok, true);

  // Khai "walk" nhưng thực tế chạy nhanh: vẫn bị tính là chạy
  const cheat = await join('Gian Lận');
  const target = BUG_SPOTS[5];
  teleport(cheat, { x: target.x - 1.4, z: target.z });
  cheat.state().lastMoveAt = Date.now() - 100; // 0,1 giây trước
  cheat.socket.emit(EVENTS.MOVE, { x: target.x, y: groundHeight(target.x, target.z), z: target.z, ry: 0, anim: 'walk' }); // 14 m/s
  await sleep(80);
  const r = await ask(cheat.socket, EVENTS.BUG_ACT, { spot: 5 });
  assert.equal(r.ok, false);
});

test('đi bộ bình thường không bị coi là chạy', async () => {
  const a = await join('Đi Dạo');
  const target = BUG_SPOTS[6];
  teleport(a, { x: target.x - 0.35, z: target.z });
  a.state().lastMoveAt = Date.now() - 100;
  a.socket.emit(EVENTS.MOVE, { x: target.x, y: groundHeight(target.x, target.z), z: target.z, ry: 0, anim: 'walk' }); // 3,5 m/s
  await sleep(80);
  assert.equal((await ask(a.socket, EVENTS.BUG_ACT, { spot: 6 })).ok, true);
});
