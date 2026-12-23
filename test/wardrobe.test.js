import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { io as connect } from 'socket.io-client';
import { createGameServer } from '../server.js';
import { EVENTS } from '../shared/config.js';
import {
  BOUTIQUE, buyWear, cleanOutfit, cleanOwned, DEFAULT_OUTFIT, equipWear, isNearBoutique, outfitOf, owns, SLOTS, WARDROBE,
} from '../shared/cosmetics.js';
import { createProfile } from '../shared/economy.js';
import { restoreProfile } from '../server/ProgressStore.js';
import { groundHeight } from '../shared/world.js';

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
const next = (socket, event) => new Promise((resolve) => socket.once(event, resolve));
const secret = (n) => String(n).padStart(32, 'b');

async function join(nickname, n, appearance) {
  const socket = connect(url, { transports: ['websocket'], forceNew: true });
  clients.push(socket);
  const res = await ask(socket, EVENTS.JOIN, { nickname, token: secret(n), appearance });
  const state = () => server.manager.getRoomOf(socket.id).players.get(socket.id);
  return { socket, res, state };
}
const teleport = (p, x, z) => Object.assign(p.state(), { x, z, y: groundHeight(x, z) });
const richProfile = () => Object.assign(createProfile('0123456789abcdef'), { coins: 5000 });

// ---------- Luật (không cần mạng) ----------
test('danh mục: mỗi ô có đúng một món miễn phí mặc định và mọi món có tên, biểu tượng, giá hợp lệ', () => {
  assert.deepEqual(SLOTS.map((s) => s.id), Object.keys(WARDROBE));
  for (const slot of Object.keys(WARDROBE)) {
    assert.equal(WARDROBE[slot][DEFAULT_OUTFIT[slot]].price, 0, `${slot} mặc định phải miễn phí`);
    for (const item of Object.values(WARDROBE[slot])) {
      assert.ok(item.name && item.icon);
      assert.ok(Number.isInteger(item.price) && item.price >= 0);
    }
  }
  assert.ok(BOUTIQUE.reach > 0 && isNearBoutique(BOUTIQUE.x, BOUTIQUE.z));
});

test('mua: trừ vỏ sò, sở hữu, không mua hai lần, không đủ tiền thì không đổi gì', () => {
  const p = richProfile();
  const price = WARDROBE.hat.straw.price;
  assert.deepEqual(buyWear(p, 'hat', 'straw'), { ok: true, slot: 'hat', id: 'straw', price });
  assert.equal(p.coins, 5000 - price);
  assert.ok(owns(p, 'hat', 'straw'));
  assert.equal(buyWear(p, 'hat', 'straw').ok, false);
  assert.equal(p.coins, 5000 - price);

  const poor = Object.assign(createProfile('x'), { coins: 10 });
  assert.equal(buyWear(poor, 'hat', 'crown').ok, false);
  assert.equal(poor.coins, 10);
  assert.deepEqual(poor.owned, []);
  for (const [slot, id] of [['hat', 'nope'], ['nope', 'x'], [null, null], ['__proto__', 'x'], ['hat', 'constructor']]) {
    assert.equal(buyWear(p, slot, id).ok, false, `${slot}/${id}`);
  }
});

test('mặc: chỉ mặc được đồ đã có, đồ miễn phí luôn mặc được', () => {
  const p = richProfile();
  assert.equal(equipWear(p, 'top', 'hoodie').ok, false);
  assert.equal(equipWear(p, 'top', 'tee').ok, true);
  buyWear(p, 'top', 'hoodie');
  assert.equal(equipWear(p, 'top', 'hoodie').ok, true);
  assert.equal(outfitOf(p).top, 'hoodie');
  assert.equal(equipWear(p, 'hat', 'none').ok, true);
  assert.equal(outfitOf(p).top, 'hoodie');
});

test('dữ liệu lưu bị sửa: bỏ đồ không có thật, đồ chưa mua và kiểu dữ liệu sai', () => {
  assert.deepEqual(cleanOwned(['hat:straw', 'hat:straw', 'hat:none', 'hack:1', 5, null, 'top:hoodie']), ['hat:straw', 'top:hoodie']);
  assert.deepEqual(cleanOwned('x'), []);
  const restored = restoreProfile({
    id: 'abc', coins: 5, owned: ['hat:crown', 'x:y'], outfit: { hat: 'crown', top: 'star', acc: '<img>', style: 5 },
  });
  assert.deepEqual(restored.owned, ['hat:crown']);
  assert.deepEqual(restored.outfit, { ...DEFAULT_OUTFIT, hat: 'crown' }); // Áo sao chưa mua nên bị bỏ
  assert.deepEqual(cleanOutfit(null, createProfile('z')), DEFAULT_OUTFIT);
});

