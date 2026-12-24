// Điểm khởi động client: dựng cảnh, vòng lặp game, đồng bộ người chơi.
import './ui/icons.js'; // Đổi mọi emoji thành icon SVG cùng một phong cách
import * as THREE from 'three';
import { EMOTES, EVENTS, MOVEMENT, NET } from '../../shared/config.js';
import { clampToWalkable, groundHeight } from '../../shared/world.js';
import { createActivities } from './activities.js';
import { createOceanAudio } from './audio.js';
import { createCameraRig } from './controls/cameraRig.js';
import { createInput } from './controls/input.js';
import { createCatchFx } from './entities/catchFx.js';
import { Character } from './entities/Character.js';
import { createEffects } from './entities/effects.js';
import { createFishingGear } from './entities/fishingGear.js';
import { createInteractions } from './interactions.js';
import { createCooking } from './cooking.js';
import { createFriends } from './friends.js';
import { createDaily } from './daily.js';
import { createHome } from './home.js';
import { createAdmin } from './admin.js';
import { canPublicChat, LEGAL } from '../../shared/legal.js';
import { createMessages } from './messages.js';
import { GRAPHICS, LEVELS, loadSettings, saveSettings, startLevel } from './settings.js';
import { createTutorial } from './tutorial.js';
import { createNet } from './net.js';
import { createActivityUI } from './ui/activityUI.js';
import { createUI } from './ui/hud.js';
import { createLabels } from './ui/labels.js';
import { createPhoto } from './photo.js';
import { Pet } from './entities/Pet.js';
import { createMinigame } from './minigame.js';
import { createRain } from './world/weather.js';
import { PHASES } from '../../shared/sky.js';
import { createAuthUI } from './ui/authUI.js';
import { createEnvironment } from './world/environment.js';
import { createGarden } from './world/garden.js';
import { createIsland } from './world/island.js';
import { createProps } from './world/props.js';

const JUMP_SPEED = 5.4;
const GRAVITY = 16;
const PLAYER_RADIUS = 0.3;

const $ = (id) => document.getElementById(id);
const canvas = $('scene');
const audio = createOceanAudio();

const settings = loadSettings();
let autoLevel = startLevel();
const state = { mode: 'lobby', selfId: null, profile: null, joining: false, roomId: null };
const players = new Map(); // id -> { character, nickname, target, heartTimer, dustTimer }
const self = { vy: 0, grounded: true, lastSent: null, sendTimer: 0, lastEmoteAt: 0 };

