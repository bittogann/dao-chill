// Tương tác giữa người chơi (mời, tặng quà) và với đảo (ghế, dừa, đồ biển, bóng) của một kết nối.
import { ballMoving, kickBall, serializeBall, stepBall } from '../shared/ball.js';
import { BUG, BUG_SPOTS, catchBug, serializeBugs } from '../shared/bugs.js';
import { EMOTES, EVENTS } from '../shared/config.js';
import { publicProfile } from '../shared/economy.js';
import {
  GATHER, giveItem, isPairAction, PALMS, pairPose, pickShell, SEATS, serializeShells, shakePalm, SHELL_SPOTS, SOCIAL, within,
} from '../shared/interactions.js';
import { groundHeight } from '../shared/world.js';
import { blocks } from './dmHandlers.js';
import { questNote } from './questNotes.js';
import { RateLimiter } from './rateLimiter.js';

const SLACK = 0.8; // Vị trí trên server có thể trễ vài chục ms
const reply = (ack, data) => { if (typeof ack === 'function') ack(data); };
const fail = (error) => ({ ok: false, error });

export function createInteractionHandlers(io, socket, { manager, store, rng = Math.random, inviteMs = SOCIAL.inviteMs, clock = Date.now }) {
  const limiter = new RateLimiter(8, 3);
  const kicks = new RateLimiter(5, 4);

  const context = () => {
    const room = manager.getRoomOf(socket.id);
    const player = room?.players.get(socket.id);
    return player?.profile ? { room, player } : null;
  };

  function on(event, handler) {
    socket.on(event, (payload, ack) => {
      const ctx = context();
      if (!ctx) return reply(ack, fail('Bạn chưa vào đảo.'));
      if (!limiter.tryTake()) return reply(ack, fail('Chậm lại một chút nhé!'));
      return handler(ctx, payload && typeof payload === 'object' ? payload : {}, ack);
    });
  }

  const saveAndSend = (profile) => {
    store.changed(profile);
    io.to(`wallet:${profile.id}`).emit(EVENTS.PROFILE, { profile: publicProfile(profile) });
  };
  const tell = (id, message, closeInvite = false) => io.to(id).emit(EVENTS.SOCIAL_RESULT, { message, closeInvite });

  /** Gỡ lời mời đang chờ trên người được mời. */
  function dropInvite(room, target) {
    const invite = target?.invite;
    if (!invite) return null;
    clearTimeout(invite.timer);
    target.invite = null;
    const sender = room.players.get(invite.from);
    if (sender?.asked === target.id) sender.asked = null;
    return invite;
  }

  /** Người ở gần để tương tác, hoặc lời giải thích vì sao không được. */
  function partner(room, player, id) {
    const other = id !== socket.id && room.players.get(id);
    if (!other?.profile) return { error: 'Bạn ấy không còn ở đây.' };
    if (blocks(player, other)) return { error: 'Bạn đang chặn người này.' };
    if (blocks(other, player)) return { error: 'Bạn ấy hiện không nhận lời mời của bạn.' };
    if (!within(player, other, SOCIAL.reach + SLACK)) return { error: 'Lại gần bạn ấy hơn nhé.' };
    return { other };
  }

  on(EVENTS.SOCIAL_ASK, ({ room, player }, { to, type }, ack) => {
    if (!isPairAction(type)) return reply(ack, fail('Hành động không hợp lệ.'));
    const { other, error } = partner(room, player, to);
    if (error) return reply(ack, fail(error));
    if (player.fishing || other.fishing) return reply(ack, fail('Đợi câu cá xong đã nhé.'));
    if (player.asked) return reply(ack, fail('Chờ bạn ấy trả lời đã.'));
    if (other.invite || other.friendInvite) return reply(ack, fail(`${other.nickname} đang có lời mời khác.`));

    const invite = { from: socket.id, type };
    invite.timer = setTimeout(() => {
      if (other.invite !== invite) return;
      dropInvite(room, other);
      tell(socket.id, `${other.nickname} chưa trả lời.`);
      tell(other.id, null, true);
    }, inviteMs);
    other.invite = invite;
    player.asked = other.id;
    io.to(other.id).emit(EVENTS.SOCIAL_INVITE, { from: socket.id, nickname: player.nickname, type, ms: inviteMs });
    return reply(ack, { ok: true, message: `Đã mời ${other.nickname} ${EMOTES[type].icon}` });
  });

  on(EVENTS.SOCIAL_REPLY, ({ room, player }, { from, accept }, ack) => {
    if (!player.invite || player.invite.from !== from) return reply(ack, fail('Lời mời đã hết hạn.'));
    const { type } = dropInvite(room, player);
    if (accept !== true) {
      tell(from, `${player.nickname} hẹn lần sau nhé.`);
      return reply(ack, { ok: true });
    }
    const { other, error } = partner(room, player, from);
    const busy = player.fishing || other?.fishing;
    if (error || busy) {
      const why = error ?? 'Đợi câu cá xong đã nhé.';
      if (other) tell(from, why);
      return reply(ack, fail(why));
    }
    const pose = pairPose(type, player, other);
    room.place(player, pose.anchor);
    room.place(other, pose.mover);
    room.setEmote(player.id, type, { partner: other.id, mirror: true });
    room.setEmote(other.id, type, { partner: player.id, mirror: false });
    io.to(room.id).emit(EVENTS.SOCIAL_PLAY, {
      type,
      players: [
        { id: other.id, partner: player.id, mirror: false, ...pose.mover },
        { id: player.id, partner: other.id, mirror: true, ...pose.anchor },
      ],
    });
    return reply(ack, { ok: true });
  });

  on(EVENTS.GIFT, ({ room, player }, { to, item }, ack) => {
    const { other, error } = partner(room, player, to);
    if (error) return reply(ack, fail(error));
    const result = giveItem(player.profile, other.profile, item);
    if (result.ok) {
      if (other.profile?.id !== player.profile.id) questNote(io, store, player.profile, 'gift', 1, clock());
      saveAndSend(player.profile);
      saveAndSend(other.profile);
      io.to(room.id).emit(EVENTS.GIFTED, { from: socket.id, to: other.id, item });
    }
    return reply(ack, { ...result, profile: publicProfile(player.profile) });
  });

  on(EVENTS.SIT, ({ room, player }, { seat }, ack) => {
    const spot = Number.isInteger(seat) ? SEATS[seat] : null;
    if (!spot || !within(player, spot, GATHER.seatReach + SLACK)) return reply(ack, fail('Lại gần khúc gỗ hơn nhé.'));
    if (room.seatTaken(seat, socket.id)) return reply(ack, fail('Chỗ này có người ngồi rồi.'));
    if (player.fishing) return reply(ack, fail('Đợi câu cá xong đã nhé.'));
    room.place(player, { x: spot.x, y: groundHeight(spot.x, spot.z), z: spot.z, ry: spot.ry });
    room.setEmote(socket.id, 'sit', { seat });
    socket.to(room.id).emit(EVENTS.EMOTE, { id: socket.id, type: 'sit', seat });
    return reply(ack, { ok: true });
  });

  on(EVENTS.PALM_ACT, ({ room, player }, { palm }, ack) => {
    if (!isNearPalm(player, palm)) return reply(ack, fail('Lại gần gốc dừa hơn nhé.'));
    const result = shakePalm(room.world, player.profile, palm, Date.now(), rng);
    if (result.ok) {
      if (result.drop) saveAndSend(player.profile);
      io.to(room.id).emit(EVENTS.PALM_SHAKE, { id: socket.id, palm, drop: result.drop });
    }
    return reply(ack, { ...result, profile: publicProfile(player.profile) });
  });

  on(EVENTS.SHELL_ACT, ({ room, player }, { slot }, ack) => {
    if (!isNearShell(player, slot)) return reply(ack, fail('Lại gần hơn để nhặt nhé.'));
    const result = pickShell(room.world, player.profile, slot, Date.now(), rng);
    if (result.ok) {
      questNote(io, store, player.profile, 'shell', 1, clock());
      saveAndSend(player.profile);
      io.to(room.id).emit(EVENTS.SHELLS_STATE, { remaining: serializeShells(room.world) });
    }
    return reply(ack, { ...result, profile: publicProfile(player.profile) });
  });

  on(EVENTS.BUG_ACT, ({ room, player }, { spot }, ack) => {
    const place = Number.isInteger(spot) ? BUG_SPOTS[spot] : null;
    if (!place || !within(player, place, BUG.reach + SLACK)) return reply(ack, fail('Lại gần hơn để bắt nhé.'));
    if (player.fishing) return reply(ack, fail('Đợi câu cá xong đã nhé.'));
    const now = Date.now();
    const calm = now - (player.lastRunAt ?? 0) > BUG.spookMs;
    const result = catchBug(room.world.bugs, player.profile, spot, { now, calm, rng });
    if (result.ok) {
      questNote(io, store, player.profile, 'bug', 1, clock());
      saveAndSend(player.profile);
    }
    if (result.ok || result.spooked) io.to(room.id).emit(EVENTS.BUGS_STATE, { bugs: serializeBugs(room.world.bugs) });
    return reply(ack, { ...result, profile: publicProfile(player.profile) });
  });

  socket.on(EVENTS.BALL_KICK, (payload) => {
    const ctx = context();
    if (!ctx || !kicks.tryTake()) return;
    const { room, player } = ctx;
    const { ball } = room.world;
    if (ball.y > 1.3 || !within(player, ball, GATHER.kickReach + SLACK)) return;
    kickBall(ball, player, payload?.strong === true);
    room.ballDirty = true;
  });

  return {
    /** Gọi TRƯỚC khi rời phòng. */
    leave() {
      const ctx = context();
      if (!ctx) return;
      const { room, player } = ctx;
      const incoming = dropInvite(room, player);
      if (incoming) tell(incoming.from, `${player.nickname} đã rời đảo.`);
      const target = room.players.get(player.asked);
      if (target?.invite?.from === socket.id) {
        dropInvite(room, target);
        tell(target.id, null, true);
      }
    },
  };
}

function isNearPalm(player, index) {
  return Number.isInteger(index) && within(player, PALMS[index], GATHER.palmReach + SLACK);
}

function isNearShell(player, index) {
  return Number.isInteger(index) && within(player, SHELL_SPOTS[index], GATHER.shellReach + SLACK);
}

/** Chạy bóng theo nhịp của server và phát cho cả đảo. */
export function tickBall(io, room, dt) {
  const { ball } = room.world;
  if (!ballMoving(ball) && !room.ballDirty) return;
  room.ballDirty = false;
  const kicker = room.players.get(ball.by);
  const goal = stepBall(ball, dt);
  io.to(room.id).emit(EVENTS.BALL_STATE, serializeBall(ball));
  if (goal) io.to(room.id).emit(EVENTS.BALL_GOAL, { id: kicker?.id ?? null, nickname: kicker?.nickname ?? null });
}
