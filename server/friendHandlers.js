// Bạn bè: kết bạn khi cả hai đồng ý (cùng đảo), xem ai đang online ở đảo nào, xóa bạn.
// Quan hệ lưu trong hồ sơ (profile.friends) của cả hai bên; trạng thái online tính từ các phòng đang mở.
import { EVENTS } from '../shared/config.js';
import { FRIENDS } from '../shared/friends.js';
import { blocks } from './dmHandlers.js';
import { RateLimiter } from './rateLimiter.js';

const reply = (ack, data) => { if (typeof ack === 'function') ack(data); };
const fail = (error) => ({ ok: false, error });
const wallet = (id) => `wallet:${id}`;

/** Dùng chung cho mọi kết nối: tra trạng thái online và báo cho bạn bè. */
export function createFriendHub(io, manager, store, timing = {}) {
  const offlineTimers = new Map(); // id -> timer, chờ vài giây phòng khi chỉ đổi đảo

  function find(id) {
    for (const room of manager.rooms.values()) {
      for (const player of room.players.values()) if (player.profile?.id === id) return { room, player };
    }
    return null;
  }
  function presence(id) {
    const found = find(id);
    if (!found) return { online: false, room: null };
    const { room } = found;
    return { online: true, room: { id: room.id, name: room.name, online: room.size, capacity: room.capacity } };
  }
  const entry = (friend) => ({ id: friend.id, name: friend.name, ...presence(friend.id) });

  /** Danh sách đầy đủ; tiện thể cập nhật tên của những bạn đang online. */
  function list(profile) {
    return profile.friends.map((friend) => {
      const found = find(friend.id);
      if (found && found.player.nickname !== friend.name) {
        friend.name = found.player.nickname.slice(0, 16);
        store.changed(profile);
      }
      return entry(friend);
    });
  }

  const status = (toId, friend) => io.to(wallet(toId)).emit(EVENTS.FRIEND_STATUS, { friend });

  /** Một người vừa vào đảo (hoặc đổi đảo): báo cho bạn bè. */
  function joined(player) {
    const { profile } = player;
    clearTimeout(offlineTimers.get(profile.id));
    offlineTimers.delete(profile.id);
    const mine = { id: profile.id, name: player.nickname.slice(0, 16), ...presence(profile.id) };
    for (const friend of profile.friends) {
      const theirs = find(friend.id)?.player.profile;
      const back = theirs?.friends.find((f) => f.id === profile.id);
      if (back && back.name !== mine.name) { back.name = mine.name; store.changed(theirs); }
      status(friend.id, mine);
    }
  }

  /** Rời đảo: nếu vài giây sau vẫn chưa vào lại đâu thì báo offline. */
  function left(player) {
    const { profile } = player;
    clearTimeout(offlineTimers.get(profile.id));
    const timer = setTimeout(() => {
      offlineTimers.delete(profile.id);
      if (find(profile.id)) return;
      for (const friend of profile.friends) status(friend.id, { id: profile.id, name: player.nickname.slice(0, 16), online: false, room: null });
    }, timing.offlineDelayMs ?? FRIENDS.offlineDelayMs);
    timer.unref?.();
    offlineTimers.set(profile.id, timer);
  }

  return { find, presence, entry, list, status, joined, left };
}