let net;
let input;
let activities;
let interactions;
let messages;
let friends;
let cooking;
let daily;
let home;
let admin;
let photo;
let authUI;
let minigame;
const activityUI = createActivityUI({
  onPlant: (plot, type) => activities.plant(plot, type),
  onShop: (action) => activities.shop(action),
  onPress: () => activities.press(),
  onHold: (source, held) => activities.setHold(source, held),
  onStopFishing: () => activities.cancel(),
  onAsk: (id, type) => interactions.ask(id, type),
  onGift: (id, item) => interactions.gift(id, item),
  onAnswer: (accept) => (friends.pending() ? friends.answer(accept) : interactions.answer(accept)),
  onFriendAsk: (id) => friends.ask(id),
  onFriendGo: (friend) => friends.go(friend),
  onFriendRemove: (id) => friends.remove(id),
  getFriends: () => friends?.list() ?? [],
  getRoomId: () => state.roomId,
  onBookClaim: (page) => claimBook(page),
  getHome: () => ({ inHome: home?.inHome() ?? false, isOwner: home?.isOwner() ?? false, items: home?.items() ?? [] }),
  onHomeGo: () => home.goHome(),
  onHomeOut: () => home.goOut(),
  onHomeBuy: (id) => home.buy(id),
  onHomePlace: (id) => home.place(id),
  onHomeAccess: (access) => home.setAccess(access),
  getSelfProfileId: () => activities.state.profile?.id,
  isDemo: () => Boolean(net.isDemo),
  getAge: () => activities.state.profile?.age ?? null,
  getAccount: () => authUI?.username() ?? null,
  onAccountOpen: (mode) => authUI.open(mode),
  onLogout: () => logout(),
  onExportData: async () => {
    const result = await net.exportData();
    if (!result.ok) { ui.toast(result.error); return; }
    const blob = new Blob([JSON.stringify(result.data, null, 2)], { type: 'application/json' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'dao-chill-du-lieu-cua-toi.json';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 4000);
    ui.toast('Đã tải dữ liệu của bạn.');
  },
  onDeleteData: async () => {
    const result = await net.deleteData();
    if (!result.ok) { ui.toast(result.error); return false; }
    for (const key of ['dao-chill-token', 'dao-chill-room', 'dao-chill-consent', 'dao-chill-profile', 'dao-chill-account']) { try { localStorage.removeItem(key); } catch { /* không sao */ } }
    try { sessionStorage.clear(); } catch { /* không sao */ }
    location.reload();
    return true;
  },
  adminSupported: () => admin?.supported() ?? false,
  getAdmin: () => admin.state,
  onAdminLogin: (token) => admin.login(token),
  onAdminLogout: () => admin.logout(),
  onAdminRefresh: () => admin.refresh(),
  onAdminAudit: () => admin.loadAudit(),
  onAdminAct: (body) => admin.act(body),
  onAdminGo: (roomId) => goToRoom(roomId, (result) => ui.toast(`🛡️ Bạn đang ở ${result.room.name}`)),
  getDaily: () => daily?.status() ?? null,
  onDailyClaim: () => daily.claim(),
  onDailyOpen: () => daily.refresh(),
  onQuestClaim: async (index) => {
    const result = await net.questClaim(index);
    if (result.profile) activities.setProfile(result.profile);
    if (result.ok) {
      ui.toast(`🧭 ${result.message}`);
      ui.addSystem(`🧭 ${result.message}`);
      audio.sfx(result.bonus ? 'gift' : 'pick');
    } else if (result.error) ui.toast(result.error);
  },
  onCook: (recipe) => cooking.start(recipe),
  onCookTake: () => cooking.take(),
  onCookStop: () => cooking.cancel(),
  onReport: (id, reason, note) => messages.report(id, reason, note),
  getSettings: () => settings,
  onSetting: (key, value) => changeSetting(key, value),
  onReplayTutorial: () => startTutorial(true),
  onDm: (id) => messages.open(id),
  onToggleBlock: (id) => messages.toggleBlock(id),
  getPeople: () => messages.people(),
  getAppearance: () => me()?.appearance ?? ui.getAppearance(),
  onTryOn: (item) => {
    const player = me();
    if (player) player.character.setAppearance(item ? { ...player.appearance, [item.slot]: item.id } : player.appearance);
  },
  onGameStart: () => minigame.start(),
  onPet: async (payload) => {
    const result = await net.pet(payload);
    if (result.profile) activities.setProfile(result.profile);
    if (!result.ok) ui.toast(result.error);
    else if (payload.action === 'adopt') { ui.toast(result.message); audio.sfx('gift'); }
    return result;
  },
  onWear: async (payload) => {
    const result = await net.wear(payload);
    if (!result.ok) ui.toast(result.error);
    else if (payload.action === 'buy') { ui.toast('Đã mua! Mặc thử xem có hợp không nhé 💖'); audio.sfx('gift'); }
    else if (payload.action === 'colors') ui.setColors(result.appearance);
    return result;
  },
});
const ui = createUI({
  onEnter: enter,
  onLeave: leave,
  onAppearance: (appearance) => preview?.setAppearance(appearance),
  onChat: async (text) => {
    const result = await net.sendChat(text);
    if (result.ok && result.notice) ui.toast(result.notice);
    else if (result.ok && result.filtered) ui.toast('Một số từ đã được che.');
    return result;
  },
  onReportOpen: (id) => messages.openReport(id),
  onPrivate: (id, text) => messages.send(id, text),
  onToggleBlock: (id) => messages.toggleBlock(id),
  onName: (id) => messages.open(id),
  onEmote: doEmote,
  onJump: jump,
  onSound: () => audio.toggle(),
});

let renderer;
try {
  // Khử răng cưa tốn GPU nên tắt ở chế độ thấp hoặc tiết kiệm pin (đổi khi tải lại trang)
  const lowStart = settings.quality === 'low' || (settings.quality === 'auto' && autoLevel === 'low') || settings.saver;
  renderer = new THREE.WebGLRenderer({ canvas, antialias: !lowStart, powerPreference: settings.saver ? 'low-power' : 'high-performance' });
} catch (error) {
  ui.fail('Thiết bị này chưa bật được đồ họa 3D (WebGL). Hãy thử trình duyệt khác.');
  throw error;
}
const small = Math.min(window.innerWidth, window.innerHeight) < 700;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap; // Kết hợp shadow.radius cho viền mềm

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 700);
const environment = createEnvironment(scene, { shadowSize: small ? 1024 : 2048 });
const rain = createRain(scene);
const island = createIsland(scene);
const garden = createGarden(scene, island.colliders);
const effects = createEffects(scene);
const catchFx = createCatchFx(scene);
const props = createProps(scene, { colliders: island.colliders, effects });
const rig = createCameraRig(camera);
const labels = createLabels($('labels'));

const preview = new Character(ui.getAppearance());
preview.group.position.copy(rig.lobbySpot);
scene.add(preview.group);

function resize() {
  const width = window.innerWidth;
  const height = window.innerHeight;
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.fov = width < height ? 60 : 50;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);

