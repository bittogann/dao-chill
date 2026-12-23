// Tài khoản: đăng ký, đăng nhập, đăng xuất, đổi mật khẩu, khóa thử sai, xóa dữ liệu, bảo vệ hồ sơ.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { io as connect } from 'socket.io-client';
import { createGameServer } from '../server.js';
import { GameDatabase } from '../server/Database.js';
import { Accounts, FailureGuard, passwordProblem, usernameProblem } from '../server/Accounts.js';
import { publicIdOf } from '../server/ProgressStore.js';
import { EVENTS } from '../shared/config.js';
import { LEGAL } from '../shared/legal.js';

const dir = mkdtempSync(path.join(tmpdir(), 'dao-auth-'));
const clients = [];
let server;
let url;

before(async () => {
  server = createGameServer({ dbFile: path.join(dir, 'game.db'), friendMs: 50, config: { requireConsent: true, maxConnectionsPerIp: 80 } });
  server.httpServer.listen(0);
  await new Promise((r) => server.httpServer.once('listening', r));
  url = `http://127.0.0.1:${server.httpServer.address().port}`;
});
after(async () => {
  clients.forEach((c) => c.disconnect());
  await server.close();
  rmSync(dir, { recursive: true, force: true });
});

const token = (c) => c.charCodeAt(0).toString(16).padStart(2, '0').repeat(16);
const ask = (socket, event, data = {}) => socket.timeout(5000).emitWithAck(event, data);
const consent = { v: LEGAL.version, age: 'adult' };

function open() {
  const socket = connect(url, { transports: ['websocket'], forceNew: true });
  clients.push(socket);
  return socket;
}
const join = (socket, nickname, secret, extra = {}) => ask(socket, EVENTS.JOIN, { nickname, token: secret, consent, ...extra });

test('quy tắc tên đăng nhập và mật khẩu', () => {
  assert.equal(usernameProblem('mai_01'), null);
  assert.match(usernameProblem('ab'), /3–20/);
  assert.match(usernameProblem('Mai Linh'), /3–20/);
  assert.match(usernameProblem('_mai'), /3–20/);
  assert.equal(passwordProblem('kiwi-bien-xanh'), null);
  assert.match(passwordProblem('ngan'), /ít nhất/);
  assert.match(passwordProblem('12345678'), /dễ đoán/);
  assert.match(passwordProblem('aaaaaaaaaa'), /dễ đoán/);
  assert.match(passwordProblem('x'.repeat(65)), /tối đa/);
  assert.match(passwordProblem('mailinh99', 'mailinh99'), /trùng/);
});

test('đăng ký rồi chơi: tiến trình khách được giữ, mã khách cũ bị vô hiệu', async () => {
  const a = open();
  const first = await join(a, 'Mai', token('a'));
  assert.equal(first.ok, true);
  assert.equal(first.account, null);
  const coins = first.profile.coins;
  const reg = await ask(a, EVENTS.AUTH_REGISTER, { username: 'Mai_01', password: 'kiwi-bien-xanh', token: token('a') });
  assert.equal(reg.ok, true, reg.error);
  assert.equal(reg.username, 'mai_01');
  assert.match(reg.token, /^[a-f0-9]{32}$/);
  assert.notEqual(reg.token, token('a'));
  a.disconnect();

  // Vào lại bằng mã phiên mới: cùng hồ sơ, hiện tên tài khoản
  const b = open();
  const again = await join(b, 'Mai', reg.token);
  assert.equal(again.ok, true);
  assert.equal(again.account, 'mai_01');
  assert.equal(again.profile.id, first.profile.id);
  assert.equal(again.profile.coins, coins);
  b.disconnect();

  // Mã khách cũ không vào được hồ sơ này nữa
  const c = open();
  const old = await join(c, 'Kẻ lạ', token('a'));
  assert.equal(old.ok, false);
  assert.equal(old.needLogin, true);
  c.disconnect();
});

