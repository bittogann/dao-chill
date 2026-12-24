// Nhiệm vụ hằng ngày: chọn bộ nhiệm vụ, đếm tiến độ phía máy chủ, nhận thưởng một lần, sang ngày mới thì đổi.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { io as connect } from 'socket.io-client';
import { createGameServer } from '../server.js';
import { GARDEN } from '../shared/activities.js';
import { EVENTS } from '../shared/config.js';
import { createProfile, publicProfile } from '../shared/economy.js';
import { GAME, makeRound, maxScore } from '../shared/minigame.js';
import { BONUS, claimQuest, cleanQuests, currentQuests, ensureQuests, GROUPS, noteQuest, pickQuests, QUEST_COUNT, QUESTS, questStatus } from '../shared/quests.js';
import { dayOf } from '../shared/streak.js';
import { restoreProfile } from '../server/ProgressStore.js';

const T0 = Date.UTC(2026, 11, 24, 3, 0, 0);
const DAY = 86_400_000;

test('mỗi ngày đủ 3 nhiệm vụ khác nhóm, cố định trong ngày, mỗi người một bộ', () => {
  const seen = new Set();
  for (let day = 20000; day < 20100; day += 1) {
    const ids = pickQuests('0123456789abcdef', day);
    assert.equal(ids.length, QUEST_COUNT);
    assert.deepEqual(ids, pickQuests('0123456789abcdef', day));
    const groups = ids.map((id) => QUESTS[id].group);
    assert.equal(new Set(groups).size, QUEST_COUNT, `trùng nhóm ngày ${day}`);
    for (const id of ids) seen.add(id);
  }
  assert.equal(seen.size, Object.keys(QUESTS).length, 'mọi nhiệm vụ đều có lúc xuất hiện');
  const a = pickQuests('aaaaaaaaaaaaaaaa', 20500).join();
  const others = Array.from({ length: 20 }, (_, i) => pickQuests(`user${i}`.padEnd(16, '0'), 20500).join());
  assert.ok(others.some((o) => o !== a), 'người khác nhau có bộ khác nhau');
  for (const g of GROUPS) assert.ok(Object.values(QUESTS).some((q) => q.group === g));
});

test('bảng nhiệm vụ cân bằng: tổng thưởng một ngày nằm trong khoảng hợp lý', () => {
  let min = Infinity;
  let max = 0;
  for (let day = 20000; day < 20400; day += 1) {
    const total = pickQuests('0123456789abcdef', day).reduce((s, id) => s + QUESTS[id].coins, 0) + BONUS.coins;
    min = Math.min(min, total);
    max = Math.max(max, total);
  }
  assert.ok(min >= 180 && max <= 330, `tổng thưởng ${min}..${max}`);
  for (const q of Object.values(QUESTS)) assert.ok(q.target >= 1 && q.target <= 6 && q.coins >= 30 && q.coins <= 80);
});

test('đọc không ghi; cộng tiến độ thì mới ghi và tự đổi bộ khi sang ngày mới', () => {
  const p = createProfile('0123456789abcdef');
  assert.equal(p.quests.day, 0);
  const view = currentQuests(p, T0);
  assert.equal(view.day, dayOf(T0));
  assert.equal(p.quests.day, 0, 'chỉ đọc không được sửa hồ sơ');
  ensureQuests(p, T0);
  assert.equal(p.quests.day, dayOf(T0));
  p.quests.prog[0] = 1;
  ensureQuests(p, T0 + 3600_000);
  assert.equal(p.quests.prog[0], 1, 'cùng ngày giữ nguyên tiến độ');
  ensureQuests(p, T0 + DAY);
  assert.deepEqual(p.quests.prog, [0, 0, 0]);
  assert.equal(p.quests.day, dayOf(T0) + 1);
});

