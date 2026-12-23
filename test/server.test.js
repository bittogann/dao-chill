import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, before, test } from 'node:test';
import { io as connect } from 'socket.io-client';
import { createGameServer } from '../server.js';
import { CHAT, EVENTS, NET, PALETTES } from '../shared/config.js';
import { clampToWalkable, WORLD } from '../shared/world.js';

let server;
let url;
const clients = [];

before(async () => {
  server = createGameServer();
  server.httpServer.listen(0);
  await once(server.httpServer, 'listening');
  url = `http://localhost:${server.httpServer.address().port}`;
});

after(async () => {
  clients.forEach((c) => c.close());
  await server.close();
});

const next = (socket, event) => new Promise((resolve) => socket.once(event, resolve));
const request = (socket, event, data) => socket.timeout(2000).emitWithAck(event, data);

async function player(nickname, extra = {}) {
  const socket = connect(url, { transports: ['websocket'], forceNew: true });
  clients.push(socket);
  await next(socket, 'connect');
  const res = await request(socket, EVENTS.JOIN, { nickname, ...extra });
  return { socket, res, me: res.players?.find((p) => p.id === res.selfId) };
}

test('vào đảo, đặt tên trùng, lọc màu không hợp lệ', async () => {
  const a = await player('Bé Na', { appearance: { hair: PALETTES.hair[2], shirt: 'red' } });
  const joined = next(a.socket, EVENTS.JOINED);
  const b = await player('Bé Na');
  assert.equal(a.res.ok, true);
  assert.equal(b.res.room.id, a.res.room.id);
  assert.equal(a.me.appearance.hair, PALETTES.hair[2]);
  assert.equal(a.me.appearance.shirt, PALETTES.shirt[0]);
  assert.equal(b.me.nickname, 'Bé Na (2)');
  assert.equal((await joined).player.id, b.socket.id);
});

test('đồng bộ di chuyển và chặn dịch chuyển tức thời', async () => {
  const a = await player('Mover');
  const b = await player('Watcher');

  const snap = next(b.socket, EVENTS.SNAPSHOT);
  a.socket.emit(EVENTS.MOVE, { x: a.me.x + 0.3, y: a.me.y, z: a.me.z, ry: 1, anim: 'walk' });
  const row = (await snap).players.find((p) => p[0] === a.socket.id);
  assert.equal(row[5], 'walk');
  assert.ok(Math.abs(row[1] - (a.me.x + 0.3)) < 0.02);

  const correction = next(a.socket, EVENTS.CORRECT);
  a.socket.emit(EVENTS.MOVE, { x: -28, y: 1, z: 0, ry: 0, anim: 'run' });
  assert.ok(Math.abs((await correction).x - row[1]) < 0.02);
});

test('emote được phát đi, tự hủy khi di chuyển, người mới vào vẫn thấy', async () => {
  const a = await player('Dancer');
  const b = await player('Fan');
  const started = next(b.socket, EVENTS.EMOTE);
  a.socket.emit(EVENTS.EMOTE, { type: 'dance' });
  assert.deepEqual(await started, { id: a.socket.id, type: 'dance' });

  const late = await player('Late');
  assert.equal(late.res.players.find((p) => p.id === a.socket.id).emote.type, 'dance');

  const stopped = next(b.socket, EVENTS.EMOTE);
  a.socket.emit(EVENTS.MOVE, { x: a.me.x + 0.3, y: a.me.y, z: a.me.z, ry: 0, anim: 'walk' });
  assert.deepEqual(await stopped, { id: a.socket.id, type: null });
});

test('chat: làm sạch, giới hạn độ dài, chống spam', async () => {
  const a = await player('Chatter');
  const got = next(a.socket, EVENTS.CHAT_MESSAGE);
  await request(a.socket, EVENTS.CHAT_SEND, { text: `  xin\n‮chào ${'🌴'.repeat(300)}` });
  const msg = await got;
  assert.ok(msg.text.startsWith('xin chào 🌴'));
  assert.equal(Array.from(msg.text).length, CHAT.MAX_LENGTH);

  assert.equal((await request(a.socket, EVENTS.CHAT_SEND, { text: '   ' })).ok, false);
  const results = [];
  for (let i = 0; i < 8; i += 1) results.push((await request(a.socket, EVENTS.CHAT_SEND, { text: `hi ${i}` })).ok);
  assert.ok(results.includes(false));
});

test('dữ liệu rác không làm sập server', async () => {
  const a = await player(null);
  assert.match(a.me.nickname, /^Khách \d{4}/);
  for (const junk of [undefined, null, 5, 'x', { x: 'NaN' }, { type: '__proto__' }]) {
    for (const event of [EVENTS.MOVE, EVENTS.EMOTE, EVENTS.CHAT_SEND, EVENTS.JOIN]) a.socket.emit(event, junk);
  }
  const b = await player('Still alive');
  assert.equal(b.res.ok, true);
});

test('đảo đầy thì mở đảo mới, rời hết thì dọn phòng', async () => {
  clients.splice(0).forEach((c) => c.close());
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(server.manager.rooms.size, 0);

  const crowd = [];
  for (let i = 0; i <= NET.ROOM_CAPACITY; i += 1) crowd.push(await player(`P${i}`));
  assert.equal(server.manager.rooms.size, 2);
  const status = await (await fetch(`${url}/api/status`)).json();
  assert.equal(status.online, NET.ROOM_CAPACITY + 1);
});

test('vùng đi được gồm đảo và cầu cảng', () => {
  assert.deepEqual(clampToWalkable(0, 40), { x: 0, z: 40 });
  const p = clampToWalkable(100, 0);
  assert.ok(Math.abs(Math.hypot(p.x, p.z) - WORLD.walkRadius) < 1e-9);
});