/** Trên điện thoại dọc, bảng tủ đồ che nửa dưới màn hình: đẩy hình lên để còn thấy nhân vật mặc thử. */
let viewShift = 0;
function updateViewShift(dt) {
  const phone = window.innerWidth <= 760 && window.innerHeight > window.innerWidth;
  const kind = activityUI.sheet()?.kind;
  const target = phone && (kind === 'wardrobe' || kind === 'home') ? 0.24 : 0;
  viewShift += (target - viewShift) * Math.min(1, dt * 9);
  if (viewShift < 0.002 && target === 0) {
    if (camera.view?.enabled) camera.clearViewOffset();
    viewShift = 0;
    return;
  }
  const width = window.innerWidth;
  const height = window.innerHeight;
  camera.setViewOffset(width, height, 0, Math.round(height * viewShift), width, height);
}

// ---------- Đồ họa và pin ----------
const currentLevel = () => (settings.quality === 'auto' ? autoLevel : settings.quality);

function applyGraphics() {
  const graphics = GRAPHICS[currentLevel()];
  const ratio = Math.min(window.devicePixelRatio, small ? 1.6 : 2, settings.saver ? 1 : graphics.ratio);
  renderer.setPixelRatio(ratio);
  environment.setShadows(settings.saver ? 0 : graphics.shadow);
  rain.setBudget(settings.saver ? 120 : { high: 900, medium: 520, low: 240 }[currentLevel()] ?? 240);
  resize();
}
applyGraphics();

function changeSetting(key, value) {
  if (!(key in settings)) return;
  settings[key] = value;
  if (key === 'saver') settings.saverAuto = true; // Người chơi đã tự quyết, không tự bật lại
  if (key === 'quality') { autoLevel = startLevel(); perf.sum = 0; perf.n = 0; perf.bad = 0; }
  saveSettings(settings);
  if (key === 'quality' || key === 'saver') applyGraphics();
  if (key === 'publicChat') ui.chat.setPublicEnabled(value);
  activityUI.refresh();
}

// Máy chậm thì tự hạ một bậc (chỉ khi để chế độ Tự động)
const perf = { sum: 0, n: 0, bad: 0, warm: 1 };
function watchPerformance(elapsed) {
  if (settings.quality !== 'auto' || settings.saver || elapsed > 0.5) return; // Tab bị ẩn hoặc khựng một lần thì bỏ qua
  perf.sum += elapsed;
  perf.n += 1;
  if (perf.sum < 3) return;
  const average = perf.sum / perf.n;
  perf.sum = 0;
  perf.n = 0;
  if (perf.warm > 0) { perf.warm -= 1; return; } // Cửa sổ đầu tiên có thể còn đang tải
  perf.bad = average > 1 / 27 ? perf.bad + 1 : 0;
  const next = LEVELS[LEVELS.indexOf(autoLevel) + 1];
  if (perf.bad >= 2 && next) {
    autoLevel = next;
    perf.bad = 0;
    applyGraphics();
    ui.toast('Máy hơi chậm nên mình đã giảm đồ họa cho mượt hơn. Chỉnh lại trong ⚙️.');
  }
}

// Pin yếu và đang không sạc thì tự bật tiết kiệm pin một lần
navigator.getBattery?.().then((battery) => {
  const check = () => {
    if (settings.saver || settings.saverAuto || battery.charging || battery.level > 0.2) return;
    settings.saver = true;
    settings.saverAuto = true;
    saveSettings(settings);
    applyGraphics();
    activityUI.refresh();
    ui.toast('Pin yếu: đã bật tiết kiệm pin. Tắt lại trong ⚙️.');
  };
  battery.addEventListener('levelchange', check);
  battery.addEventListener('chargingchange', check);
  check();
}).catch(() => {});

// ---------- Hướng dẫn ----------
const tutorial = createTutorial({
  getPosition: () => players.get(state.selfId)?.character.group.position,
  onFinish: () => { settings.tutorialDone = true; saveSettings(settings); },
});
function startTutorial(force = false) {
  if (state.mode !== 'game' || (!force && settings.tutorialDone)) return;
  $('hint').classList.add('gone');
  tutorial.start();
}

// ---------- Người chơi ----------
function addPlayer(data) {
  removePlayer(data.id);
  const character = new Character(data.appearance);
  character.group.position.set(data.x, data.y, data.z);
  character.group.rotation.y = data.ry;
  character.anim = data.anim;
  if (data.emote) character.setEmote(data.emote.type, data.emote.elapsed, data.emote);
  character.drink = (data.drink ?? 0) / 1000;
  character.setFishing(data.fishing);
  scene.add(character.group);
  const player = { admin: Boolean(data.admin), character, nickname: data.nickname, appearance: data.appearance, shirt: data.appearance.shirt, target: { ...data }, heartTimer: 0, dustTimer: 0 };
  players.set(data.id, player);
  syncPet(player, data.appearance.pet);
  labels.add(data.id, character, data.nickname, data.id === state.selfId, player.admin);
  return player;
}

