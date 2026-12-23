// Khung chat: kênh chung và các cuộc trò chuyện riêng. Mỗi kênh giữ tin, bản nháp và số tin chưa đọc.

/** Chữ do người chơi gõ: giữ nguyên, không đổi emoji thành icon. */
const rawText = (text) => { const span = document.createElement('span'); span.dataset.raw = '1'; span.textContent = text; return span; };
const $ = (id) => document.getElementById(id);
const ALL = 'all';
const MAX_LINES = 60;

const touch = () => document.body.classList.contains('touch');

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function createChat({ toast, onSend, onSendPrivate, onToggleBlock, onName, onReport }) {
  const root = $('chat');
  const log = $('chat-log');
  const input = $('chat-input');
  const send = $('chat-send');
  const badge = $('chat-badge');
  const tabs = $('chat-tabs');
  const bar = $('chat-private');
  const barBlock = $('chat-block');
  const channels = new Map();
  let active = ALL;
  let idleTimer = 0;
  let publicOn = true;
  let locked = false; // Chế độ an toàn cho bé dưới 13 tuổi: không chat chung

  const channel = (id, name) => ({ id, name, lines: [], draft: '', unread: 0, gone: false, blocked: false });
  const current = () => channels.get(active);
  const visible = () => !touch() || root.classList.contains('open');
  const reading = (id) => id === active && visible();
  const toBottom = () => { log.scrollTop = log.scrollHeight; };

  function wake() {
    root.classList.remove('idle');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => root.classList.add('idle'), 5000);
  }

  function count(n) {
    return n > 9 ? '9+' : String(n);
  }

  function renderTabs() {
    const total = [...channels.values()].reduce((sum, c) => sum + c.unread, 0);
    badge.hidden = total === 0;
    badge.textContent = count(total);
    tabs.hidden = channels.size < 2;
    const focused = tabs.contains(document.activeElement) ? document.activeElement.dataset.key : null;
    const scrolled = tabs.scrollLeft;
    tabs.replaceChildren(...[...channels.values()].map((c) => {
      const wrap = el('span', `chat-tab${c.id === ALL ? '' : ' private'}${c.id === active ? ' on' : ''}${c.gone ? ' gone' : ''}`);
      const pick = el('button', 'pick');
      pick.type = 'button';
      pick.dataset.key = c.id;
      pick.setAttribute('role', 'tab');
      pick.setAttribute('aria-selected', String(c.id === active));
      pick.append(el('span', 'tab-name', c.id === ALL ? 'Chung' : `💌 ${c.name}`));
      if (c.unread) pick.append(el('b', '', count(c.unread)));
      pick.addEventListener('click', () => select(c.id));
      wrap.append(pick);
      if (c.id !== ALL && c.id === active) {
        const close = el('button', 'close', '✕');
        close.type = 'button';
        close.setAttribute('aria-label', `Đóng cuộc trò chuyện với ${c.name}`);
        close.addEventListener('click', () => remove(c.id));
        wrap.append(close);
      }
      return wrap;
    }));
    if (focused) [...tabs.querySelectorAll('.pick')].find((b) => b.dataset.key === focused)?.focus();
    // Giữ chỗ đang cuộn, nhưng tab đang mở phải luôn nằm trong tầm nhìn.
    const on = tabs.querySelector('.chat-tab.on');
    if (on) tabs.scrollLeft = Math.min(on.offsetLeft, Math.max(scrolled, on.offsetLeft + on.offsetWidth - tabs.clientWidth));
  }

  /** Ô nhập và thanh trên cùng đổi theo kênh đang mở, để không gửi nhầm chỗ. */
  function renderInput() {
    const c = current();
    const secret = c.id !== ALL;
    root.classList.toggle('private', secret);
    bar.hidden = !secret;
    input.disabled = c.gone || c.blocked || (!secret && (!publicOn || locked));
    send.disabled = input.disabled;
    if (!secret) {
      input.placeholder = locked ? 'Chat chung tắt ở chế độ an toàn cho bé dưới 13 tuổi' : !publicOn ? 'Chat chung đang tắt (bật lại trong ⚙️)' : touch() ? 'Nhập tin nhắn…' : 'Nhấn Enter để chat';
      return;
    }
    $('chat-report').hidden = c.gone;
    $('chat-private-text').textContent = `🔒 Riêng với ${c.name}`;
    barBlock.textContent = c.blocked ? 'Bỏ chặn' : '🚫 Chặn';
    barBlock.hidden = c.gone;
    input.placeholder = c.gone ? 'Bạn ấy đã rời đảo' : c.blocked ? 'Đã chặn' : 'Tin nhắn riêng…';
  }

  function select(id) {
    if (!channels.has(id)) return;
    if (id !== active) {
      if (current()) current().draft = input.value;
      active = id;
      input.value = current().draft;
      log.replaceChildren(...current().lines);
    }
    if (visible()) current().unread = 0;
    renderTabs();
    renderInput();
    toBottom();
    wake();
  }

  function remove(id) {
    channels.delete(id);
    if (active !== id) { renderTabs(); return; }
    active = ALL;
    input.value = current().draft;
    log.replaceChildren(...current().lines);
    select(ALL);
  }

  function append(c, li) {
    c.lines.push(li);
    if (c.lines.length > MAX_LINES) c.lines.shift().remove();
    if (c.id !== active) return;
    const stick = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
    log.append(li);
    if (stick) toBottom();
  }

  function system(c, text) {
    append(c, el('li', 'system', text));
  }

  function ensure(id, name) {
    let c = channels.get(id);
    if (!c) {
      c = channel(id, name);
      channels.set(id, c);
      system(c, `Chỉ bạn và ${name} thấy cuộc trò chuyện này. Tin nhắn sẽ mất khi bạn rời đảo.`);
    }
    return c;
  }

  function focus() {
    root.classList.add('open');
    current().unread = 0;
    wake();
    renderTabs(); // Sau khi mở khung thì mới đo được vị trí tab
    input.focus();
    toBottom();
  }

  function reset() {
    channels.clear();
    channels.set(ALL, channel(ALL, 'Chung'));
    active = ALL;
    input.value = '';
    log.replaceChildren();
    root.classList.remove('open');
    renderTabs();
    renderInput();
    wake();
  }

  $('chat-toggle').addEventListener('click', () => {
    if (!root.classList.toggle('open')) return;
    current().unread = 0;
    renderTabs();
    toBottom();
  });
  barBlock.addEventListener('click', () => onToggleBlock(active));
  $('chat-report').addEventListener('click', () => onReport(active));
  input.addEventListener('blur', wake);
  input.addEventListener('keydown', (e) => { if (e.key === 'Escape') input.blur(); });
  $('chat-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const c = current();
    const text = input.value.trim();
    if (!text) { input.blur(); return; }
    input.value = '';
    if (!touch()) input.blur(); // Gửi xong đi tiếp ngay
    const result = await (c.id === ALL ? onSend(text) : onSendPrivate(c.id, text));
    if (result.ok || channels.get(c.id) !== c) return;
    // Trả lại bản nháp đúng kênh đã gửi, kể cả khi đã chuyển sang kênh khác.
    if (active !== c.id) c.draft ||= text;
    else input.value ||= text;
    toast(result.error);
  });

  reset();

  return {
    reset,
    focus,
    /** Tắt hoặc bật chat chung; chat riêng không bị ảnh hưởng. */
    setLocked(on) {
      locked = on;
      renderInput();
    },
    setPublicEnabled(on) {
      publicOn = on;
      renderInput();
    },
    addPublic({ playerId, nickname, text, admin }, mine, silent = false) {
      const c = channels.get(ALL);
      const li = el('li', `${mine ? 'mine' : ''}${admin ? ' admin' : ''}`.trim());
      const shown = admin ? `🛡️ ${nickname}` : nickname;
      let who;
      if (mine) who = el('b', '', `${shown}: `);
      else {
        who = el('button', 'who', `${shown}: `);
        who.type = 'button';
        who.title = `Nhắn riêng cho ${nickname}`;
        who.addEventListener('click', () => onName(playerId));
      }
      li.append(who, rawText(text));
      append(c, li);
      if (silent) return;
      wake();
      if (!mine && !reading(ALL)) { c.unread += 1; renderTabs(); }
    },
    addSystem(text) {
      system(channels.get(ALL), text);
      wake();
    },
    /** Thêm một tin riêng. Trả về true nếu người chơi đang nhìn đúng cuộc trò chuyện đó. */
    addPrivate(id, name, text, mine) {
      const c = ensure(id, name);
      const li = el('li', mine ? 'mine' : '');
      li.append(el('b', '', mine ? 'Bạn: ' : `${c.name}: `), rawText(text));
      append(c, li);
      const seen = reading(id);
      if (!mine && !seen) c.unread += 1;
      renderTabs();
      wake();
      return seen;
    },
    openPrivate(id, name, blocked) {
      ensure(id, name).blocked = blocked;
      root.classList.add('open');
      select(id);
      focus();
    },
    setBlocked(id, blocked) {
      const c = channels.get(id);
      if (!c || c.blocked === blocked) return;
      c.blocked = blocked;
      system(c, blocked ? `Bạn đã chặn ${c.name}.` : `Bạn đã bỏ chặn ${c.name}.`);
      if (id === active) renderInput();
    },
    setGone(id) {
      const c = channels.get(id);
      if (!c || c.gone) return;
      c.gone = true;
      system(c, `${c.name} đã rời đảo.`);
      renderTabs();
      if (id === active) renderInput();
    },
  };
}