test('tiến độ: đúng loại sự kiện mới tính, có trần, báo khi vừa đủ, không báo lại', () => {
  const p = createProfile('0123456789abcdef');
  p.quests = { day: dayOf(T0), ids: ['fish3', 'plant2', 'game2'], prog: [0, 0, 0], claimed: [0, 0, 0], bonus: 0 };
  assert.deepEqual(noteQuest(p, 'cook', 1, T0), []);
  assert.deepEqual(p.quests.prog, [0, 0, 0]);
  assert.deepEqual(noteQuest(p, 'fish', 1, T0), []);
  assert.deepEqual(noteQuest(p, 'fish', 1, T0), []);
  const done = noteQuest(p, 'fish', 1, T0);
  assert.equal(done.length, 1);
  assert.equal(done[0].id, 'fish3');
  assert.deepEqual(noteQuest(p, 'fish', 1, T0), [], 'đã đủ thì không báo lại');
  assert.equal(p.quests.prog[0], 3, 'không vượt mục tiêu');
  assert.equal(noteQuest(p, 'fish', 100, T0).length, 0);
  noteQuest(p, 'plant', 1, T0);
  assert.equal(noteQuest(p, 'plant', 1, T0)[0].id, 'plant2');
});

test('nhận thưởng: chưa xong, đã nhận, sai chỉ số, qua ngày đều bị từ chối; đủ 3 thì có thưởng thêm đúng một lần', () => {
  const p = createProfile('0123456789abcdef');
  p.quests = { day: dayOf(T0), ids: ['fish3', 'plant2', 'game2'], prog: [3, 2, 1], claimed: [0, 0, 0], bonus: 0 };
  const coins = p.coins;
  assert.equal(claimQuest(p, 2, T0).ok, false); // Chưa xong
  for (const bad of [-1, 3, 1.5, '0', null, undefined, NaN]) assert.equal(claimQuest(p, bad, T0).ok, false, String(bad));
  assert.equal(p.coins, coins);
  const first = claimQuest(p, 0, T0);
  assert.equal(first.ok, true);
  assert.equal(p.coins, coins + QUESTS.fish3.coins);
  assert.equal(claimQuest(p, 0, T0).ok, false, 'nhận lần hai');
  assert.equal(p.coins, coins + QUESTS.fish3.coins);
  assert.equal(claimQuest(p, 1, T0).bonus, false);
  p.quests.prog[2] = 2;
  const last = claimQuest(p, 2, T0);
  assert.equal(last.bonus, true);
  assert.equal(last.coins, QUESTS.game2.coins + BONUS.coins);
  assert.equal(p.coins, coins + QUESTS.fish3.coins + QUESTS.plant2.coins + QUESTS.game2.coins + BONUS.coins);
  assert.equal(claimQuest(p, 2, T0).ok, false);
  // Ngày mới: bộ cũ không nhận được nữa
  assert.equal(claimQuest(p, 0, T0 + DAY).ok, false);
});

test('dữ liệu lưu hỏng hoặc bị sửa thì dọn sạch, tiến độ không vượt mục tiêu', () => {
  assert.deepEqual(cleanQuests(null), { day: 0, ids: [], prog: [], claimed: [], bonus: 0 });
  assert.equal(cleanQuests({ day: 5, ids: ['fish3', 'fish3', 'cook2'], prog: [1, 1, 1] }).day, 0, 'trùng nhiệm vụ');
  assert.equal(cleanQuests({ day: 5, ids: ['fish3', 'nope', 'cook2'] }).day, 0);
  assert.equal(cleanQuests({ day: 5, ids: ['__proto__', 'a', 'b'] }).day, 0);
  assert.equal(cleanQuests({ day: -1, ids: ['fish3', 'plant2', 'cook2'] }).day, 0);
  const ok = cleanQuests({ day: 7, ids: ['fish3', 'plant2', 'cook2'], prog: [999, -4, 'x'], claimed: [1, 0, 1], bonus: 1 });
  assert.deepEqual(ok.prog, [3, 0, 0]);
  assert.deepEqual(ok.claimed, [1, 0, 1]);
  const p = restoreProfile({ id: 'abcdefabcdefabcd', coins: 5, quests: { day: 9, ids: ['fish3', 'plant2', 'cook2'], prog: [1, 1, 1], claimed: [0, 0, 0] } });
  assert.deepEqual(p.quests.prog, [1, 1, 1]);
  assert.equal(restoreProfile({ id: 'abcdefabcdefabcd' }).quests.day, 0);
});

