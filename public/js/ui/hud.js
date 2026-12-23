// Toàn bộ DOM của Lobby và HUD. Mọi chữ từ người chơi đều gán qua textContent.
import { DEFAULT_APPEARANCE, EMOTES, NICKNAME, PALETTES } from '../../../shared/config.js';
import { createChat } from './chat.js';
import { createConsent } from './consent.js';

const $ = (id) => document.getElementById(id);
const STORAGE_KEY = 'dao-chill-profile';
const PART_LABELS = { hair: 'tóc', shirt: 'áo', pants: 'quần' };

function loadProfile() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY)) ?? {}; } catch { return {}; }
}
function saveProfile(profile) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(profile)); } catch { /* không sao */ }
}

export function createUI(actions) {
  const saved = loadProfile();
  const appearance = { ...DEFAULT_APPEARANCE };
  for (const part of Object.keys(PALETTES)) {
    if (PALETTES[part].includes(saved.appearance?.[part])) appearance[part] = saved.appearance[part];
  }

  const nickname = $('nickname');
  nickname.maxLength = NICKNAME.MAX;
  nickname.value = typeof saved.nickname === 'string' ? saved.nickname : '';

  // Bảng màu
  for (const [part, colors] of Object.entries(PALETTES)) {
    const box = $(`palette-${part}`);
    box.setAttribute('role', 'radiogroup');
    colors.forEach((color, i) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'swatch';
      button.style.setProperty('--c', color);
      button.setAttribute('role', 'radio');
      button.setAttribute('aria-label', `Màu ${PART_LABELS[part]} ${i + 1}`);
      button.setAttribute('aria-checked', String(appearance[part] === color));
      button.addEventListener('click', () => {
        appearance[part] = color;
        for (const other of box.children) other.setAttribute('aria-checked', String(other === button));
        actions.onAppearance({ ...appearance });
      });
      box.append(button);
    });
  }

  const consent = createConsent();
  $('lobby-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const problem = consent.problem();
    if (problem) { $('lobby-error').textContent = problem; return; }
    consent.save();
    const profile = { nickname: nickname.value.trim(), appearance: { ...appearance } };
    saveProfile(profile);
    nickname.blur();
    actions.onEnter(profile);
  });

  // Nút bấm bằng chuột/chạm thì nhả focus, để phím Space không bấm lại nút.
  $('hud').addEventListener('click', (e) => {
    const button = e.target.closest('button');
    if (button && e.detail > 0) button.blur();
  });

  $('sound').addEventListener('click', () => {
    const on = actions.onSound();
    $('sound').textContent = on ? '🔊' : '🔇';
    $('sound').setAttribute('aria-pressed', String(on));
    $('sound').setAttribute('aria-label', on ? 'Tắt tiếng sóng biển' : 'Bật tiếng sóng biển');
  });
  $('leave').addEventListener('click', () => actions.onLeave());
  $('jump').addEventListener('pointerdown', (e) => { e.preventDefault(); actions.onJump(); });

  // Emote
  const panel = $('emote-panel');
  const emoteToggle = $('emote-toggle');
  const setPanel = (open) => {
    panel.hidden = !open;
    emoteToggle.setAttribute('aria-expanded', String(open));
  };
  // Hành động đôi mở từ thẻ người chơi, không nằm ở bảng emote.
  Object.entries(EMOTES).filter(([, info]) => !info.pair).forEach(([type, info], i) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.title = `Phím ${i + 1}`;
    button.textContent = info.icon;
    const label = document.createElement('span');
    label.textContent = info.label;
    button.append(label);
    button.addEventListener('click', () => { actions.onEmote(type); setPanel(false); });
    panel.append(button);
  });
  emoteToggle.addEventListener('click', () => setPanel(panel.hidden));
  $('scene').addEventListener('pointerdown', () => { setPanel(false); $('chat-input').blur(); });

  let toastTimer = 0;
  function toast(message) {
    const el = $('toast');
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2800);
  }

  const chat = createChat({
    toast,
    onSend: actions.onChat,
    onSendPrivate: actions.onPrivate,
    onToggleBlock: actions.onToggleBlock,
    onName: actions.onName,
    onReport: actions.onReportOpen,
  });

  let hintTimer = 0;

  return {
    toast,
    chat,
    openChat: chat.focus,
    getAppearance: () => ({ ...appearance }),
    /** Màu vừa đổi trong tủ đồ: lưu lại để lần sau vào sảnh vẫn đúng màu này. */
    setColors(colors) {
      for (const part of Object.keys(PALETTES)) {
        if (!PALETTES[part].includes(colors?.[part])) continue;
        appearance[part] = colors[part];
        [...$(`palette-${part}`).children].forEach((button, i) => button.setAttribute('aria-checked', String(PALETTES[part][i] === colors[part])));
      }
      saveProfile({ ...loadProfile(), appearance: { ...appearance } });
      actions.onAppearance({ ...appearance });
    },
    showDemo() { $('demo-note').hidden = false; $('demo-tag').hidden = false; },
    ready() {
      $('loading').classList.add('done');
      $('lobby').hidden = false;
    },
    fail(message) { $('loading-text').textContent = message; },
    setBusy(busy) {
      $('enter').disabled = busy;
      $('enter').textContent = busy ? 'ĐANG CẬP BẾN…' : 'VÀO ĐẢO NGAY';
    },
    setConsentRequired: (on) => consent.setRequired(on),
    resetConsent: () => consent.reset(),
    adoptConsent: (value) => consent.adopt(value),
    setError(message) { $('lobby-error').textContent = message ?? ''; },
    setLobbyOnline(n) {
      $('lobby-online').textContent = n > 0 ? `${n} người đang chơi trên đảo` : 'Đảo đang chờ bạn';
    },
    showLobby() {
      $('hud').hidden = true;
      $('lobby').hidden = false;
      document.activeElement?.blur();
    },
    showGame(room) {
      document.activeElement?.blur(); // Trả bàn phím về cho game
      $('lobby').hidden = true;
      $('hud').hidden = false;
      $('room-name').textContent = room.name;
      this.setOnline(room.online);
      chat.reset();
      setPanel(false);
      const hint = $('hint');
      hint.textContent = document.body.classList.contains('touch')
        ? 'Cần gạt để đi · Vuốt để xoay · Lại gần đồ vật hay bạn bè sẽ hiện nút hành động'
        : 'WASD đi · Shift chạy · E hành động · F chơi cùng bạn · B balo · Enter chat · 1–4 emote';
      hint.classList.remove('gone');
      clearTimeout(hintTimer);
      hintTimer = setTimeout(() => hint.classList.add('gone'), 8000);
    },
    setOnline(n) { $('online-count').textContent = String(n); },
    addMessage: chat.addPublic,
    addSystem: chat.addSystem,
  };
}
