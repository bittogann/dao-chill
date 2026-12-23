import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { io as connect } from 'socket.io-client';
import { createGameServer } from '../server.js';
import { fishingSpot, isNearShop, nearestPlot } from '../shared/activities.js';
import { ballMoving, createBall, kickBall, PITCH, stepBall } from '../shared/ball.js';
import { EMOTES, EVENTS } from '../shared/config.js';
import { createProfile } from '../shared/economy.js';
import { GATHER, giveItem, pairPose, SEATS, SHELL_SPOTS } from '../shared/interactions.js';
import { clampToWalkable } from '../shared/world.js';

let server;
let url;
const clients = [];

before(async () => {
  server = createGameServer({ inviteMs: 200, rng: () => 0.5 });
  await new Promise((resolve) => server.httpServer.listen(0, resolve));
  url = `http://127.0.0.1:${server.httpServer.address().port}`;
});
after(async () => {
  clients.forEach((c) => c.disconnect());
  await server.close();
});

const next = (socket, event) => new Promise((resolve) => socket.once(event, resolve));
const ask = (socket, event, data = {}) => socket.timeout(2000).emitWithAck(event, data);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let tokens = 0;
async function player(nickname) {
  const socket = connect(url, { transports: ['websocket'], forceNew: true });
  clients.push(socket);
  tokens += 1;
  const res = await ask(socket, EVENTS.JOIN, { nickname, token: String(tokens).padStart(32, 'a') });
  return { socket, res };
}
function entry({ socket }) {
  return server.manager.getRoomOf(socket.id).players.get(socket.id);
}
function teleport(client, x, z) {
  Object.assign(entry(client), { x, z });
}

test('đồ biển nằm trong vùng đi được và không đè lên chỗ làm việc khác', () => {
  SHELL_SPOTS.forEach(({ x, z }, i) => {
    assert.deepEqual(clampToWalkable(x, z), { x, z });
    assert.equal(nearestPlot(x, z), -1, `ô ${i} đè vườn nấm`);
    assert.equal(isNearShop(x, z), false, `ô ${i} đè quầy`);
    assert.equal(fishingSpot(x, z), null, `ô ${i} đè chỗ câu`);
  });
});

test('đứng đôi đúng khoảng cách và quay mặt vào nhau', () => {
  const pose = pairPose('hug', { x: 3, z: 3, ry: 0 }, { x: 5, z: 3 });
  assert.ok(Math.abs(Math.hypot(pose.mover.x - 3, pose.mover.z - 3) - EMOTES.hug.pair) < 1e-9);
  assert.ok(Math.abs(pose.anchor.ry - Math.PI / 2) < 1e-9);
  assert.ok(Math.abs(pose.mover.ry + Math.PI / 2) < 1e-9);
});

test('tặng quà chuyển đúng một món, không tạo thêm', () => {
  const a = createProfile('a');
  const b = createProfile('b');
  a.bag.coconut = 1;
  assert.equal(giveItem(a, b, 'coconut').ok, true);
  assert.deepEqual([a.bag, b.bag], [{}, { coconut: 1 }]);
  assert.equal(giveItem(a, b, 'coconut').ok, false);
  assert.equal(giveItem(a, b, '__proto__').ok, false);
});

test('bóng luôn ở trong sân, dừng lại được và ghi bàn khi sút trúng gôn', () => {
  for (let angle = 0; angle < 6.28; angle += 0.37) {
    const ball = createBall();
    kickBall(ball, { x: ball.x - Math.sin(angle), z: ball.z - Math.cos(angle) }, true);
    for (let i = 0; i < 600; i += 1) {
      stepBall(ball, 1 / 15);
      assert.ok(Math.hypot(ball.x - PITCH.x, ball.z - PITCH.z) <= PITCH.r);
    }
    assert.equal(ballMoving(ball), false);
  }
  const ball = createBall();
  kickBall(ball, { x: ball.x - 1, z: ball.z, anim: 'run' });
  const goals = [];
  for (let i = 0; i < 40; i += 1) goals.push(stepBall(ball, 1 / 15));
  assert.deepEqual(goals.filter(Boolean), ['right']);
});

test('mời đập tay: phải đứng gần và được đồng ý', async () => {
  const a = await player('An');
  const b = await player('Bình');
  teleport(a, 10, 10);
  teleport(b, -10, 10);
  assert.equal((await ask(a.socket, EVENTS.SOCIAL_ASK, { to: b.socket.id, type: 'highfive' })).ok, false);
  teleport(b, 12, 10);
  assert.equal((await ask(a.socket, EVENTS.SOCIAL_ASK, { to: a.socket.id, type: 'highfive' })).ok, false);
  assert.equal((await ask(a.socket, EVENTS.SOCIAL_ASK, { to: b.socket.id, type: 'dance' })).ok, false);

  // Từ chối
  let invite = next(b.socket, EVENTS.SOCIAL_INVITE);
  assert.equal((await ask(a.socket, EVENTS.SOCIAL_ASK, { to: b.socket.id, type: 'highfive' })).ok, true);
  assert.equal((await invite).type, 'highfive');
  let told = next(a.socket, EVENTS.SOCIAL_RESULT);
  await ask(b.socket, EVENTS.SOCIAL_REPLY, { from: a.socket.id, accept: false });
  assert.match((await told).message, /lần sau/);

  // Hết hạn
  invite = next(b.socket, EVENTS.SOCIAL_INVITE);
  told = next(a.socket, EVENTS.SOCIAL_RESULT);
  await ask(a.socket, EVENTS.SOCIAL_ASK, { to: b.socket.id, type: 'hug' });
  assert.match((await told).message, /chưa trả lời/);
  assert.equal((await ask(b.socket, EVENTS.SOCIAL_REPLY, { from: a.socket.id, accept: true })).ok, false);

  // Đồng ý
  invite = next(b.socket, EVENTS.SOCIAL_INVITE);
  await ask(a.socket, EVENTS.SOCIAL_ASK, { to: b.socket.id, type: 'hug' });
  await invite;
  const play = next(a.socket, EVENTS.SOCIAL_PLAY);
  assert.equal((await ask(b.socket, EVENTS.SOCIAL_REPLY, { from: a.socket.id, accept: true })).ok, true);
  const { type, players } = await play;
  assert.equal(type, 'hug');
  assert.ok(Math.abs(Math.hypot(players[0].x - players[1].x, players[0].z - players[1].z) - EMOTES.hug.pair) < 0.01);
  assert.equal(entry(a).emote.partner, b.socket.id);

  // Không thể tự ép hành động đôi bằng emote thường
  a.socket.emit(EVENTS.EMOTE, { type: 'duet' });
  await sleep(60);
  assert.equal(entry(a).emote.type, 'hug');
  a.socket.disconnect();
  b.socket.disconnect();
});