export function createFriendHandlers(io, socket, { manager, store, hub }) {
  const limiter = new RateLimiter(6, 1);
  const asks = new RateLimiter(3, 0.15);

  const context = () => {
    const room = manager.getRoomOf(socket.id);
    const player = room?.players.get(socket.id);
    return player?.profile ? { room, player } : null;
  };

  function on(event, handler, extra = null) {
    socket.on(event, (payload, ack) => {
      const ctx = context();
      if (!ctx) return reply(ack, fail('Bạn chưa vào đảo.'));
      if (!limiter.tryTake() || (extra && !extra.tryTake())) return reply(ack, fail('Chậm lại một chút nhé, bạn thao tác hơi nhiều!'));
      return handler(ctx, payload && typeof payload === 'object' ? payload : {}, ack);
    });
  }

  function dropRequest(player) {
    const request = player.friendInvite;
    if (!request) return null;
    clearTimeout(request.timer);
    player.friendInvite = null;
    return request;
  }

  on(EVENTS.FRIEND_LIST, ({ player }, _payload, ack) => reply(ack, { ok: true, friends: hub.list(player.profile), max: FRIENDS.max }));

  on(EVENTS.FRIEND_ASK, ({ room, player }, { to }, ack) => {
    const other = typeof to === 'string' && to !== socket.id ? room.players.get(to) : null;
    if (!other?.profile) return reply(ack, fail('Bạn ấy không còn ở đây.'));
    const { profile } = player;
    if (blocks(player, other)) return reply(ack, fail('Bạn đang chặn người này.'));
    if (blocks(other, player)) return reply(ack, fail('Bạn ấy hiện không nhận lời mời của bạn.'));
    if (other.profile.id === profile.id) return reply(ack, fail('Đó là một tài khoản của bạn mà 😄'));
    if (profile.friends.some((f) => f.id === other.profile.id)) return reply(ack, fail(`Bạn và ${other.nickname} đã là bạn bè rồi 💖`));
    if (profile.friends.length >= FRIENDS.max) return reply(ack, fail(`Danh sách bạn bè đã đầy (${FRIENDS.max}).`));
    if (other.profile.friends.length >= FRIENDS.max) return reply(ack, fail('Danh sách bạn bè của bạn ấy đã đầy.'));
    if (other.friendInvite || other.invite) return reply(ack, fail(`${other.nickname} đang có lời mời khác, thử lại sau nhé.`));

    const request = { from: socket.id, profileId: profile.id };
    request.timer = setTimeout(() => {
      if (other.friendInvite !== request) return;
      dropRequest(other);
      io.to(other.id).emit(EVENTS.FRIEND_REQUEST, { from: socket.id, closed: true });
      io.to(socket.id).emit(EVENTS.SOCIAL_RESULT, { message: `${other.nickname} chưa trả lời lời mời kết bạn.` });
    }, FRIENDS.askMs);
    request.timer.unref?.();
    other.friendInvite = request;
    io.to(other.id).emit(EVENTS.FRIEND_REQUEST, { from: socket.id, nickname: player.nickname, ms: FRIENDS.askMs });
    return reply(ack, { ok: true, message: `Đã gửi lời mời kết bạn tới ${other.nickname} 🤝` });
  }, asks);

  on(EVENTS.FRIEND_REPLY, ({ room, player }, { from, accept }, ack) => {
    const request = player.friendInvite;
    if (!request || request.from !== from) return reply(ack, fail('Lời mời đã hết hạn.'));
    dropRequest(player);
    const sender = room.players.get(from);
    if (accept !== true) {
      io.to(from).emit(EVENTS.SOCIAL_RESULT, { message: `${player.nickname} chưa muốn kết bạn lúc này.` });
      return reply(ack, { ok: true });
    }
    if (!sender?.profile || sender.profile.id !== request.profileId) return reply(ack, fail('Bạn ấy đã rời đảo, lần sau gặp lại nhé.'));
    if (blocks(player, sender) || blocks(sender, player)) return reply(ack, fail('Không thể kết bạn với người này.'));
    const a = player.profile;
    const b = sender.profile;
    for (const [owner, other, name] of [[a, b, sender.nickname], [b, a, player.nickname]]) {
      if (!owner.friends.some((f) => f.id === other.id) && owner.friends.length < FRIENDS.max) owner.friends.push({ id: other.id, name: name.slice(0, 16) });
      store.changed(owner);
    }
    hub.status(a.id, { ...hub.entry({ id: b.id, name: sender.nickname.slice(0, 16) }), added: true });
    hub.status(b.id, { ...hub.entry({ id: a.id, name: player.nickname.slice(0, 16) }), added: true });
    return reply(ack, { ok: true, message: `Bạn và ${sender.nickname} đã là bạn bè 💖` });
  });

  on(EVENTS.FRIEND_REMOVE, ({ player }, { id }, ack) => {
    const { profile } = player;
    if (!profile.friends.some((f) => f.id === id)) return reply(ack, fail('Bạn ấy không có trong danh sách.'));
    profile.friends = profile.friends.filter((f) => f.id !== id);
    store.changed(profile);
    const other = store.profileById(id); // Kể cả khi bạn ấy đang offline: xóa cả hai phía
    if (other) {
      other.friends = other.friends.filter((f) => f.id !== profile.id);
      store.changed(other);
    }
    io.to(wallet(profile.id)).emit(EVENTS.FRIEND_STATUS, { removed: id });
    io.to(wallet(id)).emit(EVENTS.FRIEND_STATUS, { removed: profile.id });
    return reply(ack, { ok: true });
  });

  return {
    /** Gọi sau khi vào đảo thành công. */
    joined() {
      const ctx = context();
      if (ctx) hub.joined(ctx.player);
    },
    /** Gọi TRƯỚC khi rời đảo. */
    leave() {
      const ctx = context();
      if (!ctx) return;
      const request = dropRequest(ctx.player);
      if (request) io.to(request.from).emit(EVENTS.SOCIAL_RESULT, { message: `${ctx.player.nickname} đã rời đảo.` });
      // Lời mời mình đã gửi đi cũng hết hiệu lực
      for (const other of ctx.room.players.values()) {
        if (other.friendInvite?.from !== socket.id) continue;
        dropRequest(other);
        io.to(other.id).emit(EVENTS.FRIEND_REQUEST, { from: socket.id, closed: true });
      }
      hub.left(ctx.player);
    },
  };
}