/** Thú cưng đi cùng: tạo / đổi / bỏ theo diện mạo mà máy chủ gửi. */
function syncPet(player, type) {
  if (player.pet?.type === type || (!player.pet && !type)) return;
  player.pet?.dispose();
  player.pet = type ? new Pet(type) : null;
  if (player.pet) scene.add(player.pet.group);
}

function removePlayer(id) {
  players.get(id)?.pet?.dispose();
  players.get(id)?.gear?.dispose();
  players.get(id)?.character.dispose();
  players.delete(id);
  labels.remove(id);
}

function clearPlayers() {
  [...players.keys()].forEach(removePlayer);
  effects.clear();
  catchFx.clear();
}

/** Nhảy sang đảo của một người bạn đang online. */
async function claimBook(page) {
  const result = await net.claimBook(page);
  if (result.profile) activities.setProfile(result.profile);
  if (result.ok) { ui.toast(result.message); ui.addSystem(`📖 ${result.message}`); audio.sfx('gift'); }
  else if (result.error) ui.toast(result.error);
}

/** Chuyển sang một phòng khác (đảo của bạn, nhà riêng). Bị từ chối kiểu "ở lại" thì không rời chỗ cũ. */
async function goToRoom(roomId, onDone) {
  if (state.joining || state.mode !== 'game') return;
  state.joining = true;
  const result = await net.join(state.profile, roomId);
  state.joining = false;
  if (!result.ok) {
    if (result.stay) { ui.toast(result.error); return; }
    leave();
    ui.setError(result.error);
    return;
  }
  startSession(result);
  onDone?.(result);
}

function visitFriend(friend) {
  ui.toast(`Đang đến ${friend.room.name}…`);
  return goToRoom(friend.room.id, (result) => ui.toast(result.room.id === friend.room.id ? `Bạn đã đến ${result.room.name} chơi với ${friend.name} 🏝️` : `${friend.room.name} vừa đầy nên bạn được xếp sang ${result.room.name}.`));
}

// ---------- Vào / rời đảo ----------
async function enter(profile) {
  if (state.joining) return;
  state.joining = true;
  state.profile = profile;
  ui.setBusy(true);
  ui.setError('');
  const result = await net.join(profile);
  state.joining = false;
  ui.setBusy(false);
  if (!result.ok) {
    if (result.needConsent) ui.resetConsent();
    ui.setError(result.error);
    if (result.needLogin) authUI.open('login');
    return;
  }
  startSession(result);
}

/** Nhắc nghỉ ngơi sau mỗi LEGAL.breakMinutes phút chơi liên tục (mọi lứa tuổi), tính từ lúc vào game. */
let breakTimer = 0;
function startBreakReminder() {
  if (breakTimer) return;
  let hours = 0;
  breakTimer = setInterval(() => {
    if (state.mode !== 'game') return;
    hours += 1;
    const text = hours === 1
      ? '⏰ Bạn đã chơi được 1 giờ rồi. Đứng dậy vươn vai, uống nước và nhìn xa cho đỡ mỏi mắt nhé!'
      : `⏰ Bạn đã chơi ${hours} giờ liền rồi. Nghỉ một lát cho khỏe nhé!`;
    ui.toast(text);
    ui.addSystem(text);
  }, LEGAL.breakMinutes * 60_000);
}
function stopBreakReminder() { clearInterval(breakTimer); breakTimer = 0; }

function startSession({ account, selfId, room, players: list, chat, profile, garden: plots, world, blocked, notice, daily: dailyStatus }) {
  clearPlayers();
  input.reset();
  authUI.sync(account);
  state.selfId = selfId;
  state.roomId = room.id;
  state.mode = 'game';
  preview.group.visible = false;
  list.forEach(addPlayer);
  Object.assign(self, { vy: 0, grounded: true, lastSent: null });
  const me = players.get(selfId);
  me.character.group.rotation.y = 0;
  rig.snapBehind(me.character.group.position);
  ui.showGame(room);
  ui.chat.setPublicEnabled(settings.publicChat);
  ui.chat.setLocked(!canPublicChat(profile.age));
  startBreakReminder();
  perf.sum = 0; perf.n = 0; perf.bad = 0; perf.warm = 1;
  messages.join(blocked);
  activities.join({ profile, garden: plots });
  interactions.join(world);
  friends.join();
  cooking.reset();
  daily.join(dailyStatus);
  home.join(world);
  admin.join();
  chat.filter((m) => settings.publicChat && !messages.isBlocked(m.playerId)).forEach((m) => ui.addMessage(m, m.playerId === selfId, true));
  ui.addSystem(`Chào ${me.nickname}, bạn đã cập bến ${room.name}!`);
  ui.addSystem('Mới: 💌 nhắn riêng. Bấm số người online ở góc trên, hoặc bấm tên ai đó trong khung chat.');
  ui.addSystem('Lại gần bạn bè hay đồ vật để tương tác · ⚽ sân bóng ở sau lưng.');
  if (notice) { ui.toast(notice); ui.addSystem(notice); }
  startTutorial();
}

