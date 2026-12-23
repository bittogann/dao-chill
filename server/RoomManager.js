// Trạng thái game thuần túy, không phụ thuộc Socket.io (dễ test, dễ mở rộng).
import { randomUUID } from 'node:crypto';
import { CHAT, EMOTES, ISLAND_NAMES, MOVEMENT, NET } from '../shared/config.js';
import { createIslandState } from '../shared/interactions.js';
import { HOME, homeRoomId, ownerOfHomeRoom } from '../shared/home.js';
import { clampToWalkable, groundHeight, randomSpawn } from '../shared/world.js';

const round = (v) => Math.round(v * 100) / 100;
const MAX_BUDGET = MOVEMENT.SERVER_MAX_SPEED * MOVEMENT.BURST_SECONDS;

export class Room {
  constructor(number, capacity = NET.ROOM_CAPACITY) {
    this.number = number;
    this.kind = 'island';
    this.id = `island-${number}`;
    const base = ISLAND_NAMES[(number - 1) % ISLAND_NAMES.length];
    this.name = `${base} #${number}`;
    this.capacity = capacity;
    this.players = new Map();
    this.chatHistory = [];
    this.dirty = new Set(); // Người chơi đã thay đổi vị trí từ tick trước
    this.world = createIslandState(); // Cây dừa, đồ trên bãi biển, quả bóng
  }

  get size() { return this.players.size; }
  get isFull() { return this.size >= this.capacity; }

  info() {
    return { id: this.id, name: this.name, capacity: this.capacity, online: this.size };
  }

  uniqueNickname(nickname) {
    const taken = new Set([...this.players.values()].map((p) => p.nickname.toLowerCase()));
    if (!taken.has(nickname.toLowerCase())) return nickname;
    let i = 2;
    while (taken.has(`${nickname} (${i})`.toLowerCase())) i += 1;
    return `${nickname} (${i})`;
  }

  addPlayer(id, { nickname, appearance }, now = Date.now()) {
    const player = {
      id,
      nickname: this.uniqueNickname(nickname),
      appearance,
      ...randomSpawn(),
      anim: 'idle',
      emote: null,
      moveBudget: MAX_BUDGET,
      lastMoveAt: now,
    };
    this.players.set(id, player);
    return player;
  }

  removePlayer(id) {
    this.dirty.delete(id);
    return this.players.delete(id);
  }

  /**
   * Áp dụng di chuyển.
   * Trả về { accepted, emoteCleared } hoặc null nếu không tìm thấy người chơi.
   */
  applyMove(id, move, now = Date.now()) {
    const player = this.players.get(id);
    if (!player) return null;

    const elapsed = Math.max(0, now - player.lastMoveAt) / 1000;
    player.lastMoveAt = now;
    player.moveBudget = Math.min(MAX_BUDGET, player.moveBudget + elapsed * MOVEMENT.SERVER_MAX_SPEED);

    const target = clampToWalkable(move.x, move.z);
    const distance = Math.hypot(target.x - player.x, target.z - player.z);
    if (distance > player.moveBudget) return { accepted: false, emoteCleared: false };
    player.moveBudget -= distance;
    // Chạy thật (đo theo quãng đường, không chỉ tin vào nhãn do client gửi) làm côn trùng sợ
    if (move.anim === 'run' || (elapsed >= 0.03 && distance / elapsed > 4.9)) player.lastRunAt = now;

    // Đi hoặc nhảy sẽ hủy vẫy tay / nhảy múa / ngồi. Thả tim thì vẫn giữ.
    let emoteCleared = false;
    const moved = distance > 0.05 || move.anim !== 'idle';
    if (moved && this.activeEmote(player, now) && player.emote.type !== 'heart') {
      player.emote = null;
      emoteCleared = true;
    }

    // Chống bay: nhảy cao nhất khoảng 0,9 m, và ở trên không tối đa ~1,2 giây
    const ground = groundHeight(target.x, target.z);
    let anim = move.anim;
    if (anim === 'jump') {
      player.airSince ??= now;
      if (now - player.airSince > MOVEMENT.MAX_AIR_MS) anim = 'idle';
    } else {
      player.airSince = null;
    }
    player.x = target.x;
    player.z = target.z;
    player.y = Math.min(ground + MOVEMENT.MAX_JUMP, MOVEMENT.MAX_Y, Math.max(MOVEMENT.MIN_Y, move.y));
    player.ry = move.ry;
    player.anim = anim;
    this.dirty.add(id);
    return { accepted: true, emoteCleared };
  }

  setEmote(id, type, extra = null, now = Date.now()) {
    const player = this.players.get(id);
    if (!player) return false;
    player.emote = type ? { ...extra, type, startedAt: now } : null;
    return true;
  }

  activeEmote(player, now = Date.now()) {
    if (!player.emote) return null;
    const { duration } = EMOTES[player.emote.type];
    const elapsed = now - player.emote.startedAt;
    if (duration > 0 && elapsed >= duration) {
      player.emote = null;
      return null;
    }
    const { startedAt, ...info } = player.emote; // Kèm chỗ ngồi hoặc bạn nhảy nếu có
    return { ...info, elapsed };
  }

  /** Đặt người chơi vào một vị trí do server quyết định (ghế ngồi, hành động đôi). */
  place(player, { x, y, z, ry }) {
    Object.assign(player, { x, y, z, ry, anim: 'idle' });
    this.dirty.add(player.id);
  }

  seatTaken(seat, except, now = Date.now()) {
    return [...this.players.values()].some((p) => p.id !== except && this.activeEmote(p, now) && p.emote.seat === seat);
  }

