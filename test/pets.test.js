// Thú cưng: luật nhận nuôi, lưu trữ, đồng bộ cho người khác, ngày đêm / thời tiết (thuần túy).
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { io as connect } from 'socket.io-client';
import { createGameServer } from '../server.js';
import { EVENTS } from '../shared/config.js';
import { createProfile, publicProfile } from '../shared/economy.js';
import { adoptPet, cleanPets, PETS, setActivePet } from '../shared/pets.js';
import { restoreProfile } from '../server/ProgressStore.js';
import { clockText, hash01, skyAt, SKY, weatherAt } from '../shared/sky.js';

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
const secret = (n) => String(n).padStart(32, 'd');
async function join(nickname, n) {
  const socket = connect(url, { transports: ['websocket'], forceNew: true });
  clients.push(socket);
  const res = await ask(socket, EVENTS.JOIN, { nickname, token: secret(n) });
  return { socket, res, state: () => server.manager.getRoomOf(socket.id).players.get(socket.id) };
}

test('nhận nuôi: trừ vỏ sò, tự cho đi cùng, không nhận nuôi hai lần, không đủ tiền thì từ chối', () => {
  const p = Object.assign(createProfile('0123456789abcdef'), { coins: 500 });
  assert.equal(adoptPet(p, 'khong_co').ok, false);
  assert.equal(adoptPet(p, 'turtle').ok, true);
  assert.equal(p.coins, 500 - PETS.turtle.price);
  assert.equal(p.pets.active, 'turtle');
  assert.equal(adoptPet(p, 'turtle').error, 'Bạn đã nuôi bé này rồi.');
  assert.match(adoptPet(p, 'dog').error, /Chưa đủ vỏ sò/);
  assert.equal(p.coins, 0);
});

test('chọn bé đi cùng: chỉ chọn được bé đã nuôi, null = cho nghỉ', () => {
  const p = Object.assign(createProfile('0123456789abcdef'), { coins: 2000 });
  adoptPet(p, 'cat'); adoptPet(p, 'duck');
  assert.equal(p.pets.active, 'duck');
  assert.equal(setActivePet(p, 'cat').ok, true);
  assert.equal(p.pets.active, 'cat');
  assert.equal(setActivePet(p, 'dog').ok, false);
  assert.equal(setActivePet(p, null).ok, true);
  assert.equal(p.pets.active, null);
});

test('dữ liệu lưu hỏng được làm sạch', () => {
  assert.deepEqual(cleanPets(null), { owned: [], active: null });
  assert.deepEqual(cleanPets({ owned: ['cat', 'cat', 'rong', 5], active: 'dog' }), { owned: ['cat'], active: null });
  const restored = restoreProfile({ id: 'abcdefabcdefabcd', pets: { owned: ['crab', 'x'], active: 'crab' } });
  assert.deepEqual(restored.pets, { owned: ['crab'], active: 'crab' });
  assert.deepEqual(publicProfile(restored).pets, { owned: ['crab'], active: 'crab' });
});

test('qua mạng: nhận nuôi trừ vỏ sò, người khác thấy thú cưng trong diện mạo', async () => {
  const a = await join('Mai', 1);
  const b = await join('Bình', 2);
  a.state().profile.coins = 1000;
  const seen = new Promise((resolve) => b.socket.on(EVENTS.APPEARANCE, (m) => resolve(m)));
  const res = await ask(a.socket, EVENTS.PET_ACT, { action: 'adopt', id: 'cat' });
  assert.equal(res.ok, true, res.error);
  assert.equal(res.profile.coins, 1000 - PETS.cat.price);
  assert.equal(res.appearance.pet, 'cat');
  const message = await seen;
  assert.equal(message.appearance.pet, 'cat');
  // Cho nghỉ
  const off = await ask(a.socket, EVENTS.PET_ACT, { action: 'set', id: null });
  assert.equal(off.appearance.pet, null);
  // Từ chối khi chưa nuôi / hành động lạ / client không tự đặt được pet qua appearance
  assert.equal((await ask(a.socket, EVENTS.PET_ACT, { action: 'set', id: 'dog' })).ok, false);
  assert.equal((await ask(a.socket, EVENTS.PET_ACT, { action: 'hack' })).ok, false);
  const c = await join('Chen', 3);
  const stranger = connect(url, { transports: ['websocket'], forceNew: true });
  clients.push(stranger);
  const sneaky = await ask(stranger, EVENTS.JOIN, { nickname: 'X', token: secret(9), appearance: { pet: 'dog' } });
  assert.equal(sneaky.players.find((p) => p.id === sneaky.selfId).appearance.pet ?? null, null);
  assert.equal(c.res.players.find((p) => p.id === c.res.selfId).appearance.pet ?? null, null);
});

test('giờ trên đảo: tuần hoàn, nội suy giữa hai mốc, mọi máy cùng kết quả', () => {
  const base = Date.UTC(2026, 11, 22, 0, 0, 0);
  const seen = new Set();
  for (let t = 0; t < SKY.dayMs; t += 5000) seen.add(skyAt(base + t).phase);
  assert.deepEqual([...seen].sort(), ['dawn', 'day', 'night', 'sunset']);
  const a = skyAt(base + 123456);
  assert.deepEqual(a, skyAt(base + 123456));
  assert.equal(skyAt(base).hour, ((base % SKY.dayMs) / SKY.dayMs) * 24);
  assert.ok(a.t >= 0 && a.t <= 1);
  assert.match(clockText(13.5), /^13:30$/);
});

test('thời tiết: có đủ quang / mây / mưa, đổi dần chứ không nhảy, cùng thời điểm cùng kết quả', () => {
  const base = Date.UTC(2026, 11, 22, 0, 0, 0);
  const kinds = new Set();
  let last = null;
  let maxJump = 0;
  for (let t = 0; t < 24 * 3600_000; t += 3000) {
    const w = weatherAt(base + t);
    kinds.add(w.kind);
    assert.ok(w.level >= 0 && w.level <= 1 && w.rain >= 0 && w.rain <= 1 && w.cloud >= 0 && w.cloud <= 1);
    if (last !== null) maxJump = Math.max(maxJump, Math.abs(w.level - last));
    last = w.level;
  }
  assert.deepEqual([...kinds].sort(), ['clear', 'cloudy', 'rain']);
  assert.ok(maxJump < 0.08, `chuyển cảnh quá gắt: ${maxJump}`);
  assert.ok(hash01(1) !== hash01(2));
  assert.equal(hash01(77), hash01(77));
});