/** Đăng xuất: rời đảo, thu hồi phiên, xóa bản ghi đồng ý trên máy này (máy dùng chung không để lại gì của người trước). */
async function logout() {
  if (state.mode === 'game') leave();
  await net.logout();
  authUI.forget();
  ui.resetConsent();
  ui.toast('Đã đăng xuất. Hẹn gặp lại bạn trên đảo!');
}

function leave() {
  activities.reset();
  interactions.reset();
  messages.reset();
  friends.reset();
  cooking.reset();
  daily.reset();
  home.reset();
  admin.reset();
  photo?.exit();
  minigame?.exit();
  stopBreakReminder();
  tutorial.stop();
  net.leave();
  state.mode = 'lobby';
  state.selfId = null;
  state.roomId = null;
  clearPlayers();
  input.reset();
  preview.setAppearance(ui.getAppearance());
  preview.group.visible = true;
  ui.showLobby();
}

// ---------- Hành động ----------
const me = () => players.get(state.selfId);

function jump() {
  if (state.mode !== 'game') return;
  if (activities.isBusy()) { activities.press(); return; }
  if (!self.grounded) return;
  self.vy = JUMP_SPEED;
  self.grounded = false;
  const { character } = me();
  if (character.emote && character.emote.type !== 'heart') character.setEmote(null);
  for (let i = 0; i < 6; i += 1) effects.puff(character.group.position, 1.4);
}

function doEmote(type) {
  const player = me();
  const now = performance.now();
  if (!player || !EMOTES[type] || activities.isLocked() || now - self.lastEmoteAt < 500) return;
  self.lastEmoteAt = now;
  const { character } = player;
  // Bấm lại emote đang giữ (nhảy múa, ngồi) để tắt.
  const next = character.emote?.type === type && EMOTES[type].duration === 0 ? null : type;
  if (next && next !== 'heart') {
    activities.cancel();
    character.anim = 'idle';
  }
  sendMove(character, true); // Gửi vị trí trước, tránh gói di chuyển muộn hủy mất emote
  character.setEmote(next);
  net.sendEmote(next);
}

/** Chế độ chụp ảnh: chọn dáng đứng. null = đứng yên (tắt emote đang giữ). */
function poseNow(type) {
  const player = me();
  if (!player) return;
  const current = player.character.emote?.type;
  if (!type) {
    if (current && EMOTES[current]?.duration === 0) doEmote(current);
    return;
  }
  if (current === type && EMOTES[type].duration === 0) return;
  doEmote(type);
}

function sendMove(character, force = false) {
  const p = character.group.position;
  const move = { x: p.x, y: p.y, z: p.z, ry: character.group.rotation.y, anim: character.anim };
  const last = self.lastSent;
  const changed = !last || last.anim !== move.anim
    || Math.hypot(move.x - last.x, move.y - last.y, move.z - last.z) > 0.01
    || Math.abs(move.ry - last.ry) > 0.02;
  if (!changed) return;
  if (!force && self.sendTimer > 0) return;
  self.sendTimer = 1 / NET.SEND_RATE;
  self.lastSent = move;
  net.sendMove(move);
}

function turnToward(current, target, amount) {
  const delta = Math.atan2(Math.sin(target - current), Math.cos(target - current));
  return current + delta * amount;
}

function collide(position) {
  for (const c of island.colliders) {
    const dx = position.x - c.x;
    const dz = position.z - c.z;
    const min = c.r + PLAYER_RADIUS;
    const d = Math.hypot(dx, dz);
    if (d < min && d > 1e-4) {
      position.x = c.x + (dx / d) * min;
      position.z = c.z + (dz / d) * min;
    }
  }
  const inside = clampToWalkable(position.x, position.z);
  position.x = inside.x;
  position.z = inside.z;
}