// ---------- Qua mạng ----------
test('mua đồ phải đứng gần tiệm; mặc đồ thì ở đâu cũng được', async () => {
  const a = await join('KháchMua', 1);
  a.state().profile.coins = 500;
  teleport(a, 0, 0);
  const far = await ask(a.socket, EVENTS.WARDROBE_ACT, { action: 'buy', slot: 'hat', id: 'straw' });
  assert.equal(far.ok, false);
  assert.equal(a.state().profile.coins, 500);

  teleport(a, BOUTIQUE.x + 1, BOUTIQUE.z);
  const bought = await ask(a.socket, EVENTS.WARDROBE_ACT, { action: 'buy', slot: 'hat', id: 'straw' });
  assert.equal(bought.ok, true);
  assert.equal(bought.profile.coins, 500 - WARDROBE.hat.straw.price);
  assert.ok(bought.profile.owned.includes('hat:straw'));

  teleport(a, 0, 0);
  const worn = await ask(a.socket, EVENTS.WARDROBE_ACT, { action: 'equip', slot: 'hat', id: 'straw' });
  assert.equal(worn.ok, true);
  assert.equal(worn.appearance.hat, 'straw');
});

test('người khác thấy trang phục mới qua sự kiện, và vào đảo sau cũng thấy', async () => {
  const a = await join('NgườiMặc', 2, { hair: '#FF9EB5' });
  const watcher = await join('NgườiXem', 3);
  a.state().profile.coins = 1000;
  teleport(a, BOUTIQUE.x, BOUTIQUE.z);
  await ask(a.socket, EVENTS.WARDROBE_ACT, { action: 'buy', slot: 'acc', id: 'glasses' });
  const seen = next(watcher.socket, EVENTS.APPEARANCE);
  const res = await ask(a.socket, EVENTS.WARDROBE_ACT, { action: 'equip', slot: 'acc', id: 'glasses' });
  const event = await seen;
  assert.equal(event.id, a.socket.id);
  assert.equal(event.appearance.acc, 'glasses');
  assert.equal(event.appearance.hair, '#FF9EB5'); // Màu tóc giữ nguyên
  assert.equal(res.appearance.acc, 'glasses');

  a.socket.disconnect();
  await new Promise((r) => setTimeout(r, 50));
  const back = await join('NgườiMặc', 2, { hair: '#FF9EB5' });
  assert.equal(back.res.profile.outfit.acc, 'glasses');
  const me = back.res.players.find((p) => p.id === back.res.selfId);
  assert.equal(me.appearance.acc, 'glasses');
});

test('client không thể tự khai trang phục khi vào đảo hoặc mặc đồ chưa mua', async () => {
  const cheat = await join('KẻGian', 4, { hair: '#5C4033', hat: 'crown', top: 'star', style: 'long', wings: true });
  const me = cheat.res.players.find((p) => p.id === cheat.res.selfId);
  assert.equal(me.appearance.hat, 'none');
  assert.equal(me.appearance.top, 'tee');
  assert.equal(me.appearance.style, 'short');
  assert.equal('wings' in me.appearance, false);

  teleport(cheat, BOUTIQUE.x, BOUTIQUE.z);
  for (const payload of [
    { action: 'equip', slot: 'hat', id: 'crown' },
    { action: 'buy', slot: 'hat', id: 'crown' }, // Chỉ có 20 vỏ sò
    { action: 'buy', slot: '__proto__', id: 'x' },
    { action: 'sell', slot: 'hat', id: 'straw' },
    { action: 'equip', slot: 'hat', id: { $ne: 1 } },
    null,
  ]) {
    const r = await ask(cheat.socket, EVENTS.WARDROBE_ACT, payload);
    assert.equal(r.ok, false, JSON.stringify(payload));
  }
  assert.equal(cheat.state().profile.coins, 20);
  assert.equal(outfitOf(cheat.state().profile).hat, 'none');
});

test('đổi màu chỉ nhận màu trong bảng màu, giữ nguyên trang phục', async () => {
  const a = await join('NgườiNhuộm', 5, { hair: '#5C4033' });
  const ok = await ask(a.socket, EVENTS.WARDROBE_ACT, { action: 'colors', colors: { hair: '#FF9EB5', shirt: 'url(x)', pants: '#457B9D', extra: 1 } });
  assert.equal(ok.ok, true);
  assert.equal(ok.appearance.hair, '#FF9EB5');
  assert.notEqual(ok.appearance.shirt, 'url(x)');
  assert.equal(ok.appearance.top, 'tee');
  assert.equal('extra' in ok.appearance, false);
});

test('tốc độ thao tác bị giới hạn', async () => {
  const a = await join('NgườiNhanh', 6);
  const results = await Promise.all(Array.from({ length: 20 }, () => ask(a.socket, EVENTS.WARDROBE_ACT, { action: 'colors', colors: {} })));
  assert.ok(results.some((r) => r.ok === false && /Chậm/.test(r.error)));
});
