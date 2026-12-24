// Cấu hình dùng chung cho cả server và client.
// Client import trực tiếp: import { EVENTS } from '/shared/config.js';

export const EVENTS = Object.freeze({
  // Client -> Server
  JOIN: 'player:join',
  LEAVE: 'player:leave',
  MOVE: 'player:move',
  CHAT_SEND: 'chat:send',
  DM_SEND: 'dm:send',           // { to, text }
  DM_BLOCK: 'dm:block',         // { id, blocked }
  REPORT: 'player:report',      // { id, reason, note }
  FISH_CAST: 'fish:cast',
  FISH_REEL: 'fish:reel',
  FISH_DONE: 'fish:done',       // { ticks, toggles } sau khi giằng co xong
  FISH_CANCEL: 'fish:cancel',
  GARDEN_ACT: 'garden:act',     // { action: 'plant' | 'water' | 'harvest', plot, type? }
  SHOP_ACT: 'shop:act',         // { action: 'sell' | 'rod' | 'drink' }
  SOCIAL_ASK: 'social:ask',     // { to, type }
  SOCIAL_REPLY: 'social:reply', // { from, accept }
  GIFT: 'social:gift',          // { to, item }
  SIT: 'world:sit',             // { seat }
  PALM_ACT: 'world:palm',       // { palm }
  SHELL_ACT: 'world:shell',     // { slot }
  COOK_ACT: 'cook:act',         // { action: 'start' | 'take' | 'cancel', recipe? }
  BUG_ACT: 'world:bug',         // { spot }
  BALL_KICK: 'ball:kick',       // { strong }
  FRIEND_LIST: 'friend:list',   // -> { ok, friends: [{ id, name, online, room }] }
  FRIEND_ASK: 'friend:ask',     // { to } (id kết nối, cùng đảo)
  FRIEND_REPLY: 'friend:reply', // { from, accept }
  FRIEND_REMOVE: 'friend:remove', // { id }
  HOME_ACT: 'home:act',         // { action: 'buy' | 'place' | 'pickup' | 'access', id?, index?, access? }
  BOOK_CLAIM: 'book:claim',     // { page } -> { ok, message, profile }
  DAILY_INFO: 'daily:info',     // -> { ok, daily }
  DAILY_CLAIM: 'daily:claim',   // -> { ok, message, daily, profile }
  QUEST_CLAIM: 'quest:claim',   // { index } -> { ok, message, coins, profile }
  WARDROBE_ACT: 'wardrobe:act', // { action: 'buy' | 'equip' | 'colors', slot?, id?, colors? }
  // Hai chiều
  EMOTE: 'player:emote',
  // Server -> Client
  HOME_STATE: 'home:state',     // { items }
  HOME_KICK: 'home:kick',       // { message } chủ nhà rời đi hoặc khóa cửa
  JOINED: 'player:joined',
  LEFT: 'player:left',
  SNAPSHOT: 'world:snapshot',
  CORRECT: 'player:correct',
  CHAT_MESSAGE: 'chat:message',
  DM_MESSAGE: 'dm:message',     // { from, to, nickname, text, at } chỉ gửi cho người nhận
  KICKED: 'player:kicked',      // { message } máy chủ sắp ngắt kết nối bạn
  QUEST_DONE: 'quest:done',     // { id, text, icon } một nhiệm vụ vừa đủ số lần, chỉ gửi cho chủ hồ sơ
  NOTICE: 'server:notice',      // { text } thông báo của quản trị viên
  ACCOUNT_EXPORT: 'account:export', // {} tải dữ liệu của chính mình
  GAME_START: 'game:start',         // {} -> { ok, seed, duration, left, rewarded }
  GAME_FINISH: 'game:finish',       // { score } -> { ok, reward, left, best, profile }
  PET_ACT: 'pet:act',               // { action: 'adopt' | 'set', id } nhận nuôi / chọn thú cưng đi cùng (id null = cho nghỉ)
  AUTH_REGISTER: 'auth:register',   // { username, password, token } -> { ok, username, token (mã phiên mới) }
  AUTH_LOGIN: 'auth:login',         // { username, password } -> { ok, username, token, consent }
  AUTH_LOGOUT: 'auth:logout',       // { token } thu hồi phiên của thiết bị này
  AUTH_PASSWORD: 'auth:password',   // { token, oldPassword, newPassword } đổi mật khẩu, đăng xuất thiết bị khác
  ACCOUNT_DELETE: 'account:delete', // { confirm: 'XOA' } xóa hẳn dữ liệu của mình
  ADMIN_LOGIN: 'admin:login',   // { token } đăng nhập quản trị viên ngay trong game
  ADMIN_ACT: 'admin:act',       // { action, ... } mọi thao tác quản trị; server kiểm tra quyền mỗi lần
  ADMIN_ALERT: 'admin:alert',   // { reports, text } báo cáo mới, chỉ gửi cho quản trị viên
  ADMIN_BADGE: 'admin:badge',   // { id, admin } huy hiệu quản trị bên cạnh tên
  DM_BLOCKED: 'dm:blocked',     // { ids } những người mình đang chặn đang ở trên đảo
  PROFILE: 'profile:update',
  PLAYER_ACTION: 'player:action',
  FISH_NIBBLE: 'fish:nibble',
  FISH_BITE: 'fish:bite',
  FISH_FIGHT: 'fish:fight',
  FISH_END: 'fish:end',
  FISH_CAUGHT: 'fish:caught',
  GARDEN_STATE: 'garden:state',
  SOCIAL_INVITE: 'social:invite', // { from, nickname, type, ms }
  SOCIAL_RESULT: 'social:result', // { message, closeInvite? }
  SOCIAL_PLAY: 'social:play',     // { type, players: [{ id, partner, mirror, x, y, z, ry }] }
  GIFTED: 'social:gifted',        // { from, to, item }
  PALM_SHAKE: 'world:shake',      // { id, palm, drop }
  SHELLS_STATE: 'world:shells',   // { remaining: [ms] }
  COOK_STATE: 'cook:state',       // { id, recipe | null, result? } ai đó đang nấu / vừa nấu xong
  COOK_END: 'cook:end',           // { result, message, profile } server kết thúc lượt nấu của bạn (cháy, bỏ dở)
  BUGS_STATE: 'world:bugs',       // { bugs: [{ type, ms }] }
  PLAYER_DRINK: 'player:drink',   // { id, ms }
  FRIEND_REQUEST: 'friend:request', // { from, nickname, ms }
  FRIEND_STATUS: 'friend:status',   // { friend } đổi trạng thái / mới kết bạn · { removed: id }
  APPEARANCE: 'player:appearance', // { id, appearance } ai đó đổi trang phục
  BALL_STATE: 'ball:state',
  BALL_GOAL: 'ball:goal',         // { id, nickname }
});