function updateSelf(dt) {
  const { character } = me();
  const group = character.group;
  const control = input.read();
  let anim = 'idle';

  if (control.moving && !activities.isLocked()) {
    activities.cancel();
    const speed = (control.run ? MOVEMENT.RUN_SPEED : MOVEMENT.WALK_SPEED) * interactions.speed();
    const sin = Math.sin(rig.yaw);
    const cos = Math.cos(rig.yaw);
    const dx = cos * control.x - sin * control.y;
    const dz = -sin * control.x - cos * control.y;
    group.position.x += dx * speed * dt;
    group.position.z += dz * speed * dt;
    group.rotation.y = turnToward(group.rotation.y, Math.atan2(dx, dz), 1 - Math.exp(-15 * dt));
    anim = control.run ? 'run' : 'walk';
    if (character.emote && character.emote.type !== 'heart') character.setEmote(null);
  }
  if (!character.parked) collide(group.position);

  const ground = groundHeight(group.position.x, group.position.z);
  if (!self.grounded) {
    self.vy -= GRAVITY * dt;
    group.position.y += self.vy * dt;
    if (group.position.y <= ground && self.vy <= 0) {
      group.position.y = ground;
      self.grounded = true;
      self.vy = 0;
      for (let i = 0; i < 8; i += 1) effects.puff(group.position, 1.2);
    } else {
      anim = 'jump';
    }
  }
  if (self.grounded) group.position.y = THREE.MathUtils.damp(group.position.y, ground, 28, dt);

  character.anim = anim;
  self.sendTimer -= dt;
  sendMove(character);
  interactions.touchBall(anim === 'walk' || anim === 'run');
}

/** Nội suy tuyến tính (lerp) về trạng thái mới nhất nhận từ server. */
function updateRemote(player, dt) {
  const { character, target } = player;
  const group = character.group;
  const amount = 1 - Math.exp(-12 * dt);
  const gap = Math.hypot(target.x - group.position.x, target.z - group.position.z);
  if (gap > 8) group.position.set(target.x, target.y, target.z);
  group.position.x = THREE.MathUtils.lerp(group.position.x, target.x, amount);
  group.position.y = THREE.MathUtils.lerp(group.position.y, target.y, amount);
  group.position.z = THREE.MathUtils.lerp(group.position.z, target.z, amount);
  group.rotation.y = turnToward(group.rotation.y, target.ry, amount);
  character.anim = target.anim === 'idle' && gap > 0.18 ? 'walk' : target.anim;
}

function updatePlayers(dt) {
  for (const [id, player] of players) {
    const { character } = player;
    if (id === state.selfId) updateSelf(dt);
    else updateRemote(player, dt);
    const p = character.group.position;
    const ground = groundHeight(p.x, p.z);
    character.strain = player.fightView?.tension ?? (character.fishing?.fight ? 0.55 : 0);
    character.update(dt, ground);
    player.pet?.update(dt, p, { ry: character.group.rotation.y, sitting: character.emote?.type === 'sit', excited: character.emote?.type === 'dance' || character.emote?.type === 'heart' || character.anim === 'jump' });
    if (character.fishing) {
      player.gear ??= createFishingGear(scene, character, effects);
      player.gear.update(dt, performance.now() / 1000, player.fightView ?? null);
    } else if (player.gear) {
      player.gear.dispose();
      player.gear = null;
    }

    player.dustTimer -= dt;
    const onSand = !(Math.abs(p.x) <= 1.6 && p.z >= 25) && p.y > -0.05;
    if ((character.anim === 'walk' || character.anim === 'run') && onSand && player.dustTimer <= 0) {
      player.dustTimer = character.anim === 'run' ? 0.09 : 0.17;
      effects.puff(p, character.anim === 'run' ? 1.15 : 0.7);
    }
    player.heartTimer -= dt;
    if (character.emote?.type === 'heart' && player.heartTimer <= 0) {
      player.heartTimer = 0.22;
      effects.heart(p);
    }
  }
}