test('không dùng chung tên, không đăng ký hai lần, đăng ký từ sảnh khi chưa vào đảo', async () => {
  const s = open();
  const taken = await ask(s, EVENTS.AUTH_REGISTER, { username: 'MAI_01', password: 'mat-khau-khac-nhe', token: token('b') });
  assert.equal(taken.ok, false);
  assert.match(taken.error, /đã có người dùng/);
  await new Promise((r) => setTimeout(r, 5200)); // Hồi giới hạn tốc độ của kết nối
  const ok = await ask(s, EVENTS.AUTH_REGISTER, { username: 'bao.an', password: 'mat-khau-khac-nhe', token: token('b') });
  assert.equal(ok.ok, true, ok.error);
  const dup = await ask(s, EVENTS.AUTH_REGISTER, { username: 'bao.an2', password: 'mat-khau-khac-nhe', token: token('b') });
  assert.equal(dup.ok, false);
  assert.match(dup.error, /đã có tài khoản/);
  s.disconnect();
});

test('đăng nhập trên thiết bị khác: cùng nhân vật, đồng ý điều khoản được mang theo, sai mật khẩu bị từ chối', async () => {
  const s = open();
  const bad = await ask(s, EVENTS.AUTH_LOGIN, { username: 'mai_01', password: 'sai-mat-khau-roi' });
  assert.equal(bad.ok, false);
  assert.equal(bad.error, 'Sai tên đăng nhập hoặc mật khẩu.');
  const nobody = await ask(s, EVENTS.AUTH_LOGIN, { username: 'khong_co_ai', password: 'sai-mat-khau-roi' });
  assert.equal(nobody.error, bad.error); // Không lộ tên nào có tài khoản
  const good = await ask(s, EVENTS.AUTH_LOGIN, { username: ' Mai_01 ', password: 'kiwi-bien-xanh' });
  assert.equal(good.ok, true, good.error);
  assert.deepEqual(good.consent, consent);
  // Vào đảo không cần gửi đồng ý lại
  const t = open();
  const res = await ask(t, EVENTS.JOIN, { nickname: 'Mai máy 2', token: good.token });
  assert.equal(res.ok, true, res.error);
  assert.equal(res.account, 'mai_01');
  s.disconnect();
  t.disconnect();
});

test('đăng xuất thu hồi phiên của thiết bị đó', async () => {
  const s = open();
  const login = await ask(s, EVENTS.AUTH_LOGIN, { username: 'mai_01', password: 'kiwi-bien-xanh' });
  assert.equal((await ask(s, EVENTS.AUTH_LOGOUT, { token: login.token })).ok, true);
  const res = await join(open(), 'Mai', login.token);
  // Mã đã thu hồi giờ chỉ là một mã khách mới, không vào được hồ sơ của tài khoản
  assert.equal(res.ok, true);
  assert.equal(res.account, null);
  assert.notEqual(res.profile.id, publicIdOf(token('a')));
  s.disconnect();
});

test('đổi mật khẩu: kiểm tra mật khẩu cũ, đăng xuất thiết bị khác, giữ thiết bị này', async () => {
  const once = (event, data) => ask(open(), event, data); // Mỗi lệnh một kết nối: không vướng giới hạn tốc độ riêng của kết nối
  const one = await once(EVENTS.AUTH_LOGIN, { username: 'bao.an', password: 'mat-khau-khac-nhe' });
  const two = await once(EVENTS.AUTH_LOGIN, { username: 'bao.an', password: 'mat-khau-khac-nhe' });
  assert.equal(one.ok && two.ok, true, JSON.stringify([one, two]));
  const wrong = await once(EVENTS.AUTH_PASSWORD, { token: one.token, oldPassword: 'khong-dung-roi', newPassword: 'mat-khau-moi-xinh' });
  assert.equal(wrong.ok, false);
  const weak = await once(EVENTS.AUTH_PASSWORD, { token: one.token, oldPassword: 'mat-khau-khac-nhe', newPassword: '12345678' });
  assert.match(weak.error, /dễ đoán/);
  const changed = await once(EVENTS.AUTH_PASSWORD, { token: one.token, oldPassword: 'mat-khau-khac-nhe', newPassword: 'mat-khau-moi-xinh' });
  assert.equal(changed.ok, true, JSON.stringify(changed));
  assert.equal((await join(open(), 'A', one.token)).account, 'bao.an'); // Thiết bị đổi mật khẩu vẫn vào được
  assert.equal((await join(open(), 'B', two.token)).account, null);     // Thiết bị khác bị đăng xuất
  assert.equal((await once(EVENTS.AUTH_LOGIN, { username: 'bao.an', password: 'mat-khau-khac-nhe' })).ok, false);
  assert.equal((await once(EVENTS.AUTH_LOGIN, { username: "bao.an", password: "mat-khau-moi-xinh" })).ok, true);
});

