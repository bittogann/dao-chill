// Lớp mạng: nhận sự kiện, kiểm tra, cập nhật RoomManager, phát lại cho phòng.
import { EVENTS, NET } from '../shared/config.js';
import { lookOf } from '../shared/cosmetics.js';
import { createActivityHandlers } from './activityHandlers.js';
import { createFriendHandlers, createFriendHub } from './friendHandlers.js';
import { announceArrival, blockedIn, createDmHandlers } from './dmHandlers.js';
import { createInteractionHandlers, tickBall } from './interactionHandlers.js';
import { RateLimiter } from './rateLimiter.js';
import { createReportHandlers } from './reportHandlers.js';
import { createAdminHandlers, looksOfficial } from './adminHandlers.js';
import { applyConsent, consentGate, createLegalHandlers } from './legalHandlers.js';
import { canPublicChat } from '../shared/legal.js';
import { createAuthHandlers, createAuthShared } from './authHandlers.js';
import { createPetHandlers } from './petHandlers.js';
import { createGameHandlers } from './gameHandlers.js';
import { createWardrobeHandlers } from './wardrobeHandlers.js';
import { createDailyHandlers } from './dailyHandlers.js';
import { createBookHandlers } from './bookHandlers.js';
import { createHomeHandlers, dismissGuests, homeEntry } from './homeHandlers.js';
import { ownerOfHomeRoom } from '../shared/home.js';
import { dailyStatus } from '../shared/streak.js';
import { publicProfile } from '../shared/economy.js';
import { silentLogger } from './logger.js';
import { isValidEmote, parseMove, sanitizeAppearance, sanitizeChat, sanitizeNickname } from './validation.js';

const reply = (ack, data) => { if (typeof ack === 'function') ack(data); };

const REJECT_LIMIT = 40;      // Số lần bị sửa vị trí trong REJECT_WINDOW thì coi là dịch chuyển giả
const REJECT_WINDOW = 10_000;
const FLOOD_BURST = 240;      // Gói tin mỗi kết nối: dồn tối đa và hồi mỗi giây
const FLOOD_RATE = 100;
const FLOOD_DROPS = 400;      // Số gói bị bỏ trong 10 giây thì ngắt kết nối