  addMessage(id, text, now = Date.now()) {
    const player = this.players.get(id);
    if (!player) return null;
    const message = {
      id: randomUUID(), playerId: id, nickname: player.nickname, text, ts: now,
    };
    if (player.admin) message.admin = true;
    this.chatHistory.push(message);
    if (this.chatHistory.length > CHAT.HISTORY_SIZE) this.chatHistory.shift();
    return message;
  }

  /** Dữ liệu đầy đủ của một người chơi, an toàn để gửi cho client. */
  serialize(player, now = Date.now()) {
    return {
      id: player.id,
      nickname: player.nickname,
      appearance: player.appearance,
      x: round(player.x),
      y: round(player.y),
      z: round(player.z),
      ry: round(player.ry),
      anim: player.anim,
      emote: this.activeEmote(player, now),
      fishing: player.fishing ?? null,
      drink: Math.max(0, (player.drinkUntil ?? 0) - now),
      ...(player.admin ? { admin: true } : {}),
    };
  }

  serializeAll() {
    return [...this.players.values()].map((p) => this.serialize(p));
  }

  /** Snapshot gọn: [id, x, y, z, ry, anim], chỉ gồm người vừa thay đổi. */
  takeSnapshot() {
    const list = [];
    for (const id of this.dirty) {
      const p = this.players.get(id);
      if (p) list.push([id, round(p.x), round(p.y), round(p.z), round(p.ry), p.anim]);
    }
    this.dirty.clear();
    return list;
  }
}

/** Đảo riêng của một người: chỉ chủ nhà và bạn bè được chủ nhà đón vào. Đồ trang trí lấy từ hồ sơ của chủ nhà. */
export class HomeRoom extends Room {
  constructor(ownerId, ownerName, items = []) {
    super(0, HOME.capacity);
    this.kind = 'home';
    this.ownerId = ownerId;
    this.id = homeRoomId(ownerId);
    this.name = `Nhà của ${ownerName}`;
    this.world.home = { ownerId, items };
  }

  /** Người chơi đang là chủ nhà (nếu có mặt). */
  owner() {
    return [...this.players.values()].find((p) => p.profile?.id === this.ownerId) ?? null;
  }
}

export class RoomManager {
  constructor({ capacity = NET.ROOM_CAPACITY, maxRooms = NET.MAX_ROOMS, maxHomes = 60 } = {}) {
    this.capacity = capacity;
    this.maxRooms = maxRooms;
    this.maxHomes = maxHomes;
    this.rooms = new Map();
    this.playerRooms = new Map();
  }

  createRoom(wanted) {
    let number = wanted ?? 1;
    while (this.rooms.has(`island-${number}`)) number += 1;
    const room = new Room(number, this.capacity);
    this.rooms.set(room.id, room);
    return room;
  }

  /**
   * Ưu tiên phòng được yêu cầu; nếu không thì chọn đảo đông nhất còn chỗ
   * để mọi người dễ gặp nhau; hết chỗ thì mở đảo mới.
   */
  findRoom(preferredId, home = null) {
    if (ownerOfHomeRoom(preferredId)) return this.findHome(preferredId, home);
    const preferred = this.rooms.get(preferredId);
    if (preferred && !preferred.isFull) return preferred;

    // Mở lại đúng đảo cũ (nơi có vườn nấm của mình) nếu nó đang trống.
    const wanted = Number(/^island-(\d{1,2})$/.exec(preferredId)?.[1]);
    if (!preferred && wanted >= 1 && wanted <= this.maxRooms && this.publicCount() < this.maxRooms) {
      return this.createRoom(wanted);
    }

    const open = [...this.rooms.values()]
      .filter((r) => r.kind === 'island' && !r.isFull)
      .sort((a, b) => b.size - a.size || a.number - b.number);
    if (open.length) return open[0];
    return this.publicCount() < this.maxRooms ? this.createRoom() : null;
  }

  publicCount() { return [...this.rooms.values()].filter((r) => r.kind === 'island').length; }
  homeCount() { return this.rooms.size - this.publicCount(); }

  /** Nhà đã mở thì vào tiếp; chưa mở thì chỉ chủ nhà (home = { ownerName, items }) mới mở được. */
  findHome(roomId, home) {
    const existing = this.rooms.get(roomId);
    if (existing) return existing.isFull ? null : existing;
    if (!home || this.homeCount() >= this.maxHomes) return null;
    const room = new HomeRoom(ownerOfHomeRoom(roomId), home.ownerName, home.items);
    this.rooms.set(room.id, room);
    return room;
  }

  join(playerId, profile, preferredId, home = null) {
    this.leave(playerId);
    const room = this.findRoom(preferredId, home);
    if (!room) return null;
    const player = room.addPlayer(playerId, profile);
    this.playerRooms.set(playerId, room.id);
    return { room, player };
  }

  getRoomOf(playerId) {
    return this.rooms.get(this.playerRooms.get(playerId)) ?? null;
  }

  leave(playerId) {
    const room = this.getRoomOf(playerId);
    if (!room) return null;
    room.removePlayer(playerId);
    this.playerRooms.delete(playerId);
    if (room.size === 0) this.rooms.delete(room.id);
    return room;
  }

  stats() {
    return {
      online: this.playerRooms.size,
      capacity: this.capacity * this.maxRooms,
      rooms: [...this.rooms.values()].filter((r) => r.kind === 'island').map((r) => r.info()),
    };
  }
}
