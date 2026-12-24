import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Server } from 'socket.io';
import { EVENTS } from './shared/config.js';
import { createAdmin } from './server/admin.js';
import { createAdminAuth, createAdminCore } from './server/adminCore.js';
import { snapshotFromEnv } from './server/CloudSnapshot.js';
import { GameDatabase } from './server/Database.js';
import { loadConfig } from './server/config.js';
import { createLogger, silentLogger } from './server/logger.js';
import { Metrics } from './server/Metrics.js';
import { Moderation } from './server/Moderation.js';
import { loadFilter } from './server/profanity.js';
import { ProgressStore } from './server/ProgressStore.js';
import { RoomManager } from './server/RoomManager.js';
import { registerSocketHandlers } from './server/socketHandlers.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const fromRoot = (...parts) => path.join(ROOT, ...parts);

/**
 * @param {object} [options]
 * @param {string|null} [options.dbFile] Tệp SQLite; bỏ trống thì chỉ giữ trong bộ nhớ.
 * @param {string|null} [options.legacyJson] Tệp tiến trình JSON của bản cũ cần chuyển sang cơ sở dữ liệu.
 * @param {string|null} [options.backupDir] Thư mục sao lưu; bỏ trống thì không sao lưu.
 * @param {object} [options.config] Cấu hình đọc từ môi trường (xem server/config.js).
 */
export function createGameServer({
  dbFile = null, legacyJson = null, backupDir = null, config = {}, logger = silentLogger, timing, rng, inviteMs, friendMs, cookScale, clock, filter, snapshot = null,
} = {}) {
  const settings = { trustProxy: 0, maxConnectionsPerIp: 40, adminToken: '', ...config };
  const app = express();
  const httpServer = createServer(app);
  const io = new Server(httpServer, {
    maxHttpBufferSize: 4096, // Gói tin của game rất nhỏ
    pingInterval: 10000,
    pingTimeout: 8000,
  });
  const metrics = new Metrics();
  const db = new GameDatabase(dbFile);
  const store = new ProgressStore(db, {
    legacyJson,
    pruneDays: settings.pruneDays,
    incomeAlert: settings.incomeAlert,
    onAnomaly: (info) => {
      metrics.count('income_alerts');
      db.audit('hệ thống', 'income_alert', info);
      logger.warn('income_alert', info);
    },
  });
  const mod = new Moderation(db, { filter: filter ?? loadFilter(settings.blocklistFile), metrics });
  const manager = new RoomManager({ capacity: settings.roomCapacity, maxRooms: settings.maxRooms });

  const backup = () => {
    if (!backupDir) return null;
    try {
      const file = db.backup(backupDir, { keep: settings.backupKeep ?? 28 });
      logger.info('backup', { file });
      metrics.count('backups');
      return file;
    } catch (error) {
      metrics.count('backup_errors');
      logger.error('backup_failed', error);
      return null;
    }
  };
  // Dọn dữ liệu quá hạn lưu giữ khi khởi động và mỗi ngày
  const purge = () => {
    try { mod.purge({ reportDays: settings.reportKeepDays ?? 0, sanctionDays: settings.auditKeepDays ?? 0, auditDays: settings.auditKeepDays ?? 0 }); } catch (error) { logger.error('purge_failed', error); }
  };
  purge();
  const purgeTimer = setInterval(purge, 86_400_000);
  purgeTimer.unref();
  const adminCore = createAdminCore({ db, mod, manager, io, store, metrics, backup });
  const adminAuth = createAdminAuth({ config: settings, mod, log: logger });
  const stopTicker = registerSocketHandlers(io, manager, { store, timing, rng, inviteMs, friendMs, cookScale, clock, mod, db, metrics, adminCore, adminAuth, log: logger, config: settings });
  let backupTimer = null;
  if (backupDir && settings.backupHours > 0) {
    backupTimer = setInterval(backup, settings.backupHours * 3_600_000);
    backupTimer.unref();
  }

  if (settings.trustProxy > 0) app.set('trust proxy', settings.trustProxy);
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'DENY' });
    next();
  });

  const admin = createAdmin({ config: settings, db, mod, manager, io, store, metrics, log: logger, backup, core: adminCore, auth: adminAuth });
  app.use('/admin/api', admin.api);
  app.get('/metrics', admin.metrics);

  app.use(express.static(fromRoot('public')));
  app.use('/shared', express.static(fromRoot('shared')));
  // Phục vụ Three.js từ node_modules, không phụ thuộc CDN.
  app.use('/vendor/three/build', express.static(fromRoot('node_modules', 'three', 'build')));
  app.use('/vendor/three/addons', express.static(fromRoot('node_modules', 'three', 'examples', 'jsm')));

  // Số người online, dùng cho màn hình Lobby.
  app.get('/api/status', (_req, res) => res.json(manager.stats()));
  // Dùng cho Docker/giám sát: trả 200 khi máy chủ và cơ sở dữ liệu còn sống.
  app.get('/healthz', (_req, res) => {
    try {
      db.get('SELECT 1 AS ok');
      res.json({ ok: true, uptime: Math.round((Date.now() - metrics.startedAt) / 1000), online: manager.stats().online, ...(snapshot ? { snapshot: snapshot.status() } : {}) });
    } catch (error) {
      logger.error('health_failed', error);
      res.status(503).json({ ok: false });
    }
  });

  // Chỉ hiện khi chưa có giao diện (Phần 2).
  app.get('/', (_req, res, next) => {
    if (existsSync(fromRoot('public', 'index.html'))) return next();
    res.type('text/plain; charset=utf-8').send('🏝️ Server đảo đang chạy. Giao diện sẽ có ở Phần 2.');
  });

  app.use((error, _req, res, _next) => { // eslint-disable-line no-unused-vars
    metrics.count('http_errors');
    logger.error('http_error', error);
    res.status(error.status === 400 || error.type?.startsWith('entity.') ? 400 : 500).json({ error: 'Yêu cầu không hợp lệ.' });
  });

  async function close({ notice } = {}) {
    clearInterval(backupTimer);
    clearInterval(purgeTimer);
    if (notice) io.emit(EVENTS.NOTICE, { text: notice });
    stopTicker();
    await new Promise((resolve) => io.close(() => resolve()));
    store.close(); // Sau khi mọi người đã ngắt kết nối
    backup();
    if (snapshot) { snapshot.stop(); await snapshot.push(db); } // Bản cuối lên đám mây trước khi tắt
    db.close();
  }

  return { app, httpServer, io, manager, store, db, mod, metrics, backup, close };
}

