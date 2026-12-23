// Đọc cấu hình từ biến môi trường. Giá trị mặc định chạy được ngay trên máy cá nhân.
import path from 'node:path';

const int = (value, fallback, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) => {
  const n = Number(value);
  return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
};

export function loadConfig(env = process.env, root = process.cwd()) {
  const data = (name) => path.resolve(root, env[name] || '');
  const dataDir = env.DATA_DIR ? path.resolve(root, env.DATA_DIR) : path.join(root, 'data');
  const adminToken = env.ADMIN_TOKEN ?? '';
  return {
    port: int(env.PORT, 3000, { min: 1, max: 65535 }),
    dbFile: env.DB_FILE ? data('DB_FILE') : path.join(dataDir, 'dao-chill.db'),
    legacyJson: path.join(dataDir, 'progress.json'),
    backupDir: env.BACKUP_DIR ? data('BACKUP_DIR') : path.join(dataDir, 'backups'),
    backupHours: int(env.BACKUP_HOURS, 6, { max: 24 * 30 }),   // 0 = tắt sao lưu định kỳ
    backupKeep: int(env.BACKUP_KEEP, 28, { min: 1, max: 1000 }),
    pruneDays: int(env.PRUNE_DAYS, 365),                        // Xóa hồ sơ không quay lại sau chừng này ngày; 0 = giữ mãi
    reportKeepDays: int(env.REPORT_KEEP_DAYS, 90),              // Giữ báo cáo đã xử lý chừng này ngày; 0 = giữ mãi
    auditKeepDays: int(env.AUDIT_KEEP_DAYS, 365),               // Giữ nhật ký quản trị và hình phạt đã hết hạn; 0 = giữ mãi
    requireConsent: env.REQUIRE_CONSENT !== '0',                // Bắt buộc đồng ý điều khoản + khai nhóm tuổi trước khi vào game
    adminToken: adminToken.length >= 16 ? adminToken : '',
    adminTokenTooShort: adminToken.length > 0 && adminToken.length < 16,
    trustProxy: int(env.TRUST_PROXY, 0, { max: 5 }),            // Số lớp proxy phía trước (Caddy/Nginx = 1)
    blocklistFile: env.BLOCKLIST_FILE ? data('BLOCKLIST_FILE') : null,
    logLevel: env.LOG_LEVEL || 'info',
    roomCapacity: int(env.ROOM_CAPACITY, 24, { min: 2, max: 60 }),
    maxRooms: int(env.MAX_ROOMS, 20, { min: 1, max: 200 }),
    maxConnectionsPerIp: int(env.MAX_CONN_PER_IP, 40, { min: 1, max: 1000 }),
    incomeAlert: int(env.INCOME_ALERT, 20_000, { min: 1 }),
  };
}