test('rời đảo thì lời mời được gỡ', async () => {
  const a = await player('Chi');
  const b = await player('Dũng');
  teleport(a, 10, 10);
  teleport(b, 11, 10);
  await ask(a.socket, EVENTS.SOCIAL_ASK, { to: b.socket.id, type: 'duet' });
  const closed = next(b.socket, EVENTS.SOCIAL_RESULT);
  a.socket.emit(EVENTS.LEAVE);
  assert.equal((await closed).closeInvite, true);
  assert.equal(entry(b).invite, null);
  b.socket.disconnect();
});

test('tặng quà, ngồi ghế, rung dừa, nhặt đồ biển, uống nước dừa, đá bóng', async () => {
  const a = await player('Én');
  const b = await player('Giang');
  teleport(a, 10, 10);
  teleport(b, 11, 10);
  entry(a).profile.bag.pearl = 1;
  const got = next(b.socket, EVENTS.PROFILE);
  const gift = await ask(a.socket, EVENTS.GIFT, { to: b.socket.id, item: 'pearl' });
  assert.equal(gift.ok, true);
  assert.equal(gift.profile.bag.pearl, undefined);
  assert.equal((await got).profile.bag.pearl, 1);

  // Ghế: một chỗ một người, đi là đứng dậy
  const seat = SEATS[0];
  assert.equal((await ask(a.socket, EVENTS.SIT, { seat: 0 })).ok, false);
  teleport(a, seat.x, seat.z);
  teleport(b, seat.x, seat.z);
  const sat = next(b.socket, EVENTS.EMOTE);
  assert.equal((await ask(a.socket, EVENTS.SIT, { seat: 0 })).ok, true);
  assert.deepEqual(await sat, { id: a.socket.id, type: 'sit', seat: 0 });
  assert.equal((await ask(b.socket, EVENTS.SIT, { seat: 0 })).ok, false);
  a.socket.emit(EVENTS.MOVE, { x: seat.x + 0.5, y: 2, z: seat.z, ry: 0, anim: 'walk' });
  await sleep(60);
  assert.equal((await ask(b.socket, EVENTS.SIT, { seat: 0 })).ok, true);

  // Dừa
  teleport(a, -20, 13.8);
  const shaken = next(b.socket, EVENTS.PALM_SHAKE);
  const shake = await ask(a.socket, EVENTS.PALM_ACT, { palm: 0 });
  assert.equal(shake.drop, true);
  assert.equal(shake.profile.bag.coconut, 1);
  assert.equal((await shaken).palm, 0);
  assert.equal((await ask(a.socket, EVENTS.PALM_ACT, { palm: 0 })).ok, false);
  assert.equal((await ask(a.socket, EVENTS.PALM_ACT, { palm: 5 })).ok, false);

  // Đồ biển
  teleport(a, SHELL_SPOTS[3].x, SHELL_SPOTS[3].z);
  const shells = next(b.socket, EVENTS.SHELLS_STATE);
  const picked = await ask(a.socket, EVENTS.SHELL_ACT, { slot: 3 });
  assert.equal(picked.ok, true);
  assert.equal(picked.profile.bag[picked.item], 1);
  assert.ok((await shells).remaining[3] > GATHER.shellRespawn - 1000);
  assert.equal((await ask(a.socket, EVENTS.SHELL_ACT, { slot: 3 })).ok, false);

  // Nước dừa
  teleport(a, -10.2, 9);
  const coins = entry(a).profile.coins;
  const drinking = next(b.socket, EVENTS.PLAYER_DRINK);
  const drink = await ask(a.socket, EVENTS.SHOP_ACT, { action: 'drink' });
  assert.equal(drink.profile.coins, coins - GATHER.drinkCost);
  assert.equal((await drinking).id, a.socket.id);

  // Bóng: đứng xa thì không đá được
  let moved = false;
  b.socket.on(EVENTS.BALL_STATE, () => { moved = true; });
  a.socket.emit(EVENTS.BALL_KICK, { strong: true });
  await sleep(150);
  assert.equal(moved, false);
  teleport(a, PITCH.x - 0.7, PITCH.z);
  const ball = next(b.socket, EVENTS.BALL_STATE);
  a.socket.emit(EVENTS.BALL_KICK, { strong: false });
  assert.ok((await ball).vx > 0);

  const late = await player('Hà');
  assert.ok(late.res.world.shells[3] > 0);
  assert.equal(JSON.stringify(late.res).includes('"dex"') && late.res.players.every((p) => !('profile' in p)), true);
});