function lanAddresses() {
  return Object.values(networkInterfaces())
    .flat()
    .filter((net) => net && net.family === 'IPv4' && !net.internal)
    .map((net) => net.address);
}

// Chỉ tự khởi động khi chạy `node server.js` (test có thể import mà không mở cổng).
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const config = loadConfig(process.env, ROOT);
  const log = createLogger({ level: config.logLevel });
  // Nơi hosting xóa ổ đĩa mỗi lần khởi động (Render miễn phí): khôi phục dữ liệu từ bản sao lưu đám mây (xem deploy/HUONG-DAN-RENDER.md)
  let snapshot = null;
  try {
    snapshot = snapshotFromEnv(process.env, log);
    if (snapshot) await snapshot.restoreIfMissing(config.dbFile);
  } catch (error) {
    log.error('snapshot_boot_failed', error);
    console.error(error.message);
    process.exit(1); // Dừng hẳn để nơi hosting thử lại, không chạy với dữ liệu rỗng
  }
  const server = createGameServer({
    dbFile: config.dbFile, legacyJson: config.legacyJson, backupDir: config.backupDir, config, logger: log, snapshot,
  });
  if (snapshot) { snapshot.start(server.db); log.info('snapshot_enabled', { minutes: Number(process.env.SNAPSHOT_MINUTES) || 5 }); }
  if (config.adminTokenTooShort) log.warn('admin_disabled', { reason: 'ADMIN_TOKEN phải dài ít nhất 16 ký tự' });
  // Văn bản pháp lý còn chỗ trống [TÊN ĐƠN VỊ...] hoặc còn khung "BẢN NHÁP" thì cảnh báo to ngay khi khởi động
  const unfinished = ['terms', 'privacy'].filter((name) => {
    try { const html = readFileSync(path.join(ROOT, 'public', 'legal', `${name}.html`), 'utf8'); return html.includes('class="ph"') || html.includes('class="draft"'); } catch { return true; }
  });
  if (unfinished.length) log.warn('legal_unfinished', { files: unfinished.map((n) => `public/legal/${n}.html`), hint: 'Điền các chỗ [..] và xóa khung BẢN NHÁP sau khi luật sư đã duyệt' });
  if (!config.requireConsent) log.warn('consent_disabled', { hint: 'REQUIRE_CONSENT=0: không bắt buộc đồng ý điều khoản và khai nhóm tuổi' });
  server.backup(); // Một bản ngay khi khởi động, kể cả sau khi chuyển dữ liệu cũ

  server.httpServer.on('error', (err) => {
    console.error(err.code === 'EADDRINUSE' ? `Cổng ${config.port} đang bận. Thử: PORT=3001 npm start` : err);
    process.exit(1);
  });

  server.httpServer.listen(config.port, () => {
    log.info('listening', { port: config.port, db: config.dbFile, admin: Boolean(config.adminToken), trustProxy: config.trustProxy });
    console.log(`🏝️  Đảo đã mở:      http://localhost:${config.port}`);
    for (const ip of lanAddresses()) console.log(`📱 Cùng mạng Wi-Fi:  http://${ip}:${config.port}`);
    if (config.adminToken) console.log(`🛡️  Quản trị:        http://localhost:${config.port}/admin/`);
  });

  let stopping = false;
  const stop = async (reason, code = 0) => {
    if (stopping) return;
    stopping = true;
    log.info('stopping', { reason });
    const timer = setTimeout(() => process.exit(code || 1), snapshot ? 28_000 : 8000); // Không để treo vô hạn (còn chừa thời gian đẩy bản sao lưu đám mây)
    timer.unref();
    try {
      await server.close({ notice: 'Máy chủ sắp khởi động lại, hãy vào lại sau ít phút nhé!' });
    } catch (error) {
      log.error('stop_failed', error);
    }
    process.exit(code);
  };
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => stop(signal));
  process.on('uncaughtException', (error) => { log.error('uncaught_exception', error); stop('uncaughtException', 1); });
  process.on('unhandledRejection', (error) => { log.error('unhandled_rejection', error instanceof Error ? error : { error: String(error) }); });
}