// ---------- Mạng ----------
function bindNetwork() {
  net.on(EVENTS.JOINED, ({ player, online }) => {
    if (state.mode !== 'game') return;
    addPlayer(player);
    ui.setOnline(online);
    ui.addSystem(`${player.nickname} vừa cập bến.`);
    messages.arrived();
  });
  net.on(EVENTS.LEFT, ({ id, online }) => {
    const player = players.get(id);
    if (!player) return;
    ui.addSystem(`${player.nickname} đã rời đảo.`);
    removePlayer(id);
    messages.left(id);
    ui.setOnline(online);
  });
  net.on(EVENTS.SNAPSHOT, ({ players: rows }) => {
    for (const [id, x, y, z, ry, anim] of rows) {
      const player = players.get(id);
      if (player && id !== state.selfId) Object.assign(player.target, { x, y, z, ry, anim });
    }
  });
  net.on(EVENTS.APPEARANCE, ({ id, appearance }) => {
    const player = players.get(id);
    if (!player) return;
    player.appearance = appearance;
    player.shirt = appearance.shirt;
    player.character.setAppearance(appearance);
    syncPet(player, appearance.pet);
    if (id === state.selfId) activityUI.refresh();
    else if (state.mode === 'game') effects.heart(player.character.group.position); // Ai đó vừa thay đồ mới
  });
  net.on(EVENTS.EMOTE, ({ id, type, seat }) => {
    if (id !== state.selfId) players.get(id)?.character.setEmote(type, 0, { seat });
  });
  net.on(EVENTS.CORRECT, ({ x, y, z }) => {
    me()?.character.group.position.set(x, y, z);
    self.lastSent = null;
  });
  net.on(EVENTS.CHAT_MESSAGE, (message) => {
    if (state.mode !== 'game' || !settings.publicChat || messages.isBlocked(message.playerId)) return;
    ui.addMessage(message, message.playerId === state.selfId);
    labels.say(message.playerId, '', undefined, '', message.text);
  });
  net.on(EVENTS.KICKED, ({ message }) => {
    if (state.mode !== 'game') return;
    leave();
    ui.setError(message);
  });
  net.on(EVENTS.QUEST_DONE, ({ text }) => {
    if (state.mode !== 'game') return;
    ui.toast(`🧭 Xong nhiệm vụ: ${text}. Mở Balo để nhận thưởng!`);
    audio.sfx('gift');
  });
  net.on(EVENTS.NOTICE, ({ text }) => {
    if (state.mode === 'game') ui.addSystem(`📢 ${text}`);
    ui.toast(`📢 ${text}`);
  });
  net.onDisconnect(() => { if (state.mode === 'game') ui.toast('Mất kết nối, đang thử lại…'); });
  net.onReconnect(async () => {
    if (state.mode !== 'game') return;
    const result = await net.join(state.profile);
    if (result.ok) startSession(result);
    else { leave(); ui.setError(result.error); }
  });
}

async function refreshLobby() {
  if (state.mode !== 'lobby') return;
  const status = await net.status();
  if (status) ui.setLobbyOnline(status.online);
}

// ---------- Ngày đêm và thời tiết ----------
const skyWatch = { at: 0, phase: null, kind: null };
const WEATHER_NOTES = { rain: '🌧️ Trời bắt đầu mưa. Tiếng mưa rơi nghe thật thư giãn!', cloudy: '☁️ Mây kéo về, trời âm u dần.', clear: '🌤️ Mưa tạnh, trời quang trở lại.' };
const PHASE_NOTES = { dawn: '🌅 Bình minh lên rồi, một ngày mới trên đảo!', day: '☀️ Trời sáng hẳn rồi.', sunset: '🌇 Hoàng hôn buông xuống, ngắm biển nhé!', night: '🌙 Đêm xuống, trăng và sao lên rồi.' };
function watchSky(time) {
  if (time - skyWatch.at < 2) return;
  skyWatch.at = time;
  const { phase, weather } = environment.sky;
  const first = skyWatch.phase === null;
  if (state.mode === 'game' && !photo?.active && !first) {
    if (phase !== skyWatch.phase) ui.toast(PHASE_NOTES[phase] ?? PHASES[phase]);
    else if (weather.kind !== skyWatch.kind) ui.toast(WEATHER_NOTES[weather.kind]);
  }
  skyWatch.phase = phase;
  skyWatch.kind = weather.kind;
}

