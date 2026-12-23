import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { io as connect } from 'socket.io-client';
import { createGameServer } from '../server.js';
import { ProgressStore } from '../server/ProgressStore.js';
import { CHAT, EVENTS } from '../shared/config.js';
import { publicProfile } from '../shared/economy.js';

let server;
let url;
const clients = [];

before(async () => {
  server = createGameServer({});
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
const token = (c) => c.repeat(32);

async function player(nickname, secret) {
  const socket = connect(url, { transports: ['websocket'], forceNew: true });
  clients.push(socket);
  const heard = [];
  socket.on(EVENTS.DM_MESSAGE, (m) => heard.push(m));
  const blockedUpdates = [];
  socket.on(EVENTS.DM_BLOCKED, (m) => blockedUpdates.push(m.ids));
  const res = await ask(socket, EVENTS.JOIN, { nickname, token: token(secret) });
  return { socket, res, heard, blockedUpdates };
}

test('tin riêng chỉ tới đúng người nhận và không vào lịch sử chung', async () => {
  const a = await player('An', 'a');
  const b = await player('Bình', 'b');
  const c = await player('Chi', 'c');
  const everything = [];
  c.socket.onAny((event, data) => everything.push(JSON.stringify([event, data])));

  const sent = await ask(a.socket, EVENTS.DM_SEND, { to: b.socket.id, text: `  bí‮mật  ${'x'.repeat(300)}` });
  assert.equal(sent.ok, true);
  assert.equal(Array.from(sent.message.text).length, CHAT.MAX_LENGTH);
  assert.ok(sent.message.text.startsWith('bí mật'));
  await sleep(80);
  assert.equal(b.heard.length, 1);
  assert.equal(b.heard[0].from, a.socket.id);
  assert.equal(b.heard[0].nickname, 'An');
  assert.equal(a.heard.length, 0);
  assert.equal(c.heard.length, 0);
  assert.equal(everything.some((line) => line.includes('bí mật')), false);

  const late = await player('Dũng', 'd');
  assert.equal(JSON.stringify(late.res).includes('bí mật'), false);

  assert.equal((await ask(a.socket, EVENTS.DM_SEND, { to: a.socket.id, text: 'tôi' })).ok, false);
  assert.equal((await ask(a.socket, EVENTS.DM_SEND, { to: 'khong-co', text: 'alo' })).ok, false);
  assert.equal((await ask(a.socket, EVENTS.DM_SEND, { to: b.socket.id, text: '   ' })).ok, false);

  const burst = await Promise.all(Array.from({ length: 12 }, () => ask(a.socket, EVENTS.DM_SEND, { to: b.socket.id, text: 'spam' })));
  assert.ok(burst.some((r) => !r.ok && /nhanh/.test(r.error)));
  [a, b, c, late].forEach((p) => p.socket.disconnect());
});

test('chặn: không nhắn, không mời, không tặng được; vào lại vẫn bị chặn; bỏ chặn thì thôi', async () => {
  const a = await player('Én', 'e');
  const b = await player('Giang', 'f');
  const blocked = await ask(b.socket, EVENTS.DM_BLOCK, { id: a.socket.id, blocked: true });
  assert.deepEqual(blocked.ids, [a.socket.id]);

  const refused = await ask(a.socket, EVENTS.DM_SEND, { to: b.socket.id, text: 'alo' });
  assert.match(refused.error, /không nhận/);
  assert.match((await ask(a.socket, EVENTS.SOCIAL_ASK, { to: b.socket.id, type: 'hug' })).error, /không nhận/);
  assert.match((await ask(a.socket, EVENTS.GIFT, { to: b.socket.id, item: 'clam' })).error, /không nhận/);
  assert.match((await ask(b.socket, EVENTS.DM_SEND, { to: a.socket.id, text: 'alo' })).error, /Bỏ chặn/);
  await sleep(60);
  assert.equal(b.heard.length, 0);

  // Người bị chặn thoát ra vào lại với cùng chìa khóa
  a.socket.disconnect();
  await sleep(60);
  const back = await player('Tên Khác', 'e');
  await sleep(60);
  assert.deepEqual(b.blockedUpdates.at(-1), [back.socket.id]);
  assert.equal((await ask(back.socket, EVENTS.DM_SEND, { to: b.socket.id, text: 'alo' })).ok, false);

  // Người chặn vào lại cũng còn danh sách; danh sách không lộ ra ngoài
  b.socket.disconnect();
  await sleep(60);
  const again = await player('Giang', 'f');
  assert.deepEqual(again.res.blocked, [back.socket.id]);
  assert.equal('blocked' in again.res.profile, false);
  assert.deepEqual((await ask(again.socket, EVENTS.DM_BLOCK, { id: back.socket.id, blocked: false })).ids, []);
  assert.equal((await ask(back.socket, EVENTS.DM_SEND, { to: again.socket.id, text: 'chào' })).ok, true);
});

test('danh sách chặn được lưu cùng tiến trình', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'dao-'));
  const file = path.join(dir, 'p.db');
  const store = new ProgressStore(file);
  const profile = store.openProfile(token('1'));
  profile.blocked = ['0123456789abcdef', 'rác'];
  store.changed(profile);
  store.close();
  const reopened = new ProgressStore(file);
  const restored = reopened.openProfile(token('1'));
  assert.deepEqual(restored.blocked, ['0123456789abcdef']);
  assert.equal('blocked' in publicProfile(restored), false);
  reopened.close();
  rmSync(dir, { recursive: true, force: true });
});
