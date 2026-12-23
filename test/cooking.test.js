import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { io as connect } from 'socket.io-client';
import { createGameServer } from '../server.js';
import { ITEMS } from '../shared/activities.js';
import {
  COOK, cookPhase, FIRE, finishCook, haveFor, isNearFire, planIngredients, RECIPES, refund, startCook, timeline,
} from '../shared/cooking.js';
import { EVENTS } from '../shared/config.js';
import { DISHES } from '../shared/dishes.js';
import { bagValue, createProfile } from '../shared/economy.js';
import { groundHeight } from '../shared/world.js';

const SCALE = 0.05; // Nấu nhanh gấp 20 lần để test không phải chờ
let server;
let url;
const clients = [];

before(async () => {
  server = createGameServer({ rng: () => 0.5, cookScale: SCALE });
  await new Promise((resolve) => server.httpServer.listen(0, resolve));
  url = `http://127.0.0.1:${server.httpServer.address().port}`;
});
after(async () => {
  clients.forEach((c) => c.disconnect());
  await server.close();
});

const ask = (socket, event, data = {}) => socket.timeout(2000).emitWithAck(event, data);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const next = (socket, event) => new Promise((resolve) => socket.once(event, resolve));
let n = 0;
async function join(nickname) {
  const socket = connect(url, { transports: ['websocket'], forceNew: true });
  clients.push(socket);
  n += 1;
  const res = await ask(socket, EVENTS.JOIN, { nickname, token: `c${String(n).padStart(31, '0')}` });
  const state = () => server.manager.getRoomOf(socket.id).players.get(socket.id);
  const p = { socket, res, state };
  p.toFire = (dist = 2) => Object.assign(state(), { x: FIRE.x + dist, z: FIRE.z, y: groundHeight(dist, 0) });
  return p;
}

test('dữ liệu: món ăn có trong ITEMS và bán được; công thức trỏ đúng món và nguyên liệu có thật', () => {
  for (const [id, dish] of Object.entries(DISHES)) { assert.equal(ITEMS[id], dish); assert.ok(dish.price > 0); }
  assert.equal(bagValue({ soup: 2 }), 2 * DISHES.soup.price);
  for (const recipe of Object.values(RECIPES)) {
    assert.ok(DISHES[recipe.dish]);
    assert.ok(recipe.cook > 0);
    for (const need of recipe.needs) assert.ok(need.group || ITEMS[need.item]);
  }
  assert.ok(isNearFire(1.8, 0) && !isNearFire(COOK.reach + 2, 0));
});

test('nguyên liệu: lấy loại rẻ nhất trước, cá ủng không dùng được, thiếu thì báo và không mất gì', () => {
  assert.deepEqual(planIngredients({ tuna: 1, anchovy: 1, scad: 2, boot: 9 }, 'grill').take, { anchovy: 1, scad: 1 });
  assert.equal(planIngredients({ boot: 5 }, 'grill').ok, false);
  assert.equal(planIngredients({ clam: 2 }, 'soup').ok, false);
  assert.deepEqual(planIngredients({ clam: 5, coconut: 2 }, 'soup').take, { clam: 2, coconut: 1 });
  for (const id of ['nope', null, undefined, '__proto__', 'constructor', 5]) assert.equal(planIngredients({}, id).ok, false);
  const profile = createProfile('x');
  profile.bag = { straw: 2, shiitake: 5 };
  assert.equal(startCook(profile, 'skewer').ok, true);
  assert.deepEqual(profile.bag, { shiitake: 4 });
  const bad = createProfile('y');
  bad.bag = { straw: 1 };
  assert.equal(startCook(bad, 'skewer').ok, false);
  assert.deepEqual(bad.bag, { straw: 1 });
  refund(profile, { straw: 2 });
  assert.equal(profile.bag.straw, 2);
  assert.deepEqual(haveFor({ clam: 1, coconut: 3 }, 'soup').map((h) => [h.have, h.need]), [[1, 2], [1, 1]]);
});

test('canh lửa: sống -> chín -> vàng ươm -> cháy, có bù độ trễ mạng', () => {
  const t = timeline('grill');
  assert.equal(cookPhase('grill', 0), 'raw');
  assert.equal(cookPhase('grill', t.ready - COOK.tolerance - 1), 'raw');
  assert.equal(cookPhase('grill', t.ready + 10), 'good');
  assert.equal(cookPhase('grill', t.perfect[0] + 50), 'perfect');
  assert.equal(cookPhase('grill', t.perfect[1] + COOK.tolerance - 1), 'perfect');
  assert.equal(cookPhase('grill', t.perfect[1] + COOK.tolerance + 50), 'good');
  assert.equal(cookPhase('grill', t.burn + COOK.tolerance + 1), 'burnt');
  const profile = createProfile('x');
  const early = finishCook(profile, 'grill', 100);
  assert.equal(early.ok, false);
  assert.deepEqual(profile.bag, {});
  const coins = profile.coins;
  const fine = finishCook(profile, 'grill', t.perfect[0] + 100);
  assert.equal(fine.ok, true);
  assert.equal(fine.perfect, true);
  assert.equal(fine.bonus, Math.round(DISHES.grilledFish.price * COOK.bonusRate));
  assert.equal(profile.coins, coins + fine.bonus);
  assert.equal(profile.bag.grilledFish, 1);
  const ok = finishCook(profile, 'grill', t.ready + 20);
  assert.equal(ok.perfect, false);
  assert.equal(ok.bonus, 0);
  assert.equal(finishCook(profile, 'grill', t.burn + 5000).burnt, true);
});

