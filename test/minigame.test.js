// Trò chơi nhỏ Hứng dừa: vòng chơi, thưởng có trần, giới hạn mỗi ngày, chống điểm bịa.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { io as connect } from 'socket.io-client';
import { createGameServer } from '../server.js';
import { EVENTS } from '../shared/config.js';
import { createProfile } from '../shared/economy.js';
import { caught, cleanGames, GAME, ITEMS, makeRound, maxScore, playsLeft, rewardFor, settle } from '../shared/minigame.js';

let now = Date.UTC(2026, 11, 22, 3, 0, 0);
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
async function join(nickname, n) {
  const socket = connect(url, { transports: ['websocket'], forceNew: true });
  clients.push(socket);
  const res = await ask(socket, EVENTS.JOIN, { nickname, token: String(n).padStart(32, 'e') });
  return { socket, res, player: () => server.manager.getRoomOf(socket.id).players.get(socket.id) };
}

test('vòng chơi: cùng hạt giống cho cùng vòng, trong thời lượng, điểm tối đa hợp lý', () => {
  const a = makeRound(12345);
  assert.deepEqual(a, makeRound(12345));
  assert.notDeepEqual(a, makeRound(54321));
  assert.ok(a.length >= 40 && a.length <= 70, `số vật: ${a.length}`);
  for (const item of a) {
    assert.ok(item.at >= 0 && item.at + item.fall <= GAME.duration + 500);
    assert.ok(item.x >= 0.05 && item.x <= 0.95);
    assert.ok(ITEMS[item.kind]);
  }
  assert.ok(maxScore(a) >= 30 && maxScore(a) <= 150, `điểm tối đa: ${maxScore(a)}`);
  assert.equal(caught({ x: 0.5 }, 0.5), true);
  assert.equal(caught({ x: 0.5 }, 0.8), false);
});

test('thưởng: theo điểm, có trần mỗi ván; hết lượt trong ngày thì không thưởng, sang ngày mới được lại', () => {
  assert.equal(rewardFor(0), 0);
  assert.equal(rewardFor(10), 3);
  assert.equal(rewardFor(10_000), GAME.cap);
  const p = createProfile('0123456789abcdef');
  const t = Date.UTC(2026, 11, 22, 3, 0, 0);
  for (let i = 0; i < GAME.dailyPlays; i += 1) assert.equal(settle(p, 40, t).rewarded, true);
  const coins = p.coins;
  const extra = settle(p, 40, t);
  assert.equal(extra.rewarded, false);
  assert.equal(extra.reward, 0);
  assert.equal(p.coins, coins);
  assert.equal(playsLeft(p.games, t), 0);
  assert.equal(playsLeft(p.games, t + 24 * 3600_000), GAME.dailyPlays);
  assert.equal(p.games.best, 40);
  assert.deepEqual(cleanGames({ day: -1, plays: 'x', best: 1e12 }), { day: 0, plays: 0, best: 10_000 });
});

test('qua mạng: bắt đầu, chơi đủ giờ, nộp điểm hợp lệ thì được thưởng một lần', async () => {
  const a = await join('Mai', 1);
  const before = a.player().profile.coins;
  const start = await ask(a.socket, EVENTS.GAME_START);
  assert.equal(start.ok, true);
  assert.equal(start.left, GAME.dailyPlays);
  const max = maxScore(makeRound(start.seed));
  now += GAME.duration + 100;
  const done = await ask(a.socket, EVENTS.GAME_FINISH, { score: Math.floor(max * 0.6) });
  assert.equal(done.ok, true, done.error);
  assert.ok(done.reward > 0 && done.reward <= GAME.cap);
  assert.equal(a.player().profile.coins, before + done.reward);
  assert.equal(done.profile.games.plays, 1);
  assert.equal(done.left, GAME.dailyPlays - 1);
  // Nộp lại cùng ván: không còn hiệu lực
  assert.equal((await ask(a.socket, EVENTS.GAME_FINISH, { score: 5 })).ok, false);
});

test('chống bịa: nộp sớm, điểm vượt mức tối đa, điểm lạ, không có ván đều bị từ chối và không được thưởng', async () => {
  const a = await join('Bình', 2);
  const coins = a.player().profile.coins;
  assert.equal((await ask(a.socket, EVENTS.GAME_FINISH, { score: 5 })).ok, false); // Chưa có ván
  let start = await ask(a.socket, EVENTS.GAME_START);
  assert.match((await ask(a.socket, EVENTS.GAME_FINISH, { score: 5 })).error, /chưa kết thúc/);
  start = await ask(a.socket, EVENTS.GAME_START);
  now += GAME.duration + 100;
  const max = maxScore(makeRound(start.seed));
  assert.equal((await ask(a.socket, EVENTS.GAME_FINISH, { score: max + 1 })).ok, false);
  start = await ask(a.socket, EVENTS.GAME_START);
  now += GAME.duration + 100;
  for (const bad of [-1, 1.5, '30', null, Infinity]) {
    start = await ask(a.socket, EVENTS.GAME_START);
    now += GAME.duration + 100;
    assert.equal((await ask(a.socket, EVENTS.GAME_FINISH, { score: bad })).ok, false, String(bad));
  }
  assert.equal(a.player().profile.coins, coins);
  assert.equal(a.player().profile.games.plays, 0);
});

test('giới hạn mỗi ngày qua mạng, rồi sang ngày mới được chơi lại', async () => {
  const play = async () => {
    const a = await join('Chen', 3); // Mỗi ván một kết nối: không vướng giới hạn tốc độ riêng của kết nối
    const start = await ask(a.socket, EVENTS.GAME_START);
    now += GAME.duration + 100;
    const done = await ask(a.socket, EVENTS.GAME_FINISH, { score: Math.floor(maxScore(makeRound(start.seed)) * 0.5) });
    a.socket.disconnect();
    return done;
  };
  let rewarded = 0;
  for (let i = 0; i < GAME.dailyPlays; i += 1) if ((await play()).reward > 0) rewarded += 1;
  assert.equal(rewarded, GAME.dailyPlays);
  const extra = await play();
  assert.equal(extra.ok, true);
  assert.equal(extra.reward, 0);
  assert.equal(extra.rewarded, false);
  now += 24 * 3600_000;
  const b = await join('Chen', 3);
  const next = await ask(b.socket, EVENTS.GAME_START);
  assert.equal(next.left, GAME.dailyPlays);
});
