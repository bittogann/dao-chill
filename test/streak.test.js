import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { io as connect } from 'socket.io-client';
import { createGameServer } from '../server.js';
import { restoreProfile, publicIdOf } from '../server/ProgressStore.js';
import { EVENTS } from '../shared/config.js';
import { createProfile } from '../shared/economy.js';
import { claimDaily, CYCLE, dailyStatus, dayOf, REWARDS, STREAK } from '../shared/streak.js';

const DAY = 86_400_000;
// 12:00 giờ Việt Nam của một ngày cố định
const noon = (n) => (20_000 + n) * DAY - STREAK.tzOffsetMin * 60_000 + 12 * 3_600_000;

test('ngày đổi vào nửa đêm giờ Việt Nam', () => {
  const midnight = (20_000 + 1) * DAY - STREAK.tzOffsetMin * 60_000;
  assert.equal(dayOf(midnight - 1), 20_000);
  assert.equal(dayOf(midnight), 20_001);
});

test('nhận lần đầu, mỗi ngày chỉ một lần', () => {
  const p = createProfile('a');
  const coins = p.coins;
  const status = dailyStatus(p, noon(0));
  assert.equal(status.claimable, true);
  assert.equal(status.cycleDay, 1);
  const r = claimDaily(p, noon(0));
  assert.ok(r.ok);
  assert.equal(p.coins, coins + REWARDS[0].coins);
  assert.equal(p.streak.count, 1);
  const again = claimDaily(p, noon(0) + 3_600_000);
  assert.equal(again.ok, false);
  assert.equal(p.coins, coins + REWARDS[0].coins, 'nhận lần hai không được cộng');
  assert.equal(dailyStatus(p, noon(0)).claimable, false);
});

test('liên tiếp 7 ngày nhận đủ thưởng rồi lặp lại từ ô 1', () => {
  const p = createProfile('a');
  for (let i = 0; i < CYCLE; i += 1) {
    const r = claimDaily(p, noon(i));
    assert.ok(r.ok);
    assert.equal(r.cycleDay, i + 1);
  }
  assert.equal(p.bag.pearl, 1, 'ngày 7 có ngọc trai');
  assert.equal(p.bag.coconut, 2);
  assert.equal(p.bag.starfish, 1);
  const eighth = claimDaily(p, noon(CYCLE));
  assert.equal(eighth.cycleDay, 1);
  assert.equal(eighth.count, CYCLE + 1);
});

test('bỏ lỡ một ngày vẫn giữ chuỗi, bỏ lỡ hai ngày thì về ngày 1', () => {
  const p = createProfile('a');
  claimDaily(p, noon(0));
  claimDaily(p, noon(1));
  const skipOne = dailyStatus(p, noon(3));
  assert.equal(skipOne.broken, false);
  assert.equal(skipOne.cycleDay, 3);
  const skipTwo = dailyStatus(p, noon(4));
  assert.equal(skipTwo.broken, true);
  assert.equal(skipTwo.cycleDay, 1);
  const r = claimDaily(p, noon(4));
  assert.equal(r.count, 1);
});

test('đồng hồ lùi lại không cho nhận thêm hay tăng chuỗi', () => {
  const p = createProfile('a');
  claimDaily(p, noon(5));
  const back = dailyStatus(p, noon(4));
  assert.equal(back.cycleDay, 1);
  assert.equal(back.broken, true);
});

test('hồ sơ hỏng không làm hỏng chuỗi', () => {
  for (const bad of [null, 'x', { day: -1, count: 5 }, { day: 1.5, count: 2 }, { day: 5, count: 'a' }, { day: 20_000, count: 1e12 }]) {
    const p = restoreProfile({ id: 'a', streak: bad });
    assert.ok(Number.isSafeInteger(p.streak.day) && Number.isSafeInteger(p.streak.count));
    assert.ok(p.streak.count <= STREAK.maxCount);
  }
  assert.deepEqual(restoreProfile({ id: 'a', streak: { day: 20_001, count: 3 } }).streak, { day: 20_001, count: 3 });
});

// ---------- Qua mạng ----------
let server;
let url;
let now = noon(0);
const clients = [];
before(async () => {
  server = createGameServer({ rng: () => 0.5, clock: () => now });
  await new Promise((resolve) => server.httpServer.listen(0, resolve));
  url = `http://127.0.0.1:${server.httpServer.address().port}`;
});
after(async () => { clients.forEach((c) => c.disconnect()); await server.close(); });
const ask = (socket, event, data = {}) => socket.timeout(2000).emitWithAck(event, data);
async function join(token) {
  const socket = connect(url, { transports: ['websocket'], forceNew: true });
  clients.push(socket);
  const res = await ask(socket, EVENTS.JOIN, { nickname: 'An', token });
  return { socket, res };
}

test('JOIN báo có quà, nhận qua mạng, nhận lại bị từ chối, ngày mới nhận tiếp', async () => {
  const token = 'd'.padStart(32, '0');
  const a = await join(token);
  assert.equal(a.res.daily.claimable, true);
  const coins = a.res.profile.coins;
  const got = await ask(a.socket, EVENTS.DAILY_CLAIM);
  assert.ok(got.ok);
  assert.equal(got.profile.coins, coins + REWARDS[0].coins);
  assert.equal(got.daily.claimable, false);
  const again = await ask(a.socket, EVENTS.DAILY_CLAIM);
  assert.equal(again.ok, false);
  assert.equal(again.profile.coins, coins + REWARDS[0].coins);
  // Vào lại cùng ngày: không còn quà
  a.socket.disconnect();
  const b = await join(token);
  assert.equal(b.res.daily.claimable, false);
  assert.equal(b.res.daily.count, 1);
  // Sang ngày hôm sau
  now = noon(1);
  const info = await ask(b.socket, EVENTS.DAILY_INFO);
  assert.equal(info.daily.claimable, true);
  assert.equal(info.daily.cycleDay, 2);
  const second = await ask(b.socket, EVENTS.DAILY_CLAIM);
  assert.equal(second.profile.coins, coins + REWARDS[0].coins + REWARDS[1].coins);
  assert.equal(server.store.profileById(publicIdOf(token)).streak.count, 2);
});

test('chưa vào đảo thì không nhận được', async () => {
  const socket = connect(url, { transports: ['websocket'], forceNew: true });
  clients.push(socket);
  const r = await ask(socket, EVENTS.DAILY_CLAIM);
  assert.equal(r.ok, false);
});
