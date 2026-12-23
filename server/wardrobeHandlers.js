// Tiệm trang phục: mua đồ (phải đứng gần tiệm), mặc đồ đã có và đổi màu. Mọi thứ kiểm tra trên server rồi phát lại cho cả đảo.
import { EVENTS, PALETTES } from '../shared/config.js';
import { buyWear, equipWear, isNearBoutique, lookOf } from '../shared/cosmetics.js';
import { publicProfile } from '../shared/economy.js';
import { RateLimiter } from './rateLimiter.js';

const SLACK = 0.8;
const reply = (ack, data) => { if (typeof ack === 'function') ack(data); };
const fail = (error) => ({ ok: false, error });

export function createWardrobeHandlers(io, socket, { manager, store }) {
  const limiter = new RateLimiter(6, 2);

  socket.on(EVENTS.WARDROBE_ACT, (payload, ack) => {
    const room = manager.getRoomOf(socket.id);
    const player = room?.players.get(socket.id);
    const { profile } = player ?? {};
    if (!profile) return reply(ack, fail('Bạn chưa vào đảo.'));
    if (!limiter.tryTake()) return reply(ack, fail('Chậm lại một chút nhé!'));
    const { action, slot, id, colors } = payload && typeof payload === 'object' ? payload : {};

    let result;
    if (action === 'buy') {
      result = isNearBoutique(player.x, player.z, SLACK) ? buyWear(profile, slot, id) : fail('Ghé Tiệm Xinh để mua đồ nhé.');
    } else if (action === 'equip') {
      result = equipWear(profile, slot, id);
    } else if (action === 'colors') {
      result = { ok: true };
    } else {
      result = fail('Hành động không hợp lệ.');
    }
    if (!result.ok) return reply(ack, { ...result, profile: publicProfile(profile) });

    // Màu giữ lại từ appearance hiện tại, chỉ đổi khi người chơi chọn màu trong bảng màu
    const picked = {};
    if (action === 'colors') for (const part of Object.keys(PALETTES)) if (PALETTES[part].includes(colors?.[part])) picked[part] = colors[part];
    player.appearance = { ...player.appearance, ...picked, ...lookOf(profile) };
    store.changed(profile);
    io.to(`wallet:${profile.id}`).emit(EVENTS.PROFILE, { profile: publicProfile(profile) });
    if (action !== 'buy') io.to(room.id).emit(EVENTS.APPEARANCE, { id: socket.id, appearance: player.appearance }); // Mua chưa đổi diện mạo
    return reply(ack, { ...result, profile: publicProfile(profile), appearance: player.appearance });
  });
}
