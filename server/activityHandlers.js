// Sự kiện câu cá, vườn nấm và quầy thu mua của một kết nối.
import { FISH, FISHING, isNearPlot, isNearShop, fishingSpot } from '../shared/activities.js';
import { EVENTS } from '../shared/config.js';
import {
  buyProRod, createFishingSession, harvest, plant, publicProfile, sellAll, serializeGarden, water,
} from '../shared/economy.js';
import { buyDrink, GATHER, serializeShells } from '../shared/interactions.js';
import { serializeBall } from '../shared/ball.js';
import { serializeBugs } from '../shared/bugs.js';
import { COOK, finishCook, hasRecipe, isNearFire, refund, startCook, timeline } from '../shared/cooking.js';
import { questNote } from './questNotes.js';
import { RateLimiter } from './rateLimiter.js';

const SLACK = 0.8; // Vị trí trên server có thể trễ vài chục ms
const reply = (ack, data) => { if (typeof ack === 'function') ack(data); };
const wallet = (profile) => `wallet:${profile.id}`;

export function createActivityHandlers(io, socket, { manager, store, timing = FISHING, rng = Math.random, cookScale = 1, clock = Date.now }) {
  const limiter = new RateLimiter(10, 4);
  let profile = null;
  let fishing = null; // { session, x, z }
  let cooking = null; // { recipe, startedAt, take, timer }

  const context = () => {
    const room = manager.getRoomOf(socket.id);
    return room && profile ? { room, player: room.players.get(socket.id) } : null;
  };
  const sendProfile = () => io.to(wallet(profile)).emit(EVENTS.PROFILE, { profile: publicProfile(profile) });
  const sendGarden = (room) => io.to(room.id).emit(EVENTS.GARDEN_STATE, { plots: serializeGarden(store.garden(room.id)) });

  /** @param {null|{power:number, fight:boolean}} value */
  function setFishing(room, player, value) {
    player.fishing = value;
    socket.to(room.id).emit(EVENTS.PLAYER_ACTION, { id: socket.id, fishing: value });
  }

  const cancelFishing = () => fishing?.session.cancel();

  /** Kết thúc lượt nấu. refunded = trả lại nguyên liệu (bỏ dở khi chưa chín). */
  function endCook(result, message, { refunded = false } = {}) {
    if (!cooking) return;
    const { take, timer } = cooking;
    clearTimeout(timer);
    cooking = null;
    const ctx = context();
    if (refunded && profile) refund(profile, take);
    if (!ctx || !profile) return;
    store.changed(profile);
    socket.emit(EVENTS.COOK_END, { result, message, profile: publicProfile(profile) });
    sendProfile();
    io.to(ctx.room.id).emit(EVENTS.COOK_STATE, { id: socket.id, recipe: null, result });
  }
  const cancelCook = () => {
    if (!cooking) return;
    const early = Date.now() - cooking.startedAt < timeline(cooking.recipe, cookScale).ready;
    endCook(early ? 'cancelled' : 'burnt', early ? 'Bạn rời bếp nên món nấu dở được trả lại nguyên liệu.' : 'Bạn bỏ đi nên món bị cháy mất.', { refunded: early });
  };

  /** Mọi hành động cần: đã vào đảo, chưa vượt giới hạn tốc độ. */
  function on(event, handler) {
    socket.on(event, (payload, ack) => {
      const done = typeof payload === 'function' ? payload : ack;
      const ctx = context();
      if (!ctx) return reply(done, { ok: false, error: 'Bạn chưa vào đảo.' });
      if (!limiter.tryTake()) return reply(done, { ok: false, error: 'Chậm lại một chút nhé!' });
      return handler(ctx, typeof payload === 'object' ? payload : null, done);
    });
  }

  on(EVENTS.FISH_CAST, ({ room, player }, payload, ack) => {
    if (fishing) return reply(ack, { ok: false, error: 'Bạn đang câu rồi.' });
    if (cooking) return reply(ack, { ok: false, error: 'Bạn đang nấu ăn, canh lửa đã nhé.' });
    const spot = fishingSpot(player.x, player.z);
    if (!spot) return reply(ack, { ok: false, error: 'Ra mép nước hoặc cầu cảng để thả câu.' });

    if (player.emote) {
      room.setEmote(socket.id, null);
      io.to(room.id).emit(EVENTS.EMOTE, { id: socket.id, type: null });
    }
    const owner = profile;
    const power = Number.isFinite(payload?.power) ? Math.min(1, Math.max(0, payload.power)) : 0.5;
    const session = createFishingSession({
      profile: owner,
      deep: spot.deep,
      power,
      timing,
      rng,
      onNibble: () => socket.emit(EVENTS.FISH_NIBBLE),
      onBite: (window) => socket.emit(EVENTS.FISH_BITE, { window }),
      onFight: (params) => {
        socket.emit(EVENTS.FISH_FIGHT, { params });
        setFishing(room, player, { power, fight: true });
      },
      onEnd: (result) => {
        fishing = null;
        if (result.ok) {
          store.changed(owner);
          questNote(io, store, owner, 'fish', 1, clock());
          if (FISH[result.fish]?.rare) questNote(io, store, owner, 'rare', 1, clock());
        }
        setFishing(room, player, null);
        socket.emit(EVENTS.FISH_END, { ...result, profile: publicProfile(owner) });
        if (result.ok) {
          socket.to(room.id).emit(EVENTS.FISH_CAUGHT, { id: socket.id, fish: result.fish, kg: result.kg });
          sendProfile();
        }
      },
    });
    fishing = { session, x: player.x, z: player.z };
    setFishing(room, player, { power, fight: false });
    return reply(ack, { ok: true });
  });

  socket.on(EVENTS.FISH_REEL, () => fishing?.session.reel()); // Không giới hạn: chậm là mất cá
  socket.on(EVENTS.FISH_DONE, (payload) => fishing?.session.report(payload));
  socket.on(EVENTS.FISH_CANCEL, cancelFishing);

  on(EVENTS.GARDEN_ACT, ({ room, player }, payload, ack) => {
    const index = payload?.plot;
    if (!Number.isInteger(index) || !isNearPlot(index, player.x, player.z, SLACK)) {
      return reply(ack, { ok: false, error: 'Lại gần ô đất hơn nhé.' });
    }
    const garden = store.garden(room.id);
    let result;
    if (payload.action === 'plant') result = plant(garden, profile, player.nickname, index, payload.type);
    else if (payload.action === 'water') result = water(garden, profile, index);
    else if (payload.action === 'harvest') result = harvest(garden, profile, index, Date.now(), rng);
    else result = { ok: false, error: 'Hành động không hợp lệ.' };

    if (result.ok) {
      if (['plant', 'water', 'harvest'].includes(payload.action)) questNote(io, store, profile, payload.action, 1, clock());
      store.changed(profile);
      sendGarden(room);
      sendProfile();
    }
    return reply(ack, { ...result, profile: publicProfile(profile) });
  });

  on(EVENTS.SHOP_ACT, ({ room, player }, payload, ack) => {
    if (!isNearShop(player.x, player.z, SLACK)) return reply(ack, { ok: false, error: 'Ghé quầy nước dừa để mua bán nhé.' });
    let result;
    if (payload?.action === 'sell') result = sellAll(profile);
    else if (payload?.action === 'rod') result = buyProRod(profile);
    else if (payload?.action === 'drink') {
      result = buyDrink(profile);
      if (result.ok) {
        player.drinkUntil = Date.now() + GATHER.drinkMs;
        io.to(room.id).emit(EVENTS.PLAYER_DRINK, { id: socket.id, ms: GATHER.drinkMs });
      }
    }
    else result = { ok: false, error: 'Hành động không hợp lệ.' };
    if (result.ok) {
      store.changed(profile);
      sendProfile();
    }
    return reply(ack, { ...result, profile: publicProfile(profile) });
  });

  on(EVENTS.COOK_ACT, ({ room, player }, payload, ack) => {
    const action = payload?.action;
    if (action === 'start') {
      if (cooking) return reply(ack, { ok: false, error: 'Bạn đang nấu rồi.' });
      if (fishing) return reply(ack, { ok: false, error: 'Đợi câu cá xong đã nhé.' });
      if (!isNearFire(player.x, player.z, SLACK)) return reply(ack, { ok: false, error: 'Lại gần bếp lửa hơn nhé.' });
      if (!hasRecipe(payload.recipe)) return reply(ack, { ok: false, error: 'Không có công thức này.' });
      const started = startCook(profile, payload.recipe);
      if (!started.ok) return reply(ack, { ...started, profile: publicProfile(profile) });
      if (player.emote) {
        room.setEmote(socket.id, null);
        io.to(room.id).emit(EVENTS.EMOTE, { id: socket.id, type: null });
      }
      const marks = timeline(payload.recipe, cookScale);
      const recipe = payload.recipe;
      cooking = { recipe, startedAt: Date.now(), take: started.take };
      // Quá hạn mà chưa lấy ra thì cháy
      cooking.timer = setTimeout(() => endCook('burnt', 'Cháy khét rồi! Lần sau lấy ra sớm hơn nhé.'), marks.burn + COOK.tolerance * cookScale + 400 * cookScale);
      cooking.timer.unref?.();
      store.changed(profile);
      sendProfile();
      io.to(room.id).emit(EVENTS.COOK_STATE, { id: socket.id, recipe });
      return reply(ack, { ok: true, recipe, marks, profile: publicProfile(profile) });
    }
    if (action === 'take') {
      if (!cooking) return reply(ack, { ok: false, error: 'Bạn chưa nấu gì cả.' });
      const result = finishCook(profile, cooking.recipe, Date.now() - cooking.startedAt, cookScale);
      if (result.raw) return reply(ack, { ...result, profile: publicProfile(profile) }); // Chưa chín: cứ đợi tiếp
      clearTimeout(cooking.timer);
      cooking = null;
      if (result.ok) questNote(io, store, profile, 'cook', 1, clock());
      store.changed(profile);
      sendProfile();
      io.to(room.id).emit(EVENTS.COOK_STATE, { id: socket.id, recipe: null, result: result.ok ? (result.perfect ? 'perfect' : 'good') : 'burnt', dish: result.dish });
      return reply(ack, { ...result, profile: publicProfile(profile) });
    }
    if (action === 'cancel') {
      cancelCook();
      return reply(ack, { ok: true });
    }
    return reply(ack, { ok: false, error: 'Hành động không hợp lệ.' });
  });

  return {
    /** Gọi sau khi vào phòng; trả dữ liệu để gửi kèm phản hồi JOIN. */
    join(room, token) {
      profile = store.openProfile(token);
      room.players.get(socket.id).profile = profile; // Để người khác tặng quà được; không bao giờ gửi đi
      socket.join(wallet(profile));
      return {
        profile: publicProfile(profile),
        garden: serializeGarden(store.garden(room.id)),
        world: {
          shells: serializeShells(room.world),
          bugs: serializeBugs(room.world.bugs),
          ball: serializeBall(room.world.ball),
          home: room.kind === 'home' ? { ownerId: room.ownerId, items: room.world.home.items } : null,
        },
      };
    },
    /** Gọi TRƯỚC khi rời phòng. */
    leave() {
      cancelFishing();
      cancelCook();
      if (profile) socket.leave(wallet(profile));
      profile = null;
    },
    moved(player) {
      if (fishing && Math.hypot(player.x - fishing.x, player.z - fishing.z) > 0.5) cancelFishing();
      if (cooking && !isNearFire(player.x, player.z, 1.2)) cancelCook();
    },
    cancelFishing,
  };
}
