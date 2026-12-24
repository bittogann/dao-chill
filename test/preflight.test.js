import test from 'node:test';
import assert from 'node:assert/strict';
import { check, parseEnv } from '../scripts/preflight.js';

const levels = (env, opts) => check(env, opts).map((r) => r.level);

test('preflight: thiếu ADMIN_TOKEN và DOMAIN mẫu là lỗi', () => {
  assert.ok(levels({}).includes('error'));
  const r = check({ ADMIN_TOKEN: 'a'.repeat(24), DOMAIN: 'daochill.example.com' });
  assert.ok(r.some((x) => x.level === 'error' && /DOMAIN/.test(x.text)));
});

test('preflight: cấu hình đủ thì không có lỗi khi chơi thử, nhưng còn cảnh báo pháp lý', () => {
  const r = check({ ADMIN_TOKEN: 'x'.repeat(32), DOMAIN: 'daochill.duckdns.org' });
  assert.equal(r.filter((x) => x.level === 'error').length, 0);
  assert.ok(r.some((x) => x.level === 'warn' && /chỗ trống/.test(x.text)));
});

test('preflight --public: chỗ trống pháp lý trở thành lỗi', () => {
  const r = check({ ADMIN_TOKEN: 'x'.repeat(32), DOMAIN: 'daochill.duckdns.org' }, { publicLaunch: true });
  assert.ok(r.some((x) => x.level === 'error' && /chỗ trống/.test(x.text)));
});

test('preflight: REQUIRE_CONSENT=0 bị cảnh báo; parseEnv bỏ qua chú thích', () => {
  assert.ok(check({ ADMIN_TOKEN: 'x'.repeat(32), DOMAIN: 'a.b.c', REQUIRE_CONSENT: '0' }).some((x) => /REQUIRE_CONSENT/.test(x.text)));
  assert.deepEqual(parseEnv('# ghi chú\nDOMAIN=a.b\nADMIN_TOKEN="tok"\n'), { DOMAIN: 'a.b', ADMIN_TOKEN: 'tok' });
});

test('chạy trên Render: không cần DOMAIN nhưng phải đủ bộ SNAPSHOT_*', () => {
  const base = { ADMIN_TOKEN: 'a'.repeat(20), REQUIRE_CONSENT: '1' };
  const good = check({ ...base, SNAPSHOT_REPO: 'o/r', SNAPSHOT_TOKEN: 't', SNAPSHOT_KEY: 'k'.repeat(20) }, {});
  assert.ok(!good.some((r) => r.level === 'error'), JSON.stringify(good.filter((r) => r.level === 'error')));
  const bad = check({ ...base, SNAPSHOT_REPO: 'o/r', SNAPSHOT_TOKEN: 't', SNAPSHOT_KEY: 'ngan' }, {});
  assert.ok(bad.some((r) => r.level === 'error' && /SNAPSHOT/.test(r.text)));
});
