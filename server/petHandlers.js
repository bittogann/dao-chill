// Thú cưng: nhận nuôi bằng vỏ sò và chọn bé đi cùng. Server kiểm tra rồi phát diện mạng mới cho cả đảo.
import { EVENTS } from '../shared/config.js';
import { lookOf } from '../shared/cosmetics.js';
import { publicProfile } from '../shared/economy.js';
import { adoptPet, setActivePet } from '../shared/pets.js';
import { RateLimiter } from './rateLimiter.js';

const reply = (ack, data) => { if (typeof ack === 'function') ack(data); };
const fail = (error) => ({ ok: false, error });

export function createPetHandlers(io, socket, { manager, store }) {
  const limiter = new RateLimiter(5, 1);

  socket.on(EVENTS.PET_ACT, (payload, ack) => {
    const room = manager.getRoomOf(socket.id);
    const player = room?.players.get(socket.id);
    const { profile } = player ?? {};
    if (!profile) return reply(ack, fail('Bạn chưa vào đảo.'));
    if (!limiter.tryTake()) return reply(ack, fail('Chậm lại một chút nhé!'));
    const { action, id } = payload && typeof payload === 'object' ? payload : {};

    let result;
    if (action === 'adopt') result = adoptPet(profile, id);
    else if (action === 'set') result = setActivePet(profile, id ?? null);
    else result = fail('Hành động không hợp lệ.');
    if (!result.ok) return reply(ack, { ...result, profile: publicProfile(profile) });

    player.appearance = { ...player.appearance, ...lookOf(profile) };
    store.changed(profile);
    io.to(`wallet:${profile.id}`).emit(EVENTS.PROFILE, { profile: publicProfile(profile) });
    io.to(room.id).emit(EVENTS.APPEARANCE, { id: socket.id, appearance: player.appearance });
    return reply(ack, { ...result, profile: publicProfile(profile), appearance: player.appearance });
  });
}