export const NET = Object.freeze({
  TICK_RATE: 15,          // Số lần server phát snapshot mỗi giây
  SEND_RATE: 15,          // Số lần client nên gửi vị trí mỗi giây
  ROOM_CAPACITY: 24,      // Mặc định; máy chủ đọc ROOM_CAPACITY / MAX_ROOMS từ môi trường
  MAX_ROOMS: 20,
});

export const MOVEMENT = Object.freeze({
  WALK_SPEED: 3.5,
  RUN_SPEED: 6.5,
  SERVER_MAX_SPEED: 9,    // Trần chống dịch chuyển tức thời (có dư cho độ trễ)
  BURST_SECONDS: 2,       // Cho phép gói tin dồn cục sau khi mạng khựng
  MIN_Y: -1,
  MAX_Y: 8,
  MAX_JUMP: 1.3,          // Độ cao tối đa so với mặt đất mà server chấp nhận (nhảy thật ~0,9)
  MAX_AIR_MS: 1600,       // Ở trên không lâu hơn thì coi như đã đáp xuống
});

export const ANIMATIONS = Object.freeze(['idle', 'walk', 'run', 'jump']);

// duration = 0: giữ nguyên cho tới khi người chơi di chuyển hoặc tắt.
export const EMOTES = Object.freeze({
  wave:  { label: 'Vẫy tay', icon: '👋', duration: 2500 },
  dance: { label: 'Nhảy múa', icon: '💃', duration: 0 },
  sit:   { label: 'Ngồi xuống', icon: '🪑', duration: 0 },
  heart: { label: 'Thả tim', icon: '💖', duration: 3000 },
  // Hành động đôi: chỉ bắt đầu khi người kia đồng ý. pair = khoảng cách đứng.
  highfive: { label: 'Đập tay', icon: '✋', duration: 1900, pair: 1.1, ask: 'muốn đập tay với bạn' },
  hug:      { label: 'Ôm một cái', icon: '🤗', duration: 3000, pair: 0.74, ask: 'muốn ôm bạn một cái' },
  duet:     { label: 'Nhảy đôi', icon: '👯', duration: 9000, pair: 1.3, ask: 'rủ bạn nhảy đôi' },
});

// Lý do báo cáo người chơi (máy chủ và giao diện dùng chung)
export const REPORT_REASONS = Object.freeze({
  abuse: 'Xúc phạm, quấy rối',
  spam: 'Spam, quảng cáo',
  name: 'Tên không phù hợp',
  cheat: 'Gian lận',
  other: 'Lý do khác',
});

export const NICKNAME = Object.freeze({ MIN: 2, MAX: 16 });

export const CHAT = Object.freeze({
  MAX_LENGTH: 120,
  HISTORY_SIZE: 30,
  BUBBLE_MS: 6000,
});

export const PALETTES = Object.freeze({
  hair:  ['#5C4033', '#2F2A36', '#F6C177', '#FF9EB5', '#A7C7E7', '#C3AED6'],
  shirt: ['#FF8FAB', '#FFD166', '#8ECAE6', '#B5E48C', '#CDB4DB', '#FFFFFF'],
  pants: ['#457B9D', '#6D597A', '#F4A261', '#52B788', '#8D99AE', '#E5989B'],
});

export const DEFAULT_APPEARANCE = Object.freeze({
  hair: PALETTES.hair[0],
  shirt: PALETTES.shirt[0],
  pants: PALETTES.pants[0],
});

export const ISLAND_NAMES = Object.freeze([
  'Đảo Dừa', 'Đảo San Hô', 'Đảo Nắng', 'Đảo Vỏ Sò', 'Đảo Hải Âu',
]);