test('qua mạng: không nấu được khi ở xa bếp hoặc thiếu nguyên liệu; nấu xong có món và tiền thưởng', async () => {
  const a = await join('Đầu Bếp');
  a.toFire(9);
  a.state().profile.bag = { clam: 2, coconut: 1 };
  assert.equal((await ask(a.socket, EVENTS.COOK_ACT, { action: 'start', recipe: 'soup' })).ok, false); // Ở xa
  a.toFire(2);
  const missing = await ask(a.socket, EVENTS.COOK_ACT, { action: 'start', recipe: 'honey' });
  assert.equal(missing.ok, false);
  assert.deepEqual(a.state().profile.bag, { clam: 2, coconut: 1 });
  for (const recipe of ['nope', 7, null, '__proto__']) assert.equal((await ask(a.socket, EVENTS.COOK_ACT, { action: 'start', recipe })).ok, false);
  assert.equal((await ask(a.socket, EVENTS.COOK_ACT, { action: 'bay' })).ok, false);
  assert.equal((await ask(a.socket, EVENTS.COOK_ACT, { action: 'take' })).ok, false); // Chưa nấu gì

  await sleep(2000); // Chờ bộ đếm giới hạn tốc độ hồi lại sau chuỗi thử sai
  const watcher = await join('Người Xem');
  const seen = next(watcher.socket, EVENTS.COOK_STATE);
  const started = await ask(a.socket, EVENTS.COOK_ACT, { action: 'start', recipe: 'soup' });
  assert.equal(started.ok, true);
  assert.deepEqual(a.state().profile.bag, {}); // Nguyên liệu đã vào nồi
  assert.equal((await seen).recipe, 'soup');
  assert.equal((await ask(a.socket, EVENTS.COOK_ACT, { action: 'start', recipe: 'soup' })).ok, false); // Đang nấu rồi

  const early = await ask(a.socket, EVENTS.COOK_ACT, { action: 'take' });
  assert.equal(early.ok, false);
  assert.equal(early.raw, true);
  await sleep(started.marks.perfect[0] + 20);
  const done = await ask(a.socket, EVENTS.COOK_ACT, { action: 'take' });
  assert.equal(done.ok, true, done.error);
  assert.equal(done.dish, 'soup');
  assert.equal(done.profile.bag.soup, 1);
  assert.equal(a.state().profile.coins, 20 + done.bonus);
  assert.equal((await ask(a.socket, EVENTS.COOK_ACT, { action: 'take' })).ok, false); // Không lấy được hai lần
});

test('để quá lâu thì cháy và mất nguyên liệu; rời bếp khi chưa chín thì được trả lại', async () => {
  const a = await join('Quên Lửa');
  a.toFire(2);
  a.state().profile.bag = { straw: 3 };
  const burnt = next(a.socket, EVENTS.COOK_END);
  const started = await ask(a.socket, EVENTS.COOK_ACT, { action: 'start', recipe: 'skewer' });
  assert.equal(started.ok, true);
  const end = await burnt;
  assert.equal(end.result, 'burnt');
  assert.deepEqual(a.state().profile.bag, {});
  assert.deepEqual(a.state().profile.coins, 20);

  a.state().profile.bag = { straw: 3 };
  assert.equal((await ask(a.socket, EVENTS.COOK_ACT, { action: 'start', recipe: 'skewer' })).ok, true);
  const away = next(a.socket, EVENTS.COOK_END);
  a.socket.emit(EVENTS.MOVE, { x: 8, y: groundHeight(8, 0), z: 0, ry: 0, anim: 'walk' }); // Bước ra xa bếp
  Object.assign(a.state(), { x: 8, z: 0 });
  a.socket.emit(EVENTS.MOVE, { x: 8.1, y: groundHeight(8.1, 0), z: 0, ry: 0, anim: 'walk' });
  const result = await away;
  assert.equal(result.result, 'cancelled');
  assert.deepEqual(a.state().profile.bag, { straw: 3 });
});

test('chủ động hủy khi chưa chín được trả lại; vừa nấu vừa câu cá bị từ chối; thoát đảo giữa chừng không mất đồ', async () => {
  const a = await join('Hủy Nấu');
  a.toFire(2);
  a.state().profile.bag = { clam: 2, coconut: 1 };
  assert.equal((await ask(a.socket, EVENTS.COOK_ACT, { action: 'start', recipe: 'soup' })).ok, true);
  const cast = await ask(a.socket, EVENTS.FISH_CAST, { power: 0.5 });
  assert.equal(cast.ok, false);
  assert.equal((await ask(a.socket, EVENTS.COOK_ACT, { action: 'cancel' })).ok, true);
  await sleep(30);
  assert.deepEqual(a.state().profile.bag, { clam: 2, coconut: 1 });

  assert.equal((await ask(a.socket, EVENTS.COOK_ACT, { action: 'start', recipe: 'soup' })).ok, true);
  const profile = a.state().profile;
  a.socket.disconnect();
  await sleep(100);
  assert.deepEqual(profile.bag, { clam: 2, coconut: 1 });
});
