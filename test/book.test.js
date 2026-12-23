import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { io as connect } from 'socket.io-client';
import { createGameServer } from '../server.js';
import { publicIdOf, restoreProfile } from '../server/ProgressStore.js';
import { BUGS } from '../shared/bugs.js';
import { BOOK, BOOK_ALL, bookProgress, claimBook, cleanBook, COLLECTIBLES, discover } from '../shared/collection.js';
import { EVENTS } from '../shared/config.js';
import { buyWear, grantWear, owns } from '../shared/cosmetics.js';
import { createBugs, catchBug } from '../shared/bugs.js';
import { createProfile, emptyGarden, harvest, plant } from '../shared/economy.js';
import { finishCook, startCook, timeline } from '../shared/cooking.js';

const fillPage = (profile, page) => BOOK[page].ids.forEach((id) => discover(profile, id));

test('ghi nhận lần đầu từng nguồn: côn trùng, món ăn, nấm', () => {
  const p = createProfile('a');
  const bugs = createBugs(() => 0);
  const first = catchBug(bugs, p, 0, { now: 1, rng: () => 0 });
  assert.equal(first.isNew, true);
  assert.match(first.message, /Loài mới/);
  bugs[0].readyAt = 0;
  bugs[0].type = first.item;
  const again = catchBug(bugs, p, 0, { now: 2, rng: () => 0 });
  assert.equal(again.isNew, false);
  assert.doesNotMatch(again.message, /Loài mới/);
  assert.equal(p.dex[first.item], 2);

  p.bag = { clam: 2, coconut: 1 };
  startCook(p, 'soup');
  const t = timeline('soup');
  const dish = finishCook(p, 'soup', t.ready + 500);
  assert.equal(dish.isNew, true);
  assert.ok(p.dex.soup);

  const garden = emptyGarden();
  plant(garden, p, 'An', 0, 'straw', 0);
  const h = harvest(garden, p, 0, 100_000, () => 0.9);
  assert.match(h.message, /Loài mới/);
  assert.ok(p.dex.straw);
});

test('thất bại không ghi vào sổ', () => {
  const p = createProfile('a');
  const bugs = createBugs(() => 0);
  const r = catchBug(bugs, p, 0, { now: 1, calm: false });
  assert.equal(r.ok, false);
  assert.deepEqual(p.dex, {});
});

test('tiến độ, nhận thưởng từng trang một lần và nhận trọn sổ', () => {
  const p = createProfile('a');
  const coins = p.coins;
  assert.equal(claimBook(p, 'bug', grantWear).ok, false, 'chưa đủ');
  fillPage(p, 'bug');
  const progress = bookProgress(p);
  assert.equal(progress.pages.find((x) => x.id === 'bug').complete, true);
  assert.ok(claimBook(p, 'bug', grantWear).ok);
  assert.equal(p.coins, coins + BOOK.bug.reward.coins);
  assert.equal(claimBook(p, 'bug', grantWear).ok, false, 'không nhận hai lần');
  assert.equal(p.coins, coins + BOOK.bug.reward.coins);
  assert.equal(claimBook(p, 'all', grantWear).ok, false, 'chưa nhận đủ bốn trang');
  for (const page of ['fish', 'dish', 'mushroom']) { fillPage(p, page); assert.ok(claimBook(p, page, grantWear).ok); }
  assert.equal(owns(p, 'acc', 'wings'), false);
  const all = claimBook(p, 'all', grantWear);
  assert.ok(all.ok);
  assert.equal(owns(p, 'acc', 'wings'), true);
  assert.equal(p.coins, coins + Object.values(BOOK).reduce((s, b) => s + b.reward.coins, 0) + BOOK_ALL.coins);
  assert.equal(claimBook(p, 'all', grantWear).ok, false);
  assert.equal(claimBook(p, '__proto__', grantWear).ok, false);
  assert.equal(claimBook(p, 5, grantWear).ok, false);
});

test('Cánh thiên thần không mua được bằng vỏ sò', () => {
  const p = createProfile('a');
  p.coins = 100_000;
  const r = buyWear(p, 'acc', 'wings');
  assert.equal(r.ok, false);
  assert.equal(p.coins, 100_000);
  assert.equal(owns(p, 'acc', 'wings'), false);
});

test('chiếc ủng cũ không tính vào trang cá; dữ liệu lưu được dọn sạch', () => {
  assert.equal(BOOK.fish.ids.includes('boot'), false);
  const p = restoreProfile({ id: 'a', dex: { ladybug: 3, soup: 1, straw: 2, anchovy: 4, hack: 9, __proto__: 5 }, book: ['bug', 'bug', 'xyz', 'all', 7] });
  assert.deepEqual(Object.keys(p.dex).sort(), ['anchovy', 'ladybug', 'soup', 'straw']);
  assert.deepEqual(p.book, ['bug', 'all']);
  assert.deepEqual(cleanBook(null), []);
  assert.ok(Object.keys(BUGS).every((id) => id in COLLECTIBLES));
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
const ask = (socket, event, data = {}) => socket.timeout(2000).emitWithAck(event, data);

test('nhận thưởng qua mạng: kiểm tra trên server, trang phục thật sự được cấp', async () => {
  const token = 'b'.padStart(32, '0');
  const socket = connect(url, { transports: ['websocket'], forceNew: true });
  clients.push(socket);
  const joined = await ask(socket, EVENTS.JOIN, { nickname: 'An', token });
  assert.ok(joined.ok);
  assert.deepEqual(joined.profile.book, []);
  const early = await ask(socket, EVENTS.BOOK_CLAIM, { page: 'fish' });
  assert.equal(early.ok, false);
  const profile = server.store.profileById(publicIdOf(token));
  for (const page of Object.keys(BOOK)) fillPage(profile, page);
  const coins = profile.coins;
  for (const page of Object.keys(BOOK)) assert.ok((await ask(socket, EVENTS.BOOK_CLAIM, { page })).ok);
  const all = await ask(socket, EVENTS.BOOK_CLAIM, { page: 'all' });
  assert.ok(all.ok);
  assert.ok(all.profile.owned.includes('acc:wings'));
  assert.equal(all.profile.coins, coins + Object.values(BOOK).reduce((s, b) => s + b.reward.coins, 0) + BOOK_ALL.coins);
  const mine = await ask(socket, EVENTS.WARDROBE_ACT, { action: 'equip', slot: 'acc', id: 'wings' });
  assert.ok(mine.ok);
  assert.equal(mine.appearance.acc, 'wings');
  const junk = await ask(socket, EVENTS.BOOK_CLAIM, { page: { $ne: 1 } });
  assert.equal(junk.ok, false);
});