test('khóa tạm khi thử sai nhiều lần, kể cả khi sau đó nhập đúng', () => {
  let now = 1_000_000;
  const guard = new FailureGuard({ max: 3, windowMs: 1000, now: () => now });
  for (let i = 0; i < 3; i += 1) guard.fail('u:mai');
  assert.equal(guard.blocked('u:mai'), true);
  assert.equal(guard.blocked('u:khac'), false);
  now += 1500;
  assert.equal(guard.blocked('u:mai'), false); // Hết hạn tự mở
  guard.fail('u:mai');
  guard.clear('u:mai');
  assert.equal(guard.blocked('u:mai'), false);
});

test('mật khẩu chỉ lưu dạng băm; xóa dữ liệu thì xóa luôn tài khoản và phiên', async () => {
  const db = server.store.db;
  const row = db.get("SELECT * FROM accounts WHERE name = 'bao.an'");
  assert.ok(row);
  assert.ok(!JSON.stringify(row).includes('mat-khau'));
  assert.equal(row.hash.length, 128);

  const direct = new Accounts(new GameDatabase(null));
  const reg = await direct.register({ token: token('z'), username: 'zed_zed', password: 'ngan-hang-vo-so' });
  assert.equal(reg.ok, true);
  assert.equal(direct.usernameOf(reg.profileId), 'zed_zed');
  direct.removeProfile(reg.profileId);
  assert.equal(direct.usernameOf(reg.profileId), null);
  assert.deepEqual(direct.idOf(reg.token), { id: publicIdOf(reg.token) }); // Phiên đã bị thu hồi: chỉ còn là mã khách thường
});

test('xóa dữ liệu qua socket xóa luôn tài khoản', async () => {
  const s = open();
  const login = await ask(s, EVENTS.AUTH_LOGIN, { username: 'bao.an', password: 'mat-khau-moi-xinh' });
  assert.equal(login.ok, true, login.error);
  const joined = await ask(s, EVENTS.JOIN, { nickname: 'An', token: login.token, consent });
  assert.equal(joined.account, 'bao.an');
  const exp = await ask(s, EVENTS.ACCOUNT_EXPORT, {});
  assert.equal(exp.data.account.username, 'bao.an');
  assert.ok(!JSON.stringify(exp.data).includes('hash'));
  assert.equal((await ask(s, EVENTS.ACCOUNT_DELETE, { confirm: 'XOA' })).ok, true);
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(server.store.db.get("SELECT 1 AS x FROM accounts WHERE name = 'bao.an'"), null);
  assert.equal(server.store.db.get('SELECT 1 AS x FROM links WHERE profile_id = ?', joined.profile.id), null);
  const t = open();
  assert.equal((await ask(t, EVENTS.AUTH_LOGIN, { username: 'bao.an', password: 'mat-khau-moi-xinh' })).ok, false);
  t.disconnect();
});

test('đăng nhập sai nhiều lần qua mạng thì bị khóa', async () => {
  const outcomes = [];
  for (let i = 0; i < 10; i += 1) {
    const s = open(); // Mỗi lần một kết nối để không vướng giới hạn tốc độ riêng của kết nối
    outcomes.push(await ask(s, EVENTS.AUTH_LOGIN, { username: 'ke_do_mat_khau', password: `sai-so-${i}-nhe-nhe` }));
    s.disconnect();
  }
  assert.equal(outcomes[0].error, 'Sai tên đăng nhập hoặc mật khẩu.');
  assert.match(outcomes.at(-1).error, /thử sai quá nhiều/);
  // Địa chỉ đã bị khóa: ngay cả tài khoản có thật cũng phải chờ
  const s = open();
  const real = await ask(s, EVENTS.AUTH_LOGIN, { username: 'mai_01', password: 'kiwi-bien-xanh' });
  assert.equal(real.ok, false);
  assert.match(real.error, /thử sai quá nhiều/);
  s.disconnect();
});

