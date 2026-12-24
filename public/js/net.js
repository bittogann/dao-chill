// Lớp mạng duy nhất của client. Phần còn lại của game không biết tới Socket.io.
import { io } from '/socket.io/socket.io.esm.min.js';
import { EVENTS } from '../../shared/config.js';
import { readConsent } from './ui/consent.js';

const read = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key, value) => { try { localStorage.setItem(key, value); } catch { /* chế độ riêng tư */ } };

/** Chìa khóa bí mật để server nhận ra bạn khi quay lại (không cần đăng nhập). */
const newToken = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join(''); // chạy được cả trên http trong mạng LAN
function identity() {
  let token = read('dao-chill-token');
  if (!/^[a-f0-9]{32}$/.test(token ?? '')) {
    token = newToken();
    write('dao-chill-token', token);
  }
  return token;
}

export function createNet() {
  const socket = io();
  let token = identity(); // Mã khách, hoặc mã phiên do máy chủ cấp khi đăng nhập
  const setToken = (value) => { token = value; write('dao-chill-token', value); };
  const emit = (event, data) => { if (socket.connected) socket.emit(event, data); };

  async function request(event, data) {
    try {
      return await socket.timeout(6000).emitWithAck(event, data);
    } catch {
      return { ok: false, error: 'Không kết nối được tới đảo. Kiểm tra mạng rồi thử lại.' };
    }
  }

  async function connected() {
    if (socket.connected) return;
    socket.connect();
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, 4000);
      socket.once('connect', () => { clearTimeout(timer); resolve(); });
    });
  }

  return {
    isDemo: false,
    on: (event, handler) => socket.on(event, handler),
    onDisconnect: (handler) => socket.on('disconnect', handler),
    onReconnect: (handler) => socket.io.on('reconnect', handler),
    async join(profile, roomId = read('dao-chill-room')) {
      // Sau khi bị mời ra, kết nối đã đóng: mở lại để vào đảo tiếp
      await connected();
      const result = await request(EVENTS.JOIN, { ...profile, token, roomId, consent: readConsent() });
      if (result.ok && result.room.id.startsWith('island-')) write('dao-chill-room', result.room.id); // Nhà riêng không phải đảo "cũ" để mở lại
      return result;
    },
    async register(username, password) {
      await connected();
      const result = await request(EVENTS.AUTH_REGISTER, { username, password, token });
      if (result.ok) setToken(result.token);
      return result;
    },
    async login(username, password) {
      await connected();
      const result = await request(EVENTS.AUTH_LOGIN, { username, password });
      if (result.ok) setToken(result.token);
      return result;
    },
    /** Thu hồi phiên trên máy chủ (nếu được) rồi quay về một mã khách mới, không còn dính tới tài khoản. */
    async logout() {
      try { await connected(); await request(EVENTS.AUTH_LOGOUT, { token }); } catch { /* vẫn đăng xuất phía máy này */ }
      setToken(newToken());
      write('dao-chill-room', '');
    },
    changePassword: async (oldPassword, newPassword) => { await connected(); return request(EVENTS.AUTH_PASSWORD, { token, oldPassword, newPassword }); },
    cast: (power) => request(EVENTS.FISH_CAST, { power }),
    reel: () => emit(EVENTS.FISH_REEL),
    fishDone: (report) => emit(EVENTS.FISH_DONE, report),
    cancelFish: () => emit(EVENTS.FISH_CANCEL),
    garden: (action) => request(EVENTS.GARDEN_ACT, action),
    shop: (action) => request(EVENTS.SHOP_ACT, { action }),
    exportData: () => request(EVENTS.ACCOUNT_EXPORT, {}),
    deleteData: () => request(EVENTS.ACCOUNT_DELETE, { confirm: 'XOA' }),
    adminLogin: (token) => request(EVENTS.ADMIN_LOGIN, { token }),
    admin: (payload) => request(EVENTS.ADMIN_ACT, payload),
    home: (payload) => request(EVENTS.HOME_ACT, payload),
    claimBook: (page) => request(EVENTS.BOOK_CLAIM, { page }),
    dailyInfo: () => request(EVENTS.DAILY_INFO, {}),
    dailyClaim: () => request(EVENTS.DAILY_CLAIM, {}),
    questClaim: (index) => request(EVENTS.QUEST_CLAIM, { index }),
    gameStart: () => request(EVENTS.GAME_START, {}),
    gameFinish: (score) => request(EVENTS.GAME_FINISH, { score }),
    pet: (payload) => request(EVENTS.PET_ACT, payload),
    wear: (payload) => request(EVENTS.WARDROBE_ACT, payload),
    friendList: () => request(EVENTS.FRIEND_LIST, {}),
    friendAsk: (to) => request(EVENTS.FRIEND_ASK, { to }),
    friendReply: (from, accept) => request(EVENTS.FRIEND_REPLY, { from, accept }),
    friendRemove: (id) => request(EVENTS.FRIEND_REMOVE, { id }),
    socialAsk: (to, type) => request(EVENTS.SOCIAL_ASK, { to, type }),
    socialReply: (from, accept) => request(EVENTS.SOCIAL_REPLY, { from, accept }),
    gift: (to, item) => request(EVENTS.GIFT, { to, item }),
    sit: (seat) => request(EVENTS.SIT, { seat }),
    shakePalm: (palm) => request(EVENTS.PALM_ACT, { palm }),
    pickShell: (slot) => request(EVENTS.SHELL_ACT, { slot }),
    catchBug: (spot) => request(EVENTS.BUG_ACT, { spot }),
    cook: (action, recipe) => request(EVENTS.COOK_ACT, { action, recipe }),
    kick: (strong) => emit(EVENTS.BALL_KICK, { strong }),
    leave: () => emit(EVENTS.LEAVE),
    sendMove: (move) => emit(EVENTS.MOVE, move),
    sendEmote: (type) => emit(EVENTS.EMOTE, { type }),
    sendChat: (text) => request(EVENTS.CHAT_SEND, { text }),
    dm: (to, text) => request(EVENTS.DM_SEND, { to, text }),
    report: (id, reason, note) => request(EVENTS.REPORT, { id, reason, note }),
    block: (id, blocked) => request(EVENTS.DM_BLOCK, { id, blocked }),
    async status() {
      try {
        return await (await fetch('/api/status')).json();
      } catch {
        return null;
      }
    },
  };
}
