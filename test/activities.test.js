import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { io as connect } from 'socket.io-client';
import { createGameServer } from '../server.js';
import { ECONOMY, FARM, FISH, FISHING, fishingSpot, GARDEN, MUSHROOMS, SHOP } from '../shared/activities.js';
import { EVENTS } from '../shared/config.js';
import { createProfile, emptyGarden, harvest, plant, rollFish, water } from '../shared/economy.js';
import { createFightState, makeFight, replayFight, stepFight, surgeAt, surgeSoon } from '../shared/fishfight.js';

// timeSlack lớn: test gửi kết quả giằng co ngay, không chờ thời gian thật.
const FAST = { ...FISHING, castDelay: [60, 60], gap: [40, 40], maxNibbles: 0, window: 200, proWindow: 300, grace: 40, timeSlack: 1e9 };

/** Người chơi máy: thấy trạng thái trễ `lag` nhịp rồi mới đổi tay. */
function autopilot(params, policy, lag = 5) {
  const state = createFightState(params);
  const seen = [];
  const toggles = [];
  let holding = false;
  while (state.status === 'running') {
    seen.push({ tension: state.tension, surge: Boolean(surgeAt(params, state.tick)), soon: surgeSoon(params, state.tick) });
    const want = policy(seen[Math.max(0, seen.length - 1 - lag)], holding);
    if (want !== holding) { holding = want; toggles.push(state.tick); }
    stepFight(params, state, holding);
  }
  return { toggles, ticks: state.tick, status: state.status, clean: state.clean };
}
const skilled = (v, holding) => !v.surge && (holding ? v.tension < 0.7 : v.tension < 0.45);

function seededRng(start) {
  let seed = start;
  return () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
}
const dir = mkdtempSync(path.join(tmpdir(), 'island-'));
const dataFile = path.join(dir, 'dao.db');
const clients = [];
let server;
let url;

async function boot() {
  server = createGameServer({ dbFile: dataFile, timing: FAST });
  server.httpServer.listen(0);
  await once(server.httpServer, 'listening');
  url = `http://localhost:${server.httpServer.address().port}`;
}
async function shutdown() {
  clients.splice(0).forEach((c) => c.close());
  await server.close();
}
before(boot);
after(async () => { await shutdown(); rmSync(dir, { recursive: true, force: true }); });

const next = (socket, event) => new Promise((resolve) => socket.once(event, resolve));
const ask = (socket, event, data = {}) => socket.timeout(2000).emitWithAck(event, data);
const token = (c) => c.repeat(32);

async function player(nickname, secret, roomId) {
  const socket = connect(url, { transports: ['websocket'], forceNew: true });
  clients.push(socket);
  await next(socket, 'connect');
  const res = await ask(socket, EVENTS.JOIN, { nickname, token: secret, roomId });
  return { socket, res };
}
/** Đặt thẳng vị trí trên server để khỏi phải đi bộ trong test. */
function teleport({ socket }, x, z) {
  Object.assign(server.manager.getRoomOf(socket.id).players.get(socket.id), { x, z });
}

test('luật vườn nấm: giới hạn ô, tưới, quyền thu hoạch', () => {
  const garden = emptyGarden();
  const a = createProfile('a');
  const b = createProfile('b');
  for (let i = 0; i < FARM.maxPerPlayer; i += 1) assert.ok(plant(garden, a, 'A', i, 'straw', 0).ok);
  assert.equal(plant(garden, a, 'A', 6, 'straw', 0).ok, false);
  assert.equal(plant(garden, b, 'B', 0, 'straw', 0).ok, false);
  assert.equal(plant(garden, b, 'B', 7, 'glow', 0).ok, false); // Không đủ tiền
  assert.equal(plant(garden, b, 'B', 99, 'straw', 0).ok, false);
  assert.equal(plant(garden, b, 'B', 7, '__proto__', 0).ok, false);

  assert.ok(water(garden, b, 0, 0).ok);
  assert.equal(b.coins, ECONOMY.startCoins + FARM.helpReward);
  assert.equal(water(garden, a, 0, 0).ok, false);
  const ready = garden[0].readyAt;
  assert.ok(ready < MUSHROOMS.straw.grow);
  assert.equal(harvest(garden, a, 0, ready - 1).ok, false);
  assert.equal(harvest(garden, b, 0, ready).ok, false); // Của người khác
  assert.ok(harvest(garden, b, 0, ready + FARM.wildAfter).ok); // Bỏ quên quá lâu
});

test('tỉ lệ cá: cuối cầu cảng gặp cá hiếm nhiều hơn', () => {
  const rareShare = (deep) => {
    let seed = 1;
    const rng = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
    let rare = 0;
    for (let i = 0; i < 20000; i += 1) if (FISH[rollFish({ rod: 0, deep }, rng)].rare) rare += 1;
    return rare / 20000;
  };
  assert.ok(rareShare(true) > rareShare(false) * 1.4);
  assert.equal(fishingSpot(0, 0), null);
  assert.equal(fishingSpot(0, 43).deep, true);
  assert.ok(Math.hypot(fishingSpot(-27, 3).bobber.x, fishingSpot(-27, 3).bobber.z) >= 30);
});