test('bản gửi client: có tiến độ, số thưởng chờ nhận; hồ sơ mới vẫn có bộ của hôm nay', () => {
  const p = createProfile('0123456789abcdef');
  const fresh = publicProfile(p).quests;
  assert.equal(fresh.quests.length, QUEST_COUNT);
  assert.equal(fresh.ready, 0);
  p.quests = { day: dayOf(Date.now()), ids: ['fish3', 'plant2', 'game2'], prog: [3, 2, 0], claimed: [1, 0, 0], bonus: 0 };
  const status = questStatus(p);
  assert.equal(status.ready, 1);
  assert.deepEqual(status.quests.map((q) => [q.done, q.claimed]), [[true, true], [true, false], [false, false]]);
  assert.equal(status.quests[0].text, QUESTS.fish3.text);
});

// ---- Qua mạng ----
let now = T0;
let server;
let url;
const clients = [];
before(async () => {
  server = createGameServer({ clock: () => now });
  await new Promise((resolve) => server.httpServer.listen(0, resolve));
  url = `http://127.0.0.1:${server.httpServer.address().port}`;
});
after(async () => {
  clients.forEach((c) => c.disconnect());
  await server.close();
});
const ask = (socket, event, data = {}) => socket.timeout(2000).emitWithAck(event, data);
const next = (socket, event) => new Promise((resolve) => socket.once(event, resolve));
let tokens = 0;
async function join(nickname) {
  const socket = connect(url, { transports: ['websocket'], forceNew: true });
  clients.push(socket);
  tokens += 1;
  const res = await ask(socket, EVENTS.JOIN, { nickname, token: String(tokens).padStart(32, 'q') });
  const entry = () => server.manager.getRoomOf(socket.id).players.get(socket.id);
  return { socket, res, entry, profile: () => entry().profile };
}
const setQuests = (c, ids) => { c.profile().quests = { day: dayOf(now), ids, prog: [0, 0, 0], claimed: [0, 0, 0], bonus: 0 }; };

test('vào đảo có sẵn nhiệm vụ hôm nay trong hồ sơ', async () => {
  const a = await join('Lan');
  assert.equal(a.res.profile.quests.quests.length, QUEST_COUNT);
  assert.equal(a.res.profile.quests.ready, 0);
});

