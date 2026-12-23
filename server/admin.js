// Công cụ quản trị qua HTTP, bảo vệ bằng ADMIN_TOKEN (gửi trong tiêu đề Authorization: Bearer ...).
// Không đặt ADMIN_TOKEN (hoặc ngắn hơn 16 ký tự) thì toàn bộ /admin/api và /metrics bị tắt.
import express from 'express';
import { createAdminAuth, createAdminCore } from './adminCore.js';

const BY = 'quản trị';

export function createAdmin({ config, db, mod, manager, io, store, metrics, log, backup, core = createAdminCore({ db, mod, manager, io, store, metrics, backup }), auth = createAdminAuth({ config, mod, log }) }) {
  const router = express.Router();

  function authenticate(req, res, next) {
    const given = /^Bearer (.+)$/.exec(req.get('authorization') ?? '')?.[1] ?? '';
    const result = auth.check(given, req.ip);
    if (!result.ok) return res.status(result.status).json({ error: result.error });
    res.set('Cache-Control', 'no-store');
    return next();
  }
  const send = (res, result) => {
    const { status, ...rest } = result;
    res.status(status ?? 200).json(rest);
  };

  router.get('/players', (_req, res) => res.json(core.players().map(({ profile, nickname, room, ip, muted }) => ({ profile, nickname, room, ip, muted }))));
  router.get('/reports', (req, res) => res.json(core.reports(req.query.status)));
  router.post('/reports/:id/resolve', (req, res) => {
    const result = core.resolve(req.params.id, req.body?.status, BY);
    res.status(result.ok ? 200 : 404).json(result);
  });
  router.get('/sanctions', (_req, res) => res.json(core.sanctions()));
  router.get('/audit', (_req, res) => res.json(core.audit()));
  router.get('/stats', (_req, res) => res.json(core.stats()));
  router.post('/mute', (req, res) => send(res, core.mute(req.body ?? {}, BY)));
  router.post('/kick', (req, res) => send(res, core.kick(req.body ?? {}, BY)));
  router.post('/ban', (req, res) => send(res, core.ban(req.body ?? {}, BY)));
  router.post('/unsanction', (req, res) => send(res, core.unsanction(req.body?.id, BY)));
  router.post('/notice', (req, res) => send(res, core.notice(req.body?.text, BY)));
  router.post('/backup', (_req, res) => res.json(core.backup()));

  const guarded = express.Router();
  guarded.use(authenticate, express.json({ limit: '4kb' }), router);
  const metricsHandler = [authenticate, (_req, res) => {
    const stats = manager.stats();
    res.type('text/plain; version=0.0.4').send(metrics.render({ online: stats.online, rooms: stats.rooms.length }));
  }];
  return { api: guarded, metrics: metricsHandler };
}