/** Địa chỉ người dùng, có tính tới proxy phía trước (Caddy/Nginx) khi được cấu hình. */
export function clientIp(socket, trustProxy = 0) {
  const forwarded = String(socket.handshake.headers['x-forwarded-for'] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (trustProxy > 0 && forwarded.length) return forwarded[Math.max(0, forwarded.length - trustProxy)];
  return socket.handshake.address;
}

export function kick(io, socketId, message) {
  const target = io.sockets.sockets.get(socketId);
  if (!target) return false;
  target.emit(EVENTS.KICKED, { message });
  target.disconnect(true);
  return true;
}

export function registerSocketHandlers(io, manager, options) {
  const { mod, metrics, config } = options;
  const log = options.log ?? silentLogger;
  const perIp = new Map();
  const hub = createFriendHub(io, manager, options.store, { offlineDelayMs: options.friendMs });

  // Giới hạn số kết nối đồng thời từ một địa chỉ
  io.use((socket, next) => {
    const ip = clientIp(socket, config?.trustProxy);
    const limit = config?.maxConnectionsPerIp ?? 40;
    if ((perIp.get(ip) ?? 0) >= limit) { metrics?.count('connections_refused'); return next(new Error('Quá nhiều kết nối từ địa chỉ của bạn.')); }
    perIp.set(ip, (perIp.get(ip) ?? 0) + 1);
    socket.data.ip = ip;
    socket.once('disconnect', () => {
      const left = (perIp.get(ip) ?? 1) - 1;
      if (left <= 0) perIp.delete(ip); else perIp.set(ip, left);
    });
    return next();
  });

  function leaveCurrentRoom(socket, activities, interactions, friends) {
    // Chủ nhà rời đi thì khách cũng phải ra ngoài
    const current = manager.getRoomOf(socket.id);
    if (current?.kind === 'home' && current.players.get(socket.id)?.profile?.id === current.ownerId) dismissGuests(io, current, 'Chủ nhà đã rời đi.');
    friends.leave();
    interactions.leave();
    activities.leave();
    const room = manager.leave(socket.id);
    if (!room) return;
    socket.leave(room.id);
    io.to(room.id).emit(EVENTS.LEFT, { id: socket.id, online: room.size });
  }

  const authShared = createAuthShared();

  io.on('connection', (socket) => {
    metrics?.count('connections');
    // Một lỗi trong một sự kiện không được làm sập cả máy chủ
    const rawOn = socket.on.bind(socket);
    socket.on = (event, listener) => rawOn(event, (...args) => {
      try {
        const result = listener(...args);
        if (result?.catch) result.catch((error) => { metrics?.count('handler_errors'); log.error('handler_error', { event, ...errorFields(error) }); });
      } catch (error) {
        metrics?.count('handler_errors');
        log.error('handler_error', { event, ...errorFields(error) });
      }
    });

    // Chống tràn gói tin
    const flood = new RateLimiter(FLOOD_BURST, FLOOD_RATE);
    let drops = 0;
    let dropsSince = Date.now();
    socket.use((_packet, next) => {
      if (flood.tryTake()) return next();
      if (Date.now() - dropsSince > 10_000) { drops = 0; dropsSince = Date.now(); }
      drops += 1;
      if (drops > FLOOD_DROPS) {
        metrics?.count('kicked_flood');
        log.warn('flood_kick', { ip: mod?.ipHash(socket.data.ip) });
        kick(io, socket.id, 'Bạn gửi dữ liệu quá nhanh nên đã bị ngắt kết nối.');
      }
      return undefined;
    });

    const activities = createActivityHandlers(io, socket, { manager, ...options });
    const interactions = createInteractionHandlers(io, socket, { manager, ...options });
    createDmHandlers(io, socket, { manager, ...options });
    createReportHandlers(io, socket, { manager, ...options });
    createWardrobeHandlers(io, socket, { manager, ...options });
    createPetHandlers(io, socket, { manager, ...options });
    createGameHandlers(io, socket, { manager, ...options });
    createDailyHandlers(io, socket, { manager, ...options });
    createBookHandlers(io, socket, { manager, ...options });
    createHomeHandlers(io, socket, { manager, ...options });
    createAdminHandlers(io, socket, { manager, ...options });
    createLegalHandlers(io, socket, { manager, ...options });
    createAuthHandlers(io, socket, { manager, ...options, authShared });
    const friends = createFriendHandlers(io, socket, { manager, hub, ...options });
    const limits = {
      join: new RateLimiter(5, 0.5),
      move: new RateLimiter(60, 25),
      emote: new RateLimiter(5, 2),
      chat: new RateLimiter(4, 0.8),
    };
    let rejects = [];

    socket.on(EVENTS.JOIN, (payload, ack) => {
      if (!limits.join.tryTake()) return reply(ack, { ok: false, error: 'Bạn thao tác nhanh quá, chờ chút nhé!' });

      const token = typeof payload?.token === 'string' ? payload.token : '';
      const who = options.store.accounts.idOf(token);
      if (who?.locked) return reply(ack, { ok: false, needLogin: true, error: 'Nhân vật này đã có tài khoản. Hãy đăng nhập để tiếp tục.' });
      const ipHash = mod?.ipHash(socket.data.ip);
      const banned = mod?.active('ban', { profile: who?.id ?? null, ip: ipHash });
      if (banned) {
        metrics?.count('join_refused_banned');
        return reply(ack, { ok: false, banned: true, error: mod.describe(banned) });
      }

      const gate = consentGate({ store: options.store, config, token, payload });
      if (!gate.ok) { metrics?.count('join_refused_consent'); return reply(ack, gate); }

      const nickname = sanitizeNickname(payload?.nickname);
      const safeName = mod?.filter.isBad(nickname) || (looksOfficial(nickname) && !socket.data.admin) ? `Khách ${Math.floor(1000 + Math.random() * 9000)}` : nickname;
      // Vào nhà riêng: kiểm tra trước, bị từ chối thì vẫn ở lại đảo hiện tại
      let home = null;
      if (typeof payload?.roomId === 'string' && ownerOfHomeRoom(payload.roomId)) {
        const entry = homeEntry({ manager, store: options.store, roomId: payload.roomId, visitorId: who?.id ?? null, nickname: safeName, admin: Boolean(socket.data.admin) });
        if (!entry.ok) return reply(ack, entry);
        if (entry.audit) mod?.db.audit(`quản trị: ${safeName}`.slice(0, 40), 'admin_visit_home', { room: payload.roomId });
        home = entry.home;
      }
      leaveCurrentRoom(socket, activities, interactions, friends);
      const result = manager.join(
        socket.id,
        {
          nickname: safeName,
          appearance: sanitizeAppearance(payload?.appearance),
        },
        payload?.roomId,
        home,
      );
      if (!result) return reply(ack, { ok: false, error: 'Các đảo đều đã đầy, thử lại sau nhé!' });

      const { room, player } = result;
      socket.join(room.id);
      options.store.accounts.touch(token);
      const progress = activities.join(room, payload?.token);
      player.appearance = { ...player.appearance, ...lookOf(player.profile) }; // Trang phục lấy từ hồ sơ, không tin client
      applyConsent(player.profile, gate.grant, options.store);
      progress.profile = publicProfile(player.profile);
      player.ip = ipHash;
      player.admin = Boolean(socket.data.admin);
      player.mute = mod?.active('mute', { profile: player.profile.id }) ?? null;
      metrics?.count('joins');
      reply(ack, {
        ok: true,
        ...progress,
        daily: dailyStatus(player.profile, (options.clock ?? Date.now)()),
        account: options.store.accounts.usernameOf(player.profile.id),
        selfId: socket.id,
        room: room.info(),
        players: room.serializeAll(), // Bao gồm cả chính mình
        chat: room.chatHistory,
        blocked: blockedIn(room, player),
        notice: player.mute ? mod.describe(player.mute) : null,
      });
      socket.to(room.id).emit(EVENTS.JOINED, { player: room.serialize(player), online: room.size });
      announceArrival(io, room, player);
      friends.joined();
      return undefined;
    });

    socket.on(EVENTS.LEAVE, () => leaveCurrentRoom(socket, activities, interactions, friends));

    socket.on(EVENTS.MOVE, (payload) => {
      const room = manager.getRoomOf(socket.id);
      if (!room || !limits.move.tryTake()) return;
      const move = parseMove(payload);
      if (!move) return;

      const result = room.applyMove(socket.id, move);
      if (!result) return;
      if (!result.accepted) {
        const p = room.players.get(socket.id);
        socket.emit(EVENTS.CORRECT, { x: p.x, y: p.y, z: p.z });
        const now = Date.now();
        rejects = rejects.filter((t) => now - t < REJECT_WINDOW);
        rejects.push(now);
        if (rejects.length >= REJECT_LIMIT) {
          metrics?.count('kicked_speed');
          mod?.db.audit('hệ thống', 'speed_kick', { profile: p.profile?.id, name: p.nickname });
          log.warn('speed_kick', { profile: p.profile?.id });
          kick(io, socket.id, 'Vị trí của bạn không hợp lệ (di chuyển quá nhanh), bạn đã bị ngắt kết nối. Hãy vào lại nhé.');
        }
        return;
      }
      activities.moved(room.players.get(socket.id));
      if (result.emoteCleared) io.to(room.id).emit(EVENTS.EMOTE, { id: socket.id, type: null });
    });

    // payload: { type: 'wave' | 'dance' | 'sit' | 'heart' | null }
    socket.on(EVENTS.EMOTE, (payload) => {
      const room = manager.getRoomOf(socket.id);
      if (!room) return;
      const type = payload?.type ?? null;
      if (type !== null && !isValidEmote(type)) return;
      if (!limits.emote.tryTake()) return;
      if (type && type !== 'heart') activities.cancelFishing();
      room.setEmote(socket.id, type);
      io.to(room.id).emit(EVENTS.EMOTE, { id: socket.id, type });
    });

    socket.on(EVENTS.CHAT_SEND, (payload, ack) => {
      const room = manager.getRoomOf(socket.id);
      const player = room?.players.get(socket.id);
      if (!player?.profile) return reply(ack, { ok: false, error: 'Bạn chưa vào đảo.' });
      if (!canPublicChat(player.profile.consent?.age)) return reply(ack, { ok: false, error: 'Chat chung đang tắt ở chế độ an toàn cho bạn dưới 13 tuổi. Bạn vẫn dùng được biểu cảm và chơi cùng mọi người.' });
      const text = sanitizeChat(payload?.text);
      if (!text) return reply(ack, { ok: false, error: 'Tin nhắn trống.' });
      if (!limits.chat.tryTake()) return reply(ack, { ok: false, error: 'Bạn chat nhanh quá, chậm lại chút nhé!' });
      const spoken = mod ? mod.speak(player, text) : { ok: true, text, filtered: false, notice: null };
      if (!spoken.ok) return reply(ack, spoken);

      const message = room.addMessage(socket.id, spoken.text);
      metrics?.count('chat_messages');
      io.to(room.id).emit(EVENTS.CHAT_MESSAGE, message);
      return reply(ack, { ok: true, filtered: spoken.filtered, notice: spoken.notice });
    });

    socket.on('disconnect', () => leaveCurrentRoom(socket, activities, interactions, friends));
  });

  // Vòng lặp đồng bộ: gom thay đổi và phát theo nhịp cố định.
  const ticker = setInterval(() => {
    for (const room of manager.rooms.values()) {
      try {
        const players = room.takeSnapshot();
        if (players.length) io.to(room.id).emit(EVENTS.SNAPSHOT, { t: Date.now(), players });
        tickBall(io, room, 1 / NET.TICK_RATE);
      } catch (error) {
        metrics?.count('tick_errors');
        log.error('tick_error', { room: room.id, ...errorFields(error) });
      }
    }
  }, 1000 / NET.TICK_RATE);

  return () => clearInterval(ticker);
}

function errorFields(error) {
  return { error: String(error?.message ?? error).slice(0, 300), stack: String(error?.stack ?? '').split('\n').slice(0, 5).join(' | ') };
}