test('hứng dừa, trồng nấm, tặng quà qua mạng đều tự cộng tiến độ và báo khi xong; client không tự khai được', async () => {
  const a = await join('Minh');
  const b = await join('Nga');
  setQuests(a, ['game2', 'plant2', 'gift1']);
  // Client không có cách khai tiến độ: sự kiện tự chế không làm gì
  a.socket.emit('quest:progress', { index: 0, progress: 99 });
  a.socket.emit(EVENTS.QUEST_CLAIM, { index: 0 });
  assert.equal((await ask(a.socket, EVENTS.QUEST_CLAIM, { index: 0 })).ok, false);

  // Hứng dừa 2 ván
  const done = next(a.socket, EVENTS.QUEST_DONE);
  for (let i = 0; i < 2; i += 1) {
    const start = await ask(a.socket, EVENTS.GAME_START);
    now += GAME.duration + 100;
    const fin = await ask(a.socket, EVENTS.GAME_FINISH, { score: Math.floor(maxScore(makeRound(start.seed)) * 0.5) });
    assert.equal(fin.ok, true, fin.error);
  }
  assert.equal((await done).id, 'game2');
  assert.equal(a.profile().quests.prog[0], 2);

  // Gieo nấm 2 ô
  const plot = GARDEN.plots[0];
  Object.assign(a.entry(), { x: plot.x, z: plot.z });
  assert.equal((await ask(a.socket, EVENTS.GARDEN_ACT, { action: 'plant', plot: 0, type: 'shiitake' })).ok, true);
  assert.equal(a.profile().quests.prog[1], 1);
  // Hành động thất bại (ô đã có nấm) không tính
  assert.equal((await ask(a.socket, EVENTS.GARDEN_ACT, { action: 'plant', plot: 0, type: 'shiitake' })).ok, false);
  assert.equal(a.profile().quests.prog[1], 1);
  const plot2 = GARDEN.plots[1];
  Object.assign(a.entry(), { x: plot2.x, z: plot2.z });
  assert.equal((await ask(a.socket, EVENTS.GARDEN_ACT, { action: 'plant', plot: 1, type: 'shiitake' })).ok, true);
  assert.equal(a.profile().quests.prog[1], 2);

  // Tặng quà: phải thật sự tặng được cho người khác
  Object.assign(a.entry(), { x: 10, z: 10 });
  Object.assign(b.entry(), { x: 11, z: 10 });
  assert.equal((await ask(a.socket, EVENTS.GIFT, { to: b.socket.id, item: 'pearl' })).ok, false); // Không có đồ
  assert.equal(a.profile().quests.prog[2], 0);
  a.profile().bag.pearl = 1;
  assert.equal((await ask(a.socket, EVENTS.GIFT, { to: a.socket.id, item: 'pearl' })).ok, false); // Tự tặng mình
  assert.equal(a.profile().quests.prog[2], 0);
  assert.equal((await ask(a.socket, EVENTS.GIFT, { to: b.socket.id, item: 'pearl' })).ok, true);
  assert.equal(a.profile().quests.prog[2], 1);

  // Nhận thưởng qua mạng
  const before = a.profile().coins;
  const claim = await ask(a.socket, EVENTS.QUEST_CLAIM, { index: 0 });
  assert.equal(claim.ok, true, claim.error);
  assert.equal(a.profile().coins, before + QUESTS.game2.coins);
  assert.equal(claim.profile.quests.quests[0].claimed, true);
  assert.equal((await ask(a.socket, EVENTS.QUEST_CLAIM, { index: 0 })).ok, false);
  await ask(a.socket, EVENTS.QUEST_CLAIM, { index: 1 });
  const last = await ask(a.socket, EVENTS.QUEST_CLAIM, { index: 2 });
  assert.equal(last.bonus, true);
  assert.equal(a.profile().coins, before + QUESTS.game2.coins + QUESTS.plant2.coins + QUESTS.gift1.coins + BONUS.coins);
});

test('sang ngày mới: bộ nhiệm vụ đổi, hồ sơ gửi lại là bộ mới', async () => {
  const a = await join('Oanh');
  setQuests(a, ['fish3', 'plant2', 'cook2']);
  a.profile().quests.prog = [3, 0, 0];
  now += DAY;
  const info = await ask(a.socket, EVENTS.DAILY_INFO);
  assert.equal(info.ok, true);
  assert.equal(info.profile.quests.quests.every((q) => q.progress === 0 && !q.claimed), true);
  assert.equal((await ask(a.socket, EVENTS.QUEST_CLAIM, { index: 0 })).ok, false);
});

test('dữ liệu rác vào sự kiện nhận thưởng không làm sập máy chủ', async () => {
  const a = await join('Pha');
  for (const junk of [undefined, null, 7, 'x', [], { index: '0' }, { index: {} }, { index: 1e9 }, { index: '__proto__' }]) {
    const res = await ask(a.socket, EVENTS.QUEST_CLAIM, junk);
    assert.equal(res.ok, false);
  }
  a.socket.emit(EVENTS.QUEST_CLAIM); // Không có ack
  assert.equal((await ask(a.socket, EVENTS.DAILY_INFO)).ok, true);
});
