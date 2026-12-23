// Nhà riêng: kiểm tra ai được vào, và các hành động của chủ nhà (mua đồ, đặt, cất, khóa cửa).
import { EVENTS } from '../shared/config.js';
import { publicProfile } from '../shared/economy.js';
import {
  ACCESS, buyFurniture, FURNITURE, HOME, ownerOfHomeRoom, pickupFurniture, placeFurniture, spotAhead,
} from '../shared/home.js';
import { RateLimiter } from './rateLimiter.js';

const reply = (ack, data) => { if (typeof ack === 'function') ack(data); };
const fail = (error) => ({ ok: false, error });
const SLACK = 0.8;

/**
 * Kiểm tra trước khi vào một nhà. Từ chối thì người chơi vẫn ở lại chỗ cũ (stay).
 * Chủ nhà luôn vào được nhà mình; người khác chỉ vào khi chủ nhà đang ở nhà, là bạn của chủ nhà và cửa không khóa.
 */
export function homeEntry({ manager, store, roomId, visitorId, nickname, admin = false }) {
  const ownerId = ownerOfHomeRoom(roomId);
  const refuse = (error) => ({ ok: false, stay: true, error });
  if (!ownerId || !visitorId) return refuse('Không vào được nhà này.');
  if (visitorId === ownerId) {
    const profile = store.profileById(ownerId);
    if (!profile) return refuse('Chưa tìm thấy hồ sơ của bạn, hãy vào đảo trước nhé.');
    return { ok: true, home: { ownerName: nickname, items: profile.home.items } };
  }
  const room = manager.rooms.get(roomId);
  const owner = room?.kind === 'home' ? room.owner() : null;
  if (!owner) return refuse('Chủ nhà đang không ở nhà.');
  if (admin) return room.isFull ? refuse('Nhà đã đầy, thử lại sau nhé.') : { ok: true, home: null, audit: true }; // Quản trị viên xem được mọi nhà đang mở (có ghi nhật ký)
  const { profile } = owner;
  if (profile.blocked.includes(visitorId) || store.profileById(visitorId)?.blocked.includes(ownerId)) return refuse('Bạn chưa vào được nhà này.');
  if (!profile.friends.some((f) => f.id === visitorId)) return refuse('Chỉ bạn bè của chủ nhà mới vào được.');
  if (profile.home.access === 'closed') return refuse('Chủ nhà đang khóa cửa.');
  if (room.isFull) return refuse('Nhà đã đầy, thử lại sau nhé.');
  return { ok: true, home: null };
}

/** Mời tất cả khách ra đảo công cộng (chủ rời đi hoặc khóa cửa). */
export function dismissGuests(io, room, message) {
  if (room.kind !== 'home') return;
  for (const player of room.players.values()) {
    if (player.profile?.id !== room.ownerId) io.to(player.id).emit(EVENTS.HOME_KICK, { message });
  }
}

export function createHomeHandlers(io, socket, { manager, store }) {
  const limiter = new RateLimiter(10, 4);

  socket.on(EVENTS.HOME_ACT, (payload, ack) => {
    const room = manager.getRoomOf(socket.id);
    const player = room?.players.get(socket.id);
    const profile = player?.profile;
    if (!profile) return reply(ack, fail('Bạn chưa vào đảo.'));
    if (!limiter.tryTake()) return reply(ack, fail('Chậm lại một chút nhé!'));
    const { action, id, index, access } = payload && typeof payload === 'object' ? payload : {};
    const atHome = room.kind === 'home' && room.ownerId === profile.id;
    const send = (result) => reply(ack, { ...result, profile: publicProfile(profile) });
    const commit = (extra = {}) => {
      store.changed(profile);
      io.to(`wallet:${profile.id}`).emit(EVENTS.PROFILE, { profile: publicProfile(profile) });
      return extra;
    };
    const broadcast = () => {
      room.world.home.items = profile.home.items;
      io.to(room.id).emit(EVENTS.HOME_STATE, { items: profile.home.items });
    };

    if (action === 'buy') {
      // Mua ở đâu cũng được (không cần ra tiệm), kho đồ nằm trong hồ sơ
      const result = buyFurniture(profile, id);
      if (result.ok) commit();
      return send(result.ok ? { ...result, message: `Đã mua ${FURNITURE[id].icon} ${FURNITURE[id].name}. Về nhà để đặt nhé!` } : result);
    }
    if (!atHome) return send(fail('Chỉ chủ nhà mới trang trí được, hãy về nhà của bạn nhé.'));

    if (action === 'place') {
      const spot = spotAhead(player);
      const result = placeFurniture(profile, id, spot.x, spot.z, player.ry);
      if (!result.ok) return send(result);
      commit();
      broadcast();
      return send({ ...result, message: `Đã đặt ${FURNITURE[id].icon} ${FURNITURE[id].name}.` });
    }
    if (action === 'pickup') {
      const item = Number.isInteger(index) ? profile.home.items[index] : null;
      if (!item || Math.hypot(item.x - player.x, item.z - player.z) > HOME.pickupReach + SLACK) return send(fail('Lại gần món đồ hơn để cất nhé.'));
      const result = pickupFurniture(profile, index);
      if (!result.ok) return send(result);
      commit();
      broadcast();
      return send({ ...result, message: `Đã cất ${FURNITURE[result.id].icon} ${FURNITURE[result.id].name} vào kho.` });
    }
    if (action === 'access') {
      if (!ACCESS.includes(access)) return send(fail('Lựa chọn không hợp lệ.'));
      profile.home.access = access;
      commit();
      if (access === 'closed') dismissGuests(io, room, 'Chủ nhà vừa khóa cửa.');
      return send({ ok: true, message: access === 'closed' ? 'Đã khóa cửa, khách được mời ra ngoài.' : 'Đã mở cửa cho bạn bè.' });
    }
    return send(fail('Hành động không hợp lệ.'));
  });
}
