// Kiểm tra trước khi mở game cho người khác chơi: node scripts/preflight.js [--public] [--env deploy/.env]
// --public: coi các điều còn thiếu về pháp lý là LỖI (mở cho công chúng). Không có: chỉ CẢNH BÁO (chơi thử với bạn bè).
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

export function parseEnv(text) {
  const env = {};
  for (const line of text.split('\n')) {
    const m = /^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && !line.trim().startsWith('#')) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  return env;
}

/** Trả về [{level:'ok'|'warn'|'error', text}]. */
export function check(env, { root = ROOT, publicLaunch = false } = {}) {
  const out = [];
  const add = (level, text) => out.push({ level, text });
  const legalLevel = publicLaunch ? 'error' : 'warn';

  const token = env.ADMIN_TOKEN ?? '';
  if (token.length >= 16) add('ok', 'ADMIN_TOKEN đủ dài (từ 16 ký tự).');
  else add('error', 'ADMIN_TOKEN thiếu hoặc ngắn hơn 16 ký tự. Tạo bằng: openssl rand -hex 24');
  if (token && /^(changeme|password|admin|1234)/i.test(token)) add('error', 'ADMIN_TOKEN quá dễ đoán.');

  const domain = env.DOMAIN ?? '';
  const cloud = Boolean(env.SNAPSHOT_REPO || env.SNAPSHOT_TOKEN || env.SNAPSHOT_KEY);
  if (cloud) {
    // Chạy trên nơi hosting tự cấp HTTPS (Render...): không cần DOMAIN, nhưng cần đủ bộ biến sao lưu
    if (/^[\w.-]+\/[\w.-]+$/.test(env.SNAPSHOT_REPO ?? '') && env.SNAPSHOT_TOKEN && (env.SNAPSHOT_KEY ?? '').length >= 16) add('ok', 'Sao lưu đám mây đủ cấu hình (SNAPSHOT_REPO, SNAPSHOT_TOKEN, SNAPSHOT_KEY).');
    else add('error', 'Sao lưu đám mây thiếu hoặc sai: cần SNAPSHOT_REPO (dạng chu/kho), SNAPSHOT_TOKEN, SNAPSHOT_KEY (từ 16 ký tự).');
  }
  if (!domain && cloud) add('ok', 'Không đặt DOMAIN: bỏ qua (nơi hosting tự cấp địa chỉ HTTPS).');
  else if (!domain) add('error', 'Chưa đặt DOMAIN (tên miền hoặc tên miễn phí trỏ về máy chủ).');
  else if (/example\.com$/.test(domain)) add('error', `DOMAIN vẫn là giá trị mẫu (${domain}).`);
  else add('ok', `DOMAIN: ${domain}`);

  if (env.REQUIRE_CONSENT === '0') add(legalLevel, 'REQUIRE_CONSENT=0: người chơi không phải đồng ý điều khoản. Chỉ nên dùng khi thử trên máy bạn.');
  else add('ok', 'Màn hình đồng ý điều khoản và khai nhóm tuổi đang bật.');

  let holes = 0;
  let drafts = 0;
  for (const name of ['terms', 'privacy']) {
    const file = join(root, 'public', 'legal', `${name}.html`);
    if (!existsSync(file)) { add('error', `Thiếu public/legal/${name}.html`); continue; }
    const html = readFileSync(file, 'utf8');
    holes += (html.match(/\[[A-ZĐÀ-Ỹ][^\]]*\]/g) || []).length;
    if (/class="draft"/.test(html)) drafts += 1;
  }
  if (holes) add(legalLevel, `Còn ${holes} chỗ trống [..] trong Điều khoản và Chính sách quyền riêng tư (tên đơn vị, email liên hệ, nhà cung cấp máy chủ...). Điền trước khi mời người khác.`);
  else add('ok', 'Hai trang pháp lý không còn chỗ trống.');
  if (drafts) add(legalLevel, 'Hai trang pháp lý vẫn còn khung "BẢN NHÁP", chưa có luật sư duyệt.');
  if (publicLaunch) add('warn', 'Mở cho công chúng/trẻ em: cần luật sư xem trước (giấy phép game, dữ liệu trẻ em, giới hạn thời gian chơi). Xem DEPLOY.md mục 4b.');
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const envFile = args.includes('--env') ? args[args.indexOf('--env') + 1] : join(ROOT, 'deploy', '.env');
  const fromFile = existsSync(envFile) ? parseEnv(readFileSync(envFile, 'utf8')) : {};
  const env = { ...fromFile, ...Object.fromEntries(Object.entries(process.env).filter(([k]) => k in fromFile || ['ADMIN_TOKEN', 'DOMAIN', 'REQUIRE_CONSENT', 'SNAPSHOT_REPO', 'SNAPSHOT_TOKEN', 'SNAPSHOT_KEY'].includes(k))) };
  if (!existsSync(envFile)) console.log(`(Chưa có ${envFile}: kiểm tra theo biến môi trường hiện tại)\n`);
  const results = check(env, { publicLaunch: args.includes('--public') });
  const mark = { ok: 'OK      ', warn: 'CẢNH BÁO', error: 'LỖI     ' };
  for (const r of results) console.log(`${mark[r.level]} ${r.text}`);
  const errors = results.filter((r) => r.level === 'error').length;
  console.log(errors ? `\n${errors} lỗi cần sửa trước khi mở.` : '\nKhông có lỗi chặn. Xem các cảnh báo ở trên.');
  process.exit(errors ? 1 : 0);
}