test('giằng co: chơi khéo thì thắng, giữ lì thì đứt dây, buông tay thì mất cá', () => {
  for (const [id, fish] of Object.entries(FISH)) {
    if (fish.calm) continue;
    let wins = 0;
    for (let i = 1; i <= 200; i += 1) {
      const params = makeFight({ difficulty: fish.difficulty }, seededRng(i * 977));
      const good = autopilot(params, skilled);
      if (good.status === 'caught') wins += 1;
      assert.equal(replayFight(params, good.toggles, good.ticks).status, good.status); // Server tính ra y hệt
      assert.notEqual(autopilot(params, () => true).status, 'caught', `${id}: giữ lì vẫn thắng`);
      assert.equal(autopilot(params, () => false).status, 'escaped');
    }
    const needed = fish.difficulty < 0.5 ? 190 : fish.difficulty < 0.8 ? 160 : 130;
    assert.ok(wins >= needed, `${id}: chỉ thắng ${wins}/200`);
  }
  const params = makeFight({ difficulty: 0.5 }, seededRng(3));
  for (const bad of [[null, 5], [[3, 1], 10], [[0.5], 10], [[], 99999], [[], -1]]) assert.equal(replayFight(params, ...bad), null);
});

test('câu cá qua mạng: sai chỗ, giật sớm, giật trúng, đi mất thì hủy', async () => {
  const a = await player('Ngư Dân', token('a'));
  const b = await player('Khán Giả', token('b'));
  assert.equal((await ask(a.socket, EVENTS.FISH_CAST)).ok, false);

  teleport(a, 0, 42);
  const seen = next(b.socket, EVENTS.PLAYER_ACTION);
  assert.equal((await ask(a.socket, EVENTS.FISH_CAST)).ok, true);
  assert.deepEqual(await seen, { id: a.socket.id, fishing: { power: 0.5, fight: false } });
  let end = next(a.socket, EVENTS.FISH_END);
  a.socket.emit(EVENTS.FISH_REEL);
  assert.equal((await end).reason, 'early');

  const hook = async () => {
    await ask(a.socket, EVENTS.FISH_CAST, { power: 0.85 });
    await next(a.socket, EVENTS.FISH_BITE);
    const fight = next(a.socket, EVENTS.FISH_FIGHT);
    end = next(a.socket, EVENTS.FISH_END);
    a.socket.emit(EVENTS.FISH_REEL);
    return (await fight).params;
  };

  // Bịa kết quả thì không được cá
  await hook();
  a.socket.emit(EVENTS.FISH_DONE, { ticks: 3, toggles: [] });
  assert.equal((await end).reason, 'invalid');

  let result;
  let caught;
  for (let tries = 0; tries < 5 && !result?.ok; tries += 1) {
    const params = await hook();
    assert.equal(params.perfectHook, true);
    caught = next(b.socket, EVENTS.FISH_CAUGHT);
    a.socket.emit(EVENTS.FISH_DONE, autopilot(params, skilled));
    result = await end;
  }
  assert.equal(result.ok, true);
  assert.equal(result.profile.bag[result.fish], 1);
  assert.equal(result.profile.best[result.fish], result.kg);
  assert.equal((await caught).fish, result.fish);

  await ask(a.socket, EVENTS.FISH_CAST);
  end = next(a.socket, EVENTS.FISH_END);
  assert.equal((await end).reason, 'late');

  await ask(a.socket, EVENTS.FISH_CAST);
  end = next(a.socket, EVENTS.FISH_END);
  a.socket.emit(EVENTS.MOVE, { x: 0, y: 1, z: 40, ry: 0, anim: 'walk' });
  assert.equal((await end).reason, 'cancel');
});

test('trồng, thu hoạch, bán và tiến trình còn nguyên sau khi khởi động lại', async () => {
  const a = await player('Nông Dân', token('c'));
  const plot = GARDEN.plots[4];
  assert.equal((await ask(a.socket, EVENTS.GARDEN_ACT, { action: 'plant', plot: 4, type: 'shiitake' })).ok, false); // Đứng xa
  teleport(a, plot.x, plot.z);
  const planted = await ask(a.socket, EVENTS.GARDEN_ACT, { action: 'plant', plot: 4, type: 'shiitake' });
  assert.equal(planted.ok, true);
  assert.equal(planted.profile.coins, ECONOMY.startCoins - MUSHROOMS.shiitake.cost);

  const roomId = a.res.room.id;
  await shutdown();
  assert.ok(!readFileSync(dataFile).includes(token('c'))); // Không lưu token thô
  await boot();

  const again = await player('Nông Dân', token('c'), roomId);
  assert.equal(again.res.profile.coins, planted.profile.coins);
  assert.equal(again.res.garden[4].type, 'shiitake');
  server.store.garden(roomId)[4].readyAt = Date.now() - 1;
  teleport(again, plot.x, plot.z);
  assert.equal((await ask(again.socket, EVENTS.GARDEN_ACT, { action: 'harvest', plot: 4 })).ok, true);
  assert.equal((await ask(again.socket, EVENTS.SHOP_ACT, { action: 'sell' })).ok, false); // Đứng xa quầy
  teleport(again, SHOP.x, SHOP.z);
  const sold = await ask(again.socket, EVENTS.SHOP_ACT, { action: 'sell' });
  assert.equal(sold.profile.coins, planted.profile.coins + MUSHROOMS.shiitake.price);
  assert.equal((await ask(again.socket, EVENTS.SHOP_ACT, { action: 'rod' })).ok, false); // Chưa đủ tiền
});

test('dữ liệu rác vào các sự kiện mới không làm sập server', async () => {
  const a = await player('Phá', 'not-a-token', '../etc');
  for (const junk of [undefined, null, 7, 'x', { action: 'plant', plot: '__proto__' }]) {
    for (const event of [EVENTS.FISH_CAST, EVENTS.FISH_REEL, EVENTS.FISH_DONE, EVENTS.FISH_CANCEL, EVENTS.GARDEN_ACT, EVENTS.SHOP_ACT]) a.socket.emit(event, junk);
  }
  const b = await player('Ổn', token('d'));
  assert.equal(b.res.ok, true);
});
