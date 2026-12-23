// Khôi phục cơ sở dữ liệu từ một bản sao lưu. Hãy DỪNG máy chủ trước khi chạy.
//   npm run restore -- data/backups/dao-chill-20261207-0300.db
// Bản hiện tại được giữ lại thành <tên>.before-restore để có thể quay lại.
import { copyFileSync, existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GameDatabase } from '../server/Database.js';
import { loadConfig } from '../server/config.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { dbFile } = loadConfig(process.env, root);
const source = process.argv[2] ? path.resolve(process.argv[2]) : null;

if (!source || !existsSync(source)) {
  console.error('Cách dùng: npm run restore -- <đường dẫn bản sao lưu .db>');
  process.exit(1);
}

// Kiểm tra bản sao lưu mở được và đúng cấu trúc trước khi thay thế bất cứ thứ gì
const probe = new GameDatabase(source);
const profiles = probe.get('SELECT COUNT(*) AS n FROM profiles').n;
probe.close();

if (existsSync(dbFile)) copyFileSync(dbFile, `${dbFile}.before-restore`);
for (const suffix of ['-wal', '-shm']) rmSync(`${dbFile}${suffix}`, { force: true });
copyFileSync(source, dbFile);
console.log(`Đã khôi phục ${profiles} hồ sơ từ ${source} vào ${dbFile}.`);