// ---------- Vòng lặp ----------
function start() {
  net = createNet();
  if (net.isDemo) { ui.showDemo(); ui.setConsentRequired(false); }
  input = createInput({
    canvas,
    joystick: $('joystick'),
    knob: $('stick'),
    camera: rig,
    isPlaying: () => state.mode === 'game' && !minigame?.active,
    onJump: jump,
    onEmoteKey: (i) => doEmote(Object.keys(EMOTES)[i]),
    onChatKey: () => ui.openChat(),
    onAction: () => (cooking.active() ? cooking.take() : activities.primary()),
    onHold: (source, held) => activities.setHold(source, held),
    onBag: () => activityUI.toggleBag(),
    onEscape: () => { activityUI.closeSheet(); activities.cancel(); },
    onBuddy: () => { if (!activities.isFishing()) activityUI.openBuddy(); },
    onAnswer: (accept) => (friends.pending() ? friends.answer(accept) : interactions.answer(accept)),
  });
  activities = createActivities({
    net,
    hud: ui,
    view: activityUI,
    labels,
    players,
    selfId: () => state.selfId,
    flushMove: (character) => sendMove(character, true),
    onCast: (spot) => rig.frameFishing(spot.yaw),
    sfx: audio.sfx,
    catchFx,
    nearby: () => home.context() ?? cooking.context() ?? interactions.context(),
  });
  interactions = createInteractions({
    net,
    hud: ui,
    view: activityUI,
    labels,
    players,
    selfId: () => state.selfId,
    flushMove: (character) => sendMove(character, true),
    sfx: audio.sfx,
    effects,
    props,
    island,
    onProfile: activities.setProfile,
    stopFishing: () => activities.cancel(),
    isFishing: activities.isFishing,
  });
  messages = createMessages({
    net,
    hud: ui,
    view: activityUI,
    labels,
    players,
    selfId: () => state.selfId,
    sfx: audio.sfx,
    dismissInvite: interactions.dismiss,
  });
  cooking = createCooking({
    net,
    hud: ui,
    view: activityUI,
    labels,
    players,
    selfId: () => state.selfId,
    flushMove: (character) => sendMove(character, true),
    sfx: audio.sfx,
    effects,
    onProfile: (profile) => activities.setProfile(profile),
  });
  admin = createAdmin({
    net,
    hud: ui,
    view: activityUI,
    onBadge: (id, on) => {
      const player = players.get(id);
      if (!player) return;
      player.admin = on;
      labels.setAdmin(id, player.nickname, on);
      if (on && id !== state.selfId) ui.addSystem(`🛡️ Quản trị viên ${player.nickname} đang trực trên đảo.`);
    },
  });
  home = createHome({
    net,
    hud: ui,
    view: activityUI,
    props,
    players,
    selfId: () => state.selfId,
    profileId: () => activities.state.profile?.id,
    onProfile: (profile) => activities.setProfile(profile),
    sfx: audio.sfx,
    goTo: (roomId) => goToRoom(roomId, (result) => ui.toast(`Bạn đã về ${result.room.name} 🏠`)),
    goOut: () => goToRoom(undefined, () => ui.toast('Bạn đã ra đảo công cộng 🏝️')),
  });
  authUI = createAuthUI({
    net,
    toast: (text) => ui.toast(text),
    adoptConsent: (value) => ui.adoptConsent(value),
    onChange: () => activityUI.refreshAccount(),
  });
  authUI.onLogoutClick(() => logout());
  minigame = createMinigame({
    net,
    hud: ui,
    audio,
    canStart: () => !activities.isFishing() && !activities.isLocked() && !cooking.active() && !photo?.active,
    onChange: (on) => { if (on) { activityUI.closeSheet(); input.reset(); } },
    onProfile: (profile) => activities.setProfile(profile),
  });
  photo = createPhoto({
    renderer,
    scene,
    camera,
    rig,
    environment,
    canvas,
    hud: ui,
    audio,
    getFacing: () => me()?.character.group.rotation.y ?? 0,
    canStart: () => !activities.isFishing() && !activities.isLocked() && !cooking.active(),
    onPose: poseNow,
    onChange: (on) => { if (on) { activityUI.closeSheet(); $('emote-panel').hidden = true; } },
  });
  daily = createDaily({
    net,
    hud: ui,
    view: activityUI,
    onProfile: (profile) => activities.setProfile(profile),
    sfx: audio.sfx,
    tutorialActive: () => !settings.tutorialDone,
  });
  friends = createFriends({
    net,
    hud: ui,
    view: activityUI,
    selfId: () => state.selfId,
    roomId: () => state.roomId,
    visit: visitFriend,
    sfx: audio.sfx,
  });
  bindNetwork();
  refreshLobby();
  setInterval(refreshLobby, 8000);

  const timer = new THREE.Timer();
  timer.connect(document);
  let lastFrame = 0;
  renderer.setAnimationLoop((timestamp) => {
    if (settings.saver && timestamp - lastFrame < 31) return; // Tiết kiệm pin: tối đa ~30 khung hình/giây
    lastFrame = timestamp;
    timer.update(timestamp);
    const elapsed = timer.getDelta();
    const dt = Math.min(elapsed, 0.05);
    const time = timer.getElapsed();
    island.update(time);
    if (state.mode === 'lobby') {
      const yaw = rig.updateLobby(time, dt);
      preview.group.rotation.y = yaw + Math.sin(time * 0.7) * 0.45;
      preview.update(dt, rig.lobbySpot.y);
    } else {
      watchPerformance(elapsed);
      updatePlayers(dt);
      tutorial.update();
      if (me()) rig.update(dt, me().character.group.position, activities.isFishing());
      activities.update(Math.min(elapsed, 0.25)); // Giằng co chạy theo giờ thật
      interactions.update();
      friends.update();
      cooking.update();
      home.update();
    }
    garden.update(time, activities.state.plots, activities.state.profile?.id);
    effects.update(dt);
    catchFx.update(dt);
    props.update(dt, time);
    environment.update(time, dt, camera);
    rain.update(dt, camera, environment.sky.weather.rain);
    audio.setRain(environment.sky.weather.rain);
    watchSky(time);
    updateViewShift(dt);
    renderer.render(scene, camera);
    labels.update(camera);
  });
  ui.ready();
}

start();
