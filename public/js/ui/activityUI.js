// Giao diện cho câu cá, balo, bảng chọn phôi nấm và quầy thu mua.
import { ECONOMY, FARM, FISH, FISHING, ITEMS, MUSHROOMS } from '../../../shared/activities.js';
import { EMOTES, PALETTES, REPORT_REASONS } from '../../../shared/config.js';
import { owns, SLOTS, WARDROBE } from '../../../shared/cosmetics.js';
import { GATHER } from '../../../shared/interactions.js';
import { haveFor, planIngredients, RECIPES } from '../../../shared/cooking.js';
import { DISHES } from '../../../shared/dishes.js';
import { bagValue } from '../../../shared/economy.js';
import { FURNITURE, HOME, stockCount } from '../../../shared/home.js';
import { AGE_LABELS, canDm } from '../../../shared/legal.js';
import { BOOK, BOOK_ALL, bookProgress, PAGE_IDS } from '../../../shared/collection.js';
import { BUG_TABLE } from '../../../shared/bugs.js';
import { PETS } from '../../../shared/pets.js';
import { GAME, ITEMS as GAME_ITEMS, playsLeft } from '../../../shared/minigame.js';
import { QUEST_COUNT } from '../../../shared/quests.js';

const $ = (id) => document.getElementById(id);

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function option({ icon, title, detail, side, color, disabled, onClick }) {
  const button = el('button', 'option');
  button.type = 'button';
  button.disabled = Boolean(disabled);
  const badge = el('span', 'option-icon', icon);
  if (color) badge.style.background = color;
  const text = el('span', 'option-text');
  text.append(el('strong', '', title), el('small', '', detail));
  button.append(badge, text, el('span', 'option-side', side));
  button.addEventListener('click', onClick);
  return button;
}

const FISHING_TEXT = {
  aim: 'Bấm NÉM khi vạch vào vùng vàng',
  pending: 'Đang ném…',
  wait: 'Đang chờ cá… đừng giật vội',
  nibble: 'Cá đang rỉa mồi… khoan đã!',
  bite: 'CẮN CÂU RỒI! Giật ngay!',
  fight: 'Dính câu! Chuẩn bị…',
};
const BUTTON_TEXT = { aim: 'NÉM!', fight: 'GIỮ ĐỂ KÉO' };

export function createActivityUI(actions) {
  let profile = null;
  let giftOn = false;  // Có quà đăng nhập chưa nhận
  let questOn = false; // Có thưởng nhiệm vụ chưa nhận
  const showBadge = () => $('wallet').classList.toggle('has-gift', giftOn || questOn);
  let current = null; // { kind: 'bag' | 'plant' | 'shop', plot? }
  let action = null;
  let catchTimer = 0;
  const sheet = $('sheet');
  const body = $('sheet-body');

  function bagRows() {
    const rows = Object.entries(profile.bag).filter(([id]) => ITEMS[id]);
    if (!rows.length) return [el('p', 'empty', 'Balo đang trống. Thả câu, trồng nấm, rung dừa hoặc nhặt đồ biển nhé.')];
    const list = el('ul', 'items');
    for (const [id, count] of rows) {
      const li = el('li');
      li.append(el('span', '', `${ITEMS[id].icon} ${ITEMS[id].name} × ${count}`), el('b', '', `${ITEMS[id].price * count} 🐚`));
      list.append(li);
    }
    return [list];
  }

  function renderBag() {
    const nodes = [el('p', 'summary', `🐚 ${profile.coins} vỏ sò · ${profile.rod ? 'Cần câu xịn' : 'Cần câu tre'}`), ...bagRows()];
    const home = actions.getHome();
    nodes.push(option({ icon: '🏠', title: 'Nhà riêng', detail: home.inHome ? (home.isOwner ? 'Trang trí đảo của bạn, mời bạn bè tới chơi' : 'Đang đi thăm nhà bạn bè') : 'Về đảo riêng, bày đồ trang trí, mời bạn bè', side: '›', onClick: () => open({ kind: 'home' }) }));
    const gift = actions.getDaily();
    nodes.push(option({ icon: '🎁', title: 'Quà mỗi ngày', detail: gift?.claimable ? 'Hôm nay có quà chưa nhận!' : gift ? `Chuỗi ${gift.count} ngày · mai quay lại nhé` : 'Đăng nhập mỗi ngày để nhận quà', side: gift?.claimable ? '❗' : '›', onClick: () => { open({ kind: 'daily' }); actions.onDailyOpen(); } }));
    const quests = profile.quests;
    const open3 = quests ? quests.quests.filter((q) => !q.claimed).length : QUEST_COUNT;
    nodes.push(option({ icon: '🧭', title: 'Nhiệm vụ hôm nay', detail: !quests ? 'Làm nhiệm vụ nhận thêm vỏ sò' : quests.ready ? `Có ${quests.ready} phần thưởng chưa nhận!` : open3 ? `Còn ${open3}/${QUEST_COUNT} nhiệm vụ · mỗi ngày một bộ mới` : 'Đã xong hết hôm nay, mai quay lại nhé', side: quests?.ready ? '❗' : '›', onClick: () => open({ kind: 'quests' }) }));
    nodes.push(option({ icon: '👗', title: 'Tủ đồ', detail: 'Thay tóc, mũ, áo, phụ kiện đã mua', side: '›', onClick: () => open({ kind: 'wardrobe', shop: false }) }));
    const pet = profile.pets?.active;
    nodes.push(option({ icon: pet ? PETS[pet].icon : '🐾', title: 'Thú cưng', detail: pet ? `${PETS[pet].name} đang đi cùng bạn` : 'Nhận nuôi bạn đồng hành, đi theo bạn khắp đảo', side: '›', onClick: () => open({ kind: 'pets' }) }));
    nodes.push(option({ icon: '🎮', title: 'Trò chơi nhỏ', detail: 'Hứng dừa kiếm vỏ sò', side: '›', onClick: () => open({ kind: 'games' }) }));
    const book = bookProgress(profile);
    const ready = book.pages.some((p) => p.complete && !p.claimed) || (book.all.ready && !book.all.claimed);
    nodes.push(option({ icon: '📖', title: 'Sổ sưu tầm', detail: `${book.found}/${book.total} loài${ready ? ' · có thưởng chưa nhận!' : ''}`, side: ready ? '❗' : '›', onClick: () => open({ kind: 'book' }) }));
    nodes.push(el('p', 'where', 'Từ chỗ cập bến: 🎣 cầu cảng và ⚽ sân bóng ở sau lưng · 🍄 vườn nấm bên phải · 🏪 quầy nước dừa bên trái · 👗 Tiệm Xinh bên phải · 🔥 lửa trại phía trước.'));
    return ['Balo của bạn', nodes];
  }

  function renderPlant(plot) {
    const nodes = Object.entries(MUSHROOMS).map(([type, m]) => option({
      icon: m.icon,
      color: m.color,
      title: m.name,
      detail: `Chín sau ${Math.floor(m.grow / 60000)}:${String((m.grow / 1000) % 60).padStart(2, '0')} · bán ${m.price} 🐚`,
      side: m.cost ? `${m.cost} 🐚` : 'Miễn phí',
      disabled: profile.coins < m.cost,
      onClick: () => actions.onPlant(plot, type),
    }));
    nodes.push(el('p', 'where', `Tối đa ${FARM.maxPerPlayer} ô mỗi người. Tưới một lần để nấm chín nhanh hơn.`));
    return ['Chọn phôi nấm', nodes];
  }

  function renderShop() {
    const value = bagValue(profile.bag);
    return ['Quầy nước dừa', [
      el('p', 'summary', `Bạn có 🐚 ${profile.coins} vỏ sò`),
      ...bagRows(),
      option({ icon: '🥥', title: 'Nước dừa mát lạnh', detail: `Cầm trên tay, chạy nhanh hơn ${GATHER.drinkMs / 1000} giây`, side: `${GATHER.drinkCost} 🐚`, disabled: profile.coins < GATHER.drinkCost, onClick: () => actions.onShop('drink') }),
      option({ icon: '💰', title: 'Bán tất cả', detail: 'Mọi thứ trong balo', side: `+${value} 🐚`, disabled: value === 0, onClick: () => actions.onShop('sell') }),
      option({
        icon: '🎣',
        title: 'Cần câu xịn',
        detail: 'Cá cắn nhanh hơn, giật dễ hơn, nhiều cá hiếm',
        side: profile.rod ? 'Đã có' : `${ECONOMY.proRodPrice} 🐚`,
        disabled: profile.rod || profile.coins < ECONOMY.proRodPrice,
        onClick: () => actions.onShop('rod'),
      }),
    ]];
  }

  function renderBuddy({ target, name }) {
    const nodes = Object.entries(EMOTES).filter(([, info]) => info.pair).map(([type, info]) => option({
      icon: info.icon,
      title: info.label,
      detail: 'Bạn ấy đồng ý thì cả hai cùng làm',
      side: 'Mời',
      onClick: () => actions.onAsk(target, type),
    }));
    nodes.unshift(option({ icon: '💌', title: 'Nhắn riêng', detail: 'Chỉ hai bạn thấy', side: '›', onClick: () => actions.onDm(target) }));
    nodes.push(option({ icon: '🎁', title: 'Tặng quà', detail: 'Chọn một món trong balo', side: '›', onClick: () => open({ kind: 'gift', target, name }) }));
    nodes.push(option({ icon: '🤝', title: 'Kết bạn', detail: 'Bạn ấy đồng ý thì hai bạn thấy nhau online và đến đảo của nhau', side: 'Mời', onClick: () => actions.onFriendAsk(target) }));
    return [`Chơi cùng ${name}`, nodes];
  }

  function renderGift({ target, name }) {
    const nodes = Object.entries(profile.bag).filter(([id]) => ITEMS[id]).map(([id, count]) => option({
      icon: ITEMS[id].icon,
      title: ITEMS[id].name,
      detail: `Đang có ${count} · giá ${ITEMS[id].price} 🐚`,
      side: 'Tặng 1',
      onClick: () => actions.onGift(target, id),
    }));
    if (!nodes.length) nodes.push(el('p', 'empty', 'Balo đang trống, chưa có gì để tặng.'));
    return [`Tặng quà cho ${name}`, nodes];
  }

  function personRow({ id, nickname, color, blocked, admin }) {
    const row = el('div', 'person');
    const dot = el('i');
    dot.style.background = color;
    const add = el('button', 'add', '🤝');
    add.type = 'button';
    add.title = 'Kết bạn';
    add.setAttribute('aria-label', `Kết bạn với ${nickname}`);
    add.disabled = blocked;
    add.addEventListener('click', () => actions.onFriendAsk(id));
    const talk = el('button', 'talk', '💌 Nhắn');
    talk.type = 'button';
    talk.disabled = blocked || !canDm(actions.getAge());
    if (!canDm(actions.getAge())) talk.title = 'Nhắn riêng đang tắt ở chế độ an toàn cho bạn dưới 16 tuổi';
    talk.setAttribute('aria-label', `Nhắn riêng cho ${nickname}`);
    talk.addEventListener('click', () => actions.onDm(id));
    const flag = el('button', 'flag', '⚑');
    flag.type = 'button';
    flag.title = 'Báo cáo';
    flag.setAttribute('aria-label', `Báo cáo ${nickname}`);
    flag.addEventListener('click', () => open({ kind: 'report', subject: id, name: nickname }));
    const block = el('button', 'block', blocked ? 'Bỏ chặn' : 'Chặn');
    block.type = 'button';
    block.setAttribute('aria-label', `${blocked ? 'Bỏ chặn' : 'Chặn'} ${nickname}`);
    block.addEventListener('click', () => actions.onToggleBlock(id));
    row.append(dot, el('strong', '', admin ? `🛡️ ${nickname}` : nickname), add, talk, block, flag);
    if (actions.getAdmin?.().on && !admin) {
      const mod = el('button', 'mod', '🛡️');
      mod.type = 'button';
      mod.title = 'Xử lý (quản trị viên)';
      mod.setAttribute('aria-label', `Xử lý ${nickname} với quyền quản trị`);
      mod.addEventListener('click', () => { adminConfirm = null; open({ kind: 'adminPlayer', id, name: nickname }); });
      row.append(mod);
    }
    return row;
  }

  let peopleTab = 'island'; // 'island' | 'friends'
  let confirmRemove = null;

  function friendRow(friend) {
    const row = el('div', 'person friend');
    const dot = el('i', friend.online ? 'on' : 'off');
    const text = el('span', 'friend-text');
    const atHome = friend.online && friend.room.id.startsWith('home-');
    const where = !friend.online ? 'Đang offline' : friend.room.id === actions.getRoomId() ? (atHome ? '🏠 Cùng ở nhà' : '📍 Cùng đảo với bạn') : atHome ? `🏠 ${friend.room.name} · mời bạn vào chơi` : `🟢 ${friend.room.name} · ${friend.room.online}/${friend.room.capacity}`;
    text.append(el('strong', '', friend.name), el('small', '', where));
    const go = el('button', 'talk', atHome ? 'Đến nhà' : 'Đến đảo');
    go.type = 'button';
    go.disabled = !friend.online || friend.room.id === actions.getRoomId();
    go.setAttribute('aria-label', atHome ? `Đến nhà của ${friend.name}` : `Đến đảo của ${friend.name}`);
    go.addEventListener('click', () => { closeSheet(); actions.onFriendGo(friend); });
    const sure = confirmRemove === friend.id;
    const remove = el('button', 'block', sure ? 'Xóa?' : '✕');
    remove.type = 'button';
    remove.title = 'Xóa khỏi danh sách bạn bè';
    remove.setAttribute('aria-label', `Xóa ${friend.name} khỏi danh sách bạn bè`);
    remove.addEventListener('click', () => {
      if (!sure) { confirmRemove = friend.id; render(); return; }
      confirmRemove = null;
      actions.onFriendRemove(friend.id);
    });
    row.append(dot, text, go, remove);
    return row;
  }

  function renderPeople() {
    const people = actions.getPeople();
    const friends = actions.getFriends();
    const tabs = el('div', 'seg two');
    tabs.setAttribute('role', 'tablist');
    for (const [key, label] of [['island', `Trên đảo (${people.length + 1})`], ['friends', `Bạn bè (${friends.filter((f) => f.online).length}/${friends.length})`]]) {
      const button = el('button', peopleTab === key ? 'on' : '', label);
      button.type = 'button';
      button.setAttribute('role', 'tab');
      button.setAttribute('aria-selected', String(peopleTab === key));
      button.addEventListener('click', () => { peopleTab = key; confirmRemove = null; render(); });
      tabs.append(button);
    }
    const nodes = [tabs];
    if (peopleTab === 'friends') {
      if (!friends.length) nodes.push(el('p', 'empty', 'Chưa có bạn nào. Đứng gần ai đó, bấm "Chơi cùng" rồi chọn 🤝 Kết bạn, hoặc bấm 🤝 ở danh sách "Trên đảo".'));
      else {
        nodes.push(...friends.map(friendRow));
        nodes.push(el('p', 'where', 'Bạn bè thấy được bạn đang online ở đảo nào và có thể đến đảo của bạn. Xóa bạn là xóa ở cả hai phía.'));
      }
      return ['Bạn bè', nodes];
    }
    nodes.push(...people.map(personRow));
    if (!people.length) nodes.push(el('p', 'empty', 'Chưa có ai khác trên đảo. Rủ bạn bè vào chơi nhé.'));
    else nodes.push(el('p', 'where', 'Chặn ai thì người đó không nhắn riêng, mời hay tặng quà bạn được, và bạn không thấy tin chat của họ.'));
    return ['Người trên đảo', nodes];
  }

  // Bản nháp báo cáo giữ lại khi giao diện vẽ lại (ví dụ lúc balo thay đổi)
  let draft = { reason: null, note: '' };

  function renderReport({ subject, name }) {
    const nodes = [el('p', 'where', 'Chọn lý do. Quản trị viên sẽ xem lại báo cáo cùng các tin chat chung gần đây của bạn ấy.')];
    for (const [key, label] of Object.entries(REPORT_REASONS)) {
      const row = option({ icon: draft.reason === key ? '✅' : '⚑', title: label, detail: '', side: '', onClick: () => { draft.reason = key; render(); } });
      row.classList.add('compact');
      row.setAttribute('aria-pressed', String(draft.reason === key));
      nodes.push(row);
    }
    const note = el('input', 'report-note');
    note.maxLength = 200;
    note.placeholder = 'Mô tả thêm (không bắt buộc)';
    note.value = draft.note;
    note.setAttribute('aria-label', 'Mô tả thêm');
    note.addEventListener('input', () => { draft.note = note.value; });
    const send = el('button', 'btn-primary', 'Gửi báo cáo');
    send.type = 'button';
    send.disabled = !draft.reason;
    send.addEventListener('click', async () => {
      send.disabled = true;
      const result = await actions.onReport(subject, draft.reason, draft.note);
      if (result?.ok) closeSheet(); else send.disabled = false;
    });
    const block = option({ icon: '🚫', title: 'Chặn người này', detail: 'Không nhận tin nhắn và lời mời của bạn ấy', side: '›', onClick: () => actions.onToggleBlock(subject) });
    block.classList.add('compact');
    nodes.push(note, send, block);
    return [`Báo cáo ${name}`, nodes];
  }

  const toggle = (icon, title, detail, on, set) => option({ icon, title, detail, side: on ? 'Bật' : 'Tắt', onClick: () => set(!on) });

  function renderSettings() {
    const settings = actions.getSettings();
    const seg = el('div', 'seg');
    seg.setAttribute('role', 'radiogroup');
    seg.setAttribute('aria-label', 'Chất lượng đồ họa');
    for (const [key, label] of [['auto', 'Tự động'], ['high', 'Cao'], ['medium', 'Vừa'], ['low', 'Thấp']]) {
      const button = el('button', settings.quality === key ? 'on' : '', label);
      button.type = 'button';
      button.setAttribute('role', 'radio');
      button.setAttribute('aria-checked', String(settings.quality === key));
      button.addEventListener('click', () => actions.onSetting('quality', key));
      seg.append(button);
    }
    return ['Cài đặt', [
      el('h3', '', 'Đồ họa'),
      seg,
      el('p', 'where', 'Tự động sẽ hạ đồ họa nếu máy bị giật. Khử răng cưa chỉ đổi sau khi tải lại trang.'),
      toggle('🔋', 'Tiết kiệm pin', 'Giới hạn 30 khung hình/giây, tắt bóng đổ, giảm độ phân giải', settings.saver, (v) => actions.onSetting('saver', v)),
      toggle('💬', 'Chat chung', 'Tắt để không thấy tin của mọi người. Chat riêng vẫn dùng được', settings.publicChat, (v) => actions.onSetting('publicChat', v)),
      option({ icon: '👤', title: 'Tài khoản', detail: actions.getAccount() ? `Đã đăng nhập: ${actions.getAccount()}` : 'Đang chơi khách. Tạo tài khoản để giữ nhân vật', side: '›', onClick: () => open({ kind: 'account' }) }),
      ...(actions.isDemo() ? [] : [option({ icon: '🔒', title: 'Quyền riêng tư và dữ liệu', detail: 'Điều khoản, tải hoặc xóa dữ liệu của bạn', side: '›', onClick: () => { deleting = false; open({ kind: 'privacy' }); } })]),
      ...(actions.adminSupported() ? [option({ icon: '🛡️', title: 'Quản trị viên', detail: actions.getAdmin().on ? 'Bảng quản trị: báo cáo, người chơi, hình phạt' : 'Đăng nhập bằng mã quản trị', side: '›', onClick: () => { open({ kind: 'admin' }); if (actions.getAdmin().on) actions.onAdminRefresh(); } })] : []),
      option({ icon: '🧭', title: 'Xem lại hướng dẫn', detail: 'Hướng dẫn nhanh cho người mới', side: '›', onClick: () => { closeSheet(); actions.onReplayTutorial(); } }),
    ]];
  }

  function renderCook() {
    const nodes = [el('p', 'summary', '🔥 Bếp lửa trại'), el('p', 'where', 'Cho nguyên liệu vào rồi canh lửa: bấm LẤY RA lúc món vàng ươm để được thưởng thêm. Để lâu quá sẽ cháy!')];
    for (const [id, recipe] of Object.entries(RECIPES)) {
      const dish = DISHES[recipe.dish];
      const ready = planIngredients(profile.bag, id).ok;
      const have = haveFor(profile.bag, id).map((h) => `${h.label} ${h.have}/${h.need}`).join(' · ');
      nodes.push(option({
        icon: dish.icon,
        title: recipe.name,
        detail: `${have} · ${Math.round(recipe.cook / 1000)} giây · bán ${dish.price} 🐚`,
        side: ready ? 'Nấu' : 'Thiếu',
        disabled: !ready,
        onClick: () => actions.onCook(id),
      }));
    }
    nodes.push(el('p', 'where', 'Cá, nấm, nghêu, dừa và ong mật kiếm được khi câu cá, trồng nấm, nhặt đồ biển, rung dừa và bắt côn trùng.'));
    return ['Nấu ăn', nodes];
  }

  // ---------- Tủ đồ / Tiệm Xinh ----------
  const PART_LABELS = { hair: 'Tóc', shirt: 'Áo', pants: 'Quần' };
  let wearTab = 'hat';
  let tryOn = null; // { slot, id }: đang mặc thử một món chưa mua (chỉ mình thấy)

  function setTry(next) {
    tryOn = next;
    actions.onTryOn(next);
  }

  async function wear(payload) {
    const result = await actions.onWear(payload);
    if (!result?.ok) return result;
    if (payload.action === 'buy') {
      const equipped = await actions.onWear({ action: 'equip', slot: payload.slot, id: payload.id });
      if (equipped?.ok) setTry(null);
    }
    return result;
  }

  function renderWardrobe({ shop }) {
    const nodes = [el('p', 'summary', `🐚 ${profile.coins} vỏ sò`)];
    const tabs = el('div', 'seg five');
    tabs.setAttribute('role', 'tablist');
    for (const slot of [...SLOTS, { id: 'colors', label: 'Màu', icon: '🎨' }]) {
      const button = el('button', wearTab === slot.id ? 'on' : '');
      button.type = 'button';
      button.setAttribute('role', 'tab');
      button.setAttribute('aria-selected', String(wearTab === slot.id));
      button.append(el('span', '', slot.icon), el('small', '', slot.label));
      button.addEventListener('click', () => { wearTab = slot.id; setTry(null); render(); });
      tabs.append(button);
    }
    nodes.push(tabs);

    if (wearTab === 'colors') {
      const appearance = actions.getAppearance();
      for (const [part, colors] of Object.entries(PALETTES)) {
        const row = el('div', 'wear-color-row');
        const group = el('div', 'swatches');
        group.setAttribute('role', 'radiogroup');
        group.setAttribute('aria-label', `Màu ${PART_LABELS[part].toLowerCase()}`);
        colors.forEach((color, i) => {
          const swatch = el('button', 'swatch');
          swatch.type = 'button';
          swatch.style.setProperty('--c', color);
          swatch.setAttribute('role', 'radio');
          swatch.setAttribute('aria-label', `Màu ${PART_LABELS[part].toLowerCase()} ${i + 1}`);
          swatch.setAttribute('aria-checked', String(appearance[part] === color));
          swatch.addEventListener('click', () => wear({ action: 'colors', colors: { [part]: color } }));
          group.append(swatch);
        });
        row.append(el('strong', '', PART_LABELS[part]), group);
        nodes.push(row);
      }
      nodes.push(el('p', 'where', 'Đổi màu miễn phí, lúc nào cũng được.'));
      return [shop ? 'Tiệm Xinh' : 'Tủ đồ', nodes];
    }

    const grid = el('div', 'wear-grid');
    for (const [id, item] of Object.entries(WARDROBE[wearTab])) {
      const have = owns(profile, wearTab, id);
      const wearing = profile.outfit[wearTab] === id;
      const card = el('button', `wear-card${wearing ? ' on' : ''}${tryOn?.slot === wearTab && tryOn.id === id ? ' try' : ''}${have ? '' : ' locked'}`);
      card.type = 'button';
      card.setAttribute('aria-pressed', String(wearing));
      card.append(el('span', 'wear-icon', item.icon), el('strong', '', item.name), el('small', '', wearing ? 'Đang mặc ✓' : have ? 'Đã có' : item.unlock ? '📖 Phần thưởng' : `${item.price} 🐚`));
      card.addEventListener('click', () => {
        if (have) { setTry(null); wear({ action: 'equip', slot: wearTab, id }); return; }
        setTry({ slot: wearTab, id });
        render();
      });
      grid.append(card);
    }
    nodes.push(grid);

    if (tryOn?.slot === wearTab) {
      const item = WARDROBE[tryOn.slot][tryOn.id];
      const poor = profile.coins < item.price;
      const buy = el('button', 'btn-primary wear-buy', item.unlock ? 'Hoàn thành Sổ sưu tầm để nhận' : !shop ? 'Ghé Tiệm Xinh để mua' : poor ? `Chưa đủ vỏ sò (cần ${item.price} 🐚)` : `Mua ${item.name} · ${item.price} 🐚`);
      buy.type = 'button';
      buy.disabled = Boolean(item.unlock) || !shop || poor;
      buy.addEventListener('click', () => { buy.disabled = true; wear({ action: 'buy', ...tryOn }).then(() => render()); });
      nodes.push(el('p', 'where', `Đang mặc thử ${item.name}. Chỉ bạn nhìn thấy cho tới khi mua.`), buy);
    } else if (!shop) {
      nodes.push(el('p', 'where', 'Muốn mua thêm? Ghé 👗 Tiệm Xinh bên phải khi cập bến (đối diện quầy nước dừa). Chạm món chưa có để mặc thử.'));
    } else {
      nodes.push(el('p', 'where', 'Chạm món chưa có để mặc thử, chạm món đã có để mặc luôn.'));
    }
    return [shop ? 'Tiệm Xinh' : 'Tủ đồ', nodes];
  }

  // ---------- Trò chơi nhỏ ----------
  function renderGames() {
    const games = profile.games ?? { day: 0, plays: 0, best: 0 };
    const left = playsLeft(games);
    const legend = Object.values(GAME_ITEMS).map((i) => `${i.icon} ${i.points > 0 ? '+' : ''}${i.points}`).join('   ');
    const play = el('button', 'btn-primary', 'CHƠI NGAY');
    play.type = 'button';
    play.addEventListener('click', () => { closeSheet(); actions.onGameStart(); });
    return ['Trò chơi nhỏ', [
      el('p', 'summary', `🥥 ${GAME.name}`),
      el('p', 'where', `Kéo giỏ sang trái / phải (hoặc phím ← →) để hứng dừa trong ${GAME.duration / 1000} giây. ${legend}`),
      el('p', 'where', left > 0 ? `Hôm nay còn ${left}/${GAME.dailyPlays} ván có thưởng (tối đa ${GAME.cap} 🐚 mỗi ván). Kỷ lục của bạn: ${games.best}.` : `Hôm nay bạn đã dùng hết ${GAME.dailyPlays} ván có thưởng, mai quay lại nhé. Vẫn chơi cho vui được. Kỷ lục: ${games.best}.`),
      play,
    ]];
  }

  // ---------- Thú cưng ----------
  function renderPets() {
    const mine = profile.pets ?? { owned: [], active: null };
    const nodes = [el('p', 'summary', `🐚 ${profile.coins} vỏ sò`), el('p', 'where', 'Thú cưng đi theo bạn khắp đảo và ai cũng nhìn thấy. Chọn một bé đi cùng, hoặc cho bé nghỉ ở nhà.')];
    for (const [id, pet] of Object.entries(PETS)) {
      const have = mine.owned.includes(id);
      const active = mine.active === id;
      const poor = !have && profile.coins < pet.price;
      nodes.push(option({
        icon: pet.icon,
        title: pet.name,
        detail: have ? (active ? 'Đang đi cùng bạn · chạm để cho nghỉ' : 'Chạm để rủ đi cùng') : poor ? `Cần ${pet.price} 🐚 (bạn chưa đủ)` : `Nhận nuôi · ${pet.price} 🐚`,
        side: active ? '✓' : have ? '›' : `${pet.price} 🐚`,
        disabled: poor,
        onClick: async () => {
          const result = await actions.onPet(have ? { action: 'set', id: active ? null : id } : { action: 'adopt', id });
          if (result?.ok) render();
        },
      }));
    }
    return ['Thú cưng', nodes];
  }

  // ---------- Tài khoản ----------
  function renderAccount() {
    const name = actions.getAccount();
    const go = (mode) => { closeSheet(); actions.onAccountOpen(mode); };
    const nodes = [];
    if (!name) {
      nodes.push(
        el('p', 'summary', '🧳 Bạn đang chơi khách'),
        el('p', 'where', 'Nhân vật, vỏ sò, đồ và nhà riêng chỉ lưu trong trình duyệt này. Xóa dữ liệu trình duyệt hoặc đổi máy là mất. Tạo tài khoản để giữ nhân vật và chơi tiếp ở máy khác.'),
        option({ icon: '✨', title: 'Tạo tài khoản', detail: 'Tên đăng nhập + mật khẩu, giữ nguyên nhân vật hiện tại', side: '›', onClick: () => go('register') }),
      );
    } else {
      nodes.push(
        el('p', 'summary', `👤 ${name}`),
        el('p', 'where', 'Nhân vật của bạn được lưu theo tài khoản này. Hiện chưa có cách lấy lại mật khẩu nếu quên, nên hãy ghi nhớ nó.'),
        option({ icon: '🔑', title: 'Đổi mật khẩu', detail: 'Các thiết bị khác sẽ bị đăng xuất', side: '›', onClick: () => go('password') }),
        option({ icon: '🚪', title: 'Đăng xuất', detail: 'Về màn hình chọn nhân vật, nhân vật vẫn được giữ trong tài khoản', side: '›', onClick: () => { closeSheet(); actions.onLogout(); } }),
      );
    }
    return ['Tài khoản', nodes];
  }

  // ---------- Quyền riêng tư và dữ liệu ----------
  let deleting = false;
  function renderPrivacy() {
    const age = actions.getAge();
    const link = (href, text) => { const a = el('a', 'legal-link', text); a.href = href; a.target = '_blank'; a.rel = 'noopener'; return a; };
    const nodes = [
      el('p', 'where', `Nhóm tuổi bạn đã khai: ${age ? AGE_LABELS[age] : 'chưa khai'}. ${age === 'u13' ? 'Chat chung và nhắn riêng đang tắt để bé an toàn hơn.' : age === 'u16' ? 'Nhắn riêng đang tắt để bạn an toàn hơn.' : ''}`.trim()),
      link('/legal/terms.html', '📄 Điều khoản sử dụng'),
      link('/legal/privacy.html', '🔒 Chính sách quyền riêng tư'),
      option({ icon: '⬇️', title: 'Tải dữ liệu của tôi', detail: 'Tệp JSON gồm những gì máy chủ đang lưu về bạn', side: '›', onClick: () => actions.onExportData() }),
    ];
    if (!deleting) {
      nodes.push(option({ icon: '🗑️', title: 'Xóa dữ liệu của tôi', detail: 'Xóa nhân vật, đồ, bạn bè và nhà riêng khỏi máy chủ', side: '›', onClick: () => { deleting = true; render(); } }));
    } else {
      const input = el('input', 'report-note');
      input.placeholder = 'Gõ XOA để xác nhận';
      input.autocomplete = 'off';
      input.setAttribute('aria-label', 'Gõ XOA để xác nhận xóa dữ liệu');
      const go = el('button', 'adm-btn danger', 'Xóa vĩnh viễn');
      go.type = 'button';
      go.disabled = true;
      input.addEventListener('input', () => { go.disabled = input.value.trim().toUpperCase() !== 'XOA'; });
      go.addEventListener('click', async () => { go.disabled = true; if (!(await actions.onDeleteData())) go.disabled = false; });
      const cancel = el('button', 'adm-btn', 'Thôi, giữ lại');
      cancel.type = 'button';
      cancel.addEventListener('click', () => { deleting = false; render(); });
      const row = el('div', 'adm-row');
      row.append(go, cancel);
      nodes.push(
        el('p', 'where', 'Việc này không hoàn tác được: nhân vật, vỏ sò, đồ đã mua, bạn bè và nhà riêng sẽ mất, và bạn phải khai lại nhóm tuổi nếu chơi tiếp. Báo cáo và hình phạt liên quan an toàn cộng đồng vẫn được giữ trong thời hạn nêu ở Chính sách quyền riêng tư.'),
        input, row,
      );
    }
    return ['Quyền riêng tư và dữ liệu', nodes];
  }

  // ---------- Quản trị viên ----------
  let adminTab = 'reports';
  let adminConfirm = null;
  let adminReason = '';

  const ago = (ts) => {
    const m = Math.max(0, Math.round((Date.now() - ts) / 60_000));
    return m < 1 ? 'vừa xong' : m < 60 ? `${m} phút trước` : m < 1440 ? `${Math.round(m / 60)} giờ trước` : `${Math.round(m / 1440)} ngày trước`;
  };
  const left = (until) => {
    if (!until) return 'vĩnh viễn';
    const m = Math.max(1, Math.round((until - Date.now()) / 60_000));
    return m < 60 ? `còn ${m} phút` : m < 2880 ? `còn ${Math.round(m / 60)} giờ` : `còn ${Math.round(m / 1440)} ngày`;
  };

  /** Nút hành động: nút nguy hiểm (cấm, mời ra) bấm hai lần để chắc chắn. */
  function adminButton(label, key, danger, run) {
    const sure = adminConfirm === key;
    const button = el('button', `adm-btn${danger ? ' danger' : ''}${sure ? ' sure' : ''}`, sure ? 'Chắc chưa? Bấm lại' : label);
    button.type = 'button';
    button.addEventListener('click', () => {
      if (danger && !sure) { adminConfirm = key; render(); return; }
      adminConfirm = null;
      run();
    });
    return button;
  }

  function punishButtons(target, reasonText, reportId) {
    const base = { ...target, reason: reasonText, ...(reportId ? { reportId } : {}) };
    const key = (kind) => `${kind}:${target.profile ?? target.id}:${reportId ?? ''}`;
    return [
      adminButton('🔇 10 phút', key('m10'), false, () => actions.onAdminAct({ action: 'mute', minutes: 10, ...base })),
      adminButton('🔇 1 giờ', key('m60'), false, () => actions.onAdminAct({ action: 'mute', minutes: 60, ...base })),
      adminButton('🚪 Mời ra', key('kick'), true, () => actions.onAdminAct({ action: 'kick', ...base })),
      adminButton('⛔ Cấm 24h', key('b24'), true, () => actions.onAdminAct({ action: 'ban', minutes: 1440, ...base })),
      adminButton('⛔ Vĩnh viễn', key('bperm'), true, () => actions.onAdminAct({ action: 'ban', ...base })),
    ];
  }

  function reportCard(report, admin) {
    const card = el('div', 'adm-card');
    const head = el('div', 'adm-head');
    head.append(el('strong', '', `⚑ ${report.target_name}`));
    const hot = report.distinct > 1 ? ` · 🔥 ${report.distinct} người báo (24h)` : '';
    head.append(el('small', '', `${REPORT_REASONS[report.reason] ?? report.reason} · ${report.reporter_name} báo ${ago(report.at)}${hot}`));
    card.append(head);
    if (report.note) card.append(el('p', 'adm-note', `“${report.note}”`));
    if (report.evidence?.length) {
      const list = el('ul', 'adm-evid');
      for (const line of report.evidence.slice(-5)) list.append(el('li', '', line.text));
      card.append(list);
    }
    const online = admin.players.find((p) => p.profile === report.target);
    card.append(el('small', 'adm-where', online ? `🟢 Đang online ở ${online.room}` : '⚫ Đang offline (vẫn cấm / tắt tiếng được)'));
    const row = el('div', 'adm-row');
    row.append(...punishButtons({ profile: report.target }, REPORT_REASONS[report.reason] ?? 'Vi phạm nội quy', report.id));
    if (online && online.roomId !== actions.getRoomId()) {
      const go = el('button', 'adm-btn go', '🧭 Đến đó');
      go.type = 'button';
      go.addEventListener('click', () => { closeSheet(); actions.onAdminGo(online.roomId); });
      row.append(go);
    }
    const ok = el('button', 'adm-btn', '✔ Đã xử lý');
    ok.type = 'button';
    ok.addEventListener('click', () => actions.onAdminAct({ action: 'resolve', id: report.id, status: 'resolved' }));
    const skip = el('button', 'adm-btn', 'Bỏ qua');
    skip.type = 'button';
    skip.addEventListener('click', () => actions.onAdminAct({ action: 'resolve', id: report.id, status: 'dismissed' }));
    row.append(ok, skip);
    card.append(row);
    return card;
  }

  function renderAdmin() {
    const admin = actions.getAdmin();
    if (!admin.on) {
      const input = el('input', 'report-note');
      input.type = 'password';
      input.autocomplete = 'off';
      input.placeholder = actions.isDemo?.() ? 'Bản xem thử: gõ  demo' : 'Mã quản trị (ADMIN_TOKEN)';
      input.setAttribute('aria-label', 'Mã quản trị');
      const go = el('button', 'btn-soft yes', 'Đăng nhập');
      go.type = 'button';
      const submit = async () => { go.disabled = true; const ok = await actions.onAdminLogin(input.value); if (!ok) go.disabled = false; };
      go.addEventListener('click', submit);
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
      return ['Quản trị viên', [
        el('p', 'where', 'Nhập mã quản trị của máy chủ để xem báo cáo, tắt tiếng, mời ra, cấm và thông báo ngay trong game. Mã chỉ lưu trong thẻ trình duyệt này, đóng thẻ là phải nhập lại.'),
        input, go,
      ]];
    }
    const mineId = actions.getSelfProfileId?.();
    const tabs = el('div', 'seg four');
    tabs.setAttribute('role', 'tablist');
    const labels = [['reports', `Báo cáo${admin.open ? ` (${admin.open})` : ''}`], ['players', `Người (${admin.players.length})`], ['sanctions', `Phạt (${admin.sanctions.length})`], ['tools', 'Công cụ']];
    for (const [key, label] of labels) {
      const button = el('button', adminTab === key ? 'on' : '', label);
      button.type = 'button';
      button.setAttribute('role', 'tab');
      button.setAttribute('aria-selected', String(adminTab === key));
      button.addEventListener('click', () => { adminTab = key; adminConfirm = null; render(); if (key === 'tools') actions.onAdminAudit(); else actions.onAdminRefresh(); });
      tabs.append(button);
    }
    const nodes = [tabs];

    if (adminTab === 'reports') {
      if (!admin.reports.length) nodes.push(el('p', 'empty', '🎉 Không có báo cáo nào đang chờ. Cứ ghé xem mỗi ngày nhé.'));
      else {
        nodes.push(el('p', 'where', 'Xếp mới nhất trước; 🔥 là bị nhiều người báo. Xử lý xong báo cáo sẽ tự đóng.'));
        nodes.push(...admin.reports.map((r) => reportCard(r, admin)));
      }
    } else if (adminTab === 'players') {
      const rows = admin.players.filter((p) => p.profile !== mineId);
      if (!rows.length) nodes.push(el('p', 'empty', 'Chưa có ai khác đang online.'));
      for (const p of rows) {
        const card = el('div', 'adm-card');
        const head = el('div', 'adm-head');
        head.append(el('strong', '', `${p.admin ? '🛡️ ' : ''}${p.nickname}`), el('small', '', `${p.kind === 'home' ? '🏠' : '🏝️'} ${p.room}${p.muted !== null ? ' · 🔇 đang bị tắt tiếng' : ''}`));
        card.append(head);
        const row = el('div', 'adm-row');
        if (!p.admin) row.append(...punishButtons({ profile: p.profile }, adminReason || 'Vi phạm nội quy'));
        if (p.roomId !== actions.getRoomId()) {
          const go = el('button', 'adm-btn go', '🧭 Đến đó');
          go.type = 'button';
          go.addEventListener('click', () => { closeSheet(); actions.onAdminGo(p.roomId); });
          row.append(go);
        }
        card.append(row);
        nodes.push(card);
      }
      const why = el('input', 'report-note');
      why.maxLength = 120;
      why.placeholder = 'Lý do gửi kèm hình phạt (mặc định: Vi phạm nội quy)';
      why.value = adminReason;
      why.addEventListener('input', () => { adminReason = why.value; });
      nodes.push(why);
    } else if (adminTab === 'sanctions') {
      if (!admin.sanctions.length) nodes.push(el('p', 'empty', 'Không có hình phạt nào đang hiệu lực.'));
      for (const row of admin.sanctions) {
        const card = el('div', 'adm-card');
        const head = el('div', 'adm-head');
        head.append(el('strong', '', `${row.kind === 'ban' ? '⛔ Cấm' : '🔇 Tắt tiếng'} ${row.name}`), el('small', '', `${row.reason} · ${left(row.until)} · bởi ${row.by}`));
        const undo = el('button', 'adm-btn', 'Gỡ');
        undo.type = 'button';
        undo.addEventListener('click', () => actions.onAdminAct({ action: 'unsanction', id: row.id }));
        card.append(head, el('div', 'adm-row'));
        card.lastChild.append(undo);
        nodes.push(card);
      }
    } else {
      const text = el('input', 'report-note');
      text.maxLength = 160;
      text.placeholder = 'Thông báo gửi tới mọi người trên mọi đảo';
      const send = el('button', 'btn-soft yes', '📢 Gửi thông báo');
      send.type = 'button';
      send.addEventListener('click', async () => { send.disabled = true; const r = await actions.onAdminAct({ action: 'notice', text: text.value }); send.disabled = false; if (r?.ok) text.value = ''; });
      const backup = el('button', 'btn-soft', '💾 Sao lưu dữ liệu ngay');
      backup.type = 'button';
      backup.addEventListener('click', () => actions.onAdminAct({ action: 'backup' }));
      const out = el('button', 'btn-soft', 'Thoát chế độ quản trị');
      out.type = 'button';
      out.addEventListener('click', () => { actions.onAdminLogout(); });
      nodes.push(text, send, backup);
      nodes.push(el('h3', '', 'Nhật ký gần đây'));
      const log = el('ul', 'adm-log');
      for (const r of admin.audit.slice(0, 25)) {
        let detail = '';
        try { const d = JSON.parse(r.detail); detail = d.name ?? d.text ?? ''; } catch { /* bỏ qua */ }
        log.append(el('li', '', `${new Date(r.at).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })} · ${r.actor} · ${r.action}${detail ? ` · ${detail}` : ''}`));
      }
      nodes.push(admin.audit.length ? log : el('p', 'empty', 'Chưa có nhật ký.'), out);
    }
    return ['🛡️ Quản trị viên', nodes];
  }

  /** Menu nhanh khi bấm 🛡️ cạnh một người trên đảo. */
  function renderAdminPlayer({ id, name }) {
    const why = el('input', 'report-note');
    why.maxLength = 120;
    why.placeholder = 'Lý do (không bắt buộc)';
    why.value = adminReason;
    why.addEventListener('input', () => { adminReason = why.value; });
    const body = () => ({ id, reason: adminReason || 'Vi phạm nội quy' });
    const run = (extra) => { closeSheet(); actions.onAdminAct({ ...body(), ...extra }); };
    const row = el('div', 'adm-row');
    row.append(
      adminButton('🔇 Tắt tiếng 10 phút', `q:m10:${id}`, false, () => run({ action: 'mute', minutes: 10 })),
      adminButton('🔇 1 giờ', `q:m60:${id}`, false, () => run({ action: 'mute', minutes: 60 })),
      adminButton('🚪 Mời ra', `q:kick:${id}`, true, () => run({ action: 'kick' })),
      adminButton('⛔ Cấm 24h', `q:b24:${id}`, true, () => run({ action: 'ban', minutes: 1440 })),
      adminButton('⛔ Cấm vĩnh viễn', `q:bperm:${id}`, true, () => run({ action: 'ban' })),
    );
    return [`🛡️ Xử lý ${name}`, [el('p', 'where', 'Hình phạt có hiệu lực ngay và được ghi vào nhật ký quản trị.'), why, row]];
  }

  // ---------- Nhà riêng ----------
  function renderHome() {
    const home = actions.getHome();
    const mine = profile.home;
    const nodes = [];
    if (home.inHome && !home.isOwner) {
      nodes.push(el('p', 'summary', '🏠 Bạn đang đi thăm nhà bạn bè. Chỉ chủ nhà mới trang trí được.'));
      const out = option({ icon: '🏝️', title: 'Ra đảo công cộng', detail: 'Rời nhà và gặp mọi người', side: '›', onClick: () => { closeSheet(); actions.onHomeOut(); } });
      nodes.push(out);
      return ['Nhà riêng', nodes];
    }
    nodes.push(el('p', 'summary', `🐚 ${profile.coins} · Đang đặt ${home.isOwner ? home.items.length : mine.placed}/${HOME.maxItems} · Kho ${stockCount(mine)}/${HOME.maxStock}`));
    if (!home.inHome) {
      nodes.push(option({ icon: '🏠', title: 'Về nhà', detail: 'Đảo riêng của bạn, có cả vườn nấm riêng', side: '›', onClick: () => { closeSheet(); actions.onHomeGo(); } }));
      nodes.push(el('p', 'where', 'Mua đồ ở đây rồi về nhà để đặt. Bạn bè vào thăm được khi bạn ở nhà (bấm "Đến nhà" ở danh sách bạn bè).'));
    } else {
      const open_ = mine.access !== 'closed';
      nodes.push(option({ icon: open_ ? '🔓' : '🔒', title: open_ ? 'Cửa đang mở cho bạn bè' : 'Cửa đang khóa', detail: open_ ? 'Bấm để khóa cửa (khách sẽ được mời ra)' : 'Bấm để mở lại cho bạn bè', side: '›', onClick: () => actions.onHomeAccess(open_ ? 'closed' : 'friends') }));
      nodes.push(option({ icon: '🏝️', title: 'Ra đảo công cộng', detail: 'Gặp mọi người, bán đồ, đi tiệm', side: '›', onClick: () => { closeSheet(); actions.onHomeOut(); } }));
      nodes.push(el('p', 'where', 'Đứng ở chỗ muốn đặt, bấm "Đặt": đồ xuất hiện ngay trước mặt. Lại gần món đồ rồi bấm nút giữa màn hình để cất về kho.'));
    }
    const list = el('div', 'furn-list');
    for (const [id, item] of Object.entries(FURNITURE)) {
      const row = el('div', 'furn-row');
      const text = el('span', 'furn-text');
      text.append(el('strong', '', `${item.icon} ${item.name}`), el('small', '', `${item.price} 🐚 · trong kho: ${mine.stock[id] ?? 0}`));
      row.append(text);
      if (home.inHome && home.isOwner) {
        const place = el('button', 'talk', 'Đặt');
        place.type = 'button';
        place.disabled = !mine.stock[id];
        place.setAttribute('aria-label', `Đặt ${item.name}`);
        place.addEventListener('click', () => actions.onHomePlace(id));
        row.append(place);
      }
      const buy = el('button', 'btn-soft furn-buy', 'Mua');
      buy.type = 'button';
      buy.disabled = profile.coins < item.price || stockCount(mine) >= HOME.maxStock;
      buy.setAttribute('aria-label', `Mua ${item.name} giá ${item.price} vỏ sò`);
      buy.addEventListener('click', () => actions.onHomeBuy(id));
      row.append(buy);
      list.append(row);
    }
    nodes.push(list);
    return ['Nhà riêng', nodes];
  }

  // ---------- Sổ sưu tầm ----------
  const BOOK_HINT = {
    fish: (id) => (FISH[id].rare ? 'Hiếm: ném xa, câu ở cuối cầu cảng' : 'Câu ở mép nước hoặc cầu cảng'),
    bug: (id) => { const kinds = Object.entries(BUG_TABLE).filter(([, t]) => id in t).map(([k]) => ({ flower: 'bụi hoa', grass: 'bãi cỏ', palm: 'thân dừa' }[k])); return `Đi nhẹ lại gần ${kinds.join(', ')}`; },
    dish: (id) => { const r = Object.values(RECIPES).find((x) => x.dish === id); return `Nấu ở lửa trại: ${r.name}`; },
    mushroom: (id) => `Gieo phôi ở vườn nấm (${MUSHROOMS[id].cost ? `${MUSHROOMS[id].cost} 🐚` : 'miễn phí'})`,
  };
  const bookItem = { fish: FISH, bug: ITEMS, dish: DISHES, mushroom: MUSHROOMS };

  function renderBook() {
    const progress = bookProgress(profile);
    const page = progress.pages.find((p) => p.id === (current.page ?? 'fish')) ?? progress.pages[0];
    const nodes = [el('p', 'summary', `📖 Đã gặp ${progress.found}/${progress.total} loài`)];
    const tabs = el('div', 'seg');
    for (const p of progress.pages) {
      const button = el('button', p.id === page.id ? 'on' : '', `${BOOK[p.id].icon} ${p.found}/${p.total}`);
      button.type = 'button';
      button.setAttribute('role', 'tab');
      button.setAttribute('aria-selected', String(p.id === page.id));
      button.setAttribute('aria-label', `Trang ${BOOK[p.id].name}, ${p.found} trên ${p.total} loài`);
      button.addEventListener('click', () => { current.page = p.id; render(); });
      tabs.append(button);
    }
    nodes.push(tabs);
    const grid = el('div', 'dex');
    for (const id of BOOK[page.id].ids) {
      const info = ITEMS[id];
      const known = profile.dex[id];
      const cell = el('div', known ? 'known' : '');
      cell.append(el('span', '', known ? info.icon : '❔'), el('small', '', known ? info.name : 'Chưa gặp'));
      if (known && page.id === 'fish' && profile.best?.[id]) cell.append(el('em', '', `${profile.best[id]} kg`));
      else if (known) cell.append(el('em', '', `×${profile.dex[id]}`));
      else cell.append(el('em', '', BOOK_HINT[page.id](id)));
      grid.append(cell);
    }
    nodes.push(grid);
    const claim = el('button', 'btn-primary book-claim');
    claim.type = 'button';
    const reward = `${BOOK[page.id].reward.coins} 🐚`;
    if (page.claimed) { claim.textContent = `Đã nhận thưởng trang ${BOOK[page.id].name} ✓`; claim.disabled = true; }
    else if (page.complete) claim.textContent = `🎁 Nhận thưởng trang ${BOOK[page.id].name} · ${reward}`;
    else { claim.textContent = `Còn thiếu ${page.total - page.found} loài · thưởng ${reward}`; claim.disabled = true; }
    claim.addEventListener('click', () => { claim.disabled = true; actions.onBookClaim(page.id); });
    nodes.push(claim);
    const all = el('button', 'btn-soft book-all');
    all.type = 'button';
    const wing = WARDROBE[BOOK_ALL.wear.slot][BOOK_ALL.wear.id];
    if (progress.all.claimed) { all.textContent = `Đã hoàn thành cả sổ ✓ ${wing.icon}`; all.disabled = true; }
    else if (progress.all.ready) all.textContent = `🏆 Nhận thưởng cả sổ: ${BOOK_ALL.coins} 🐚 + ${wing.icon} ${wing.name}`;
    else { all.textContent = `🏆 Nhận thưởng đủ 4 trang để mở: ${wing.icon} ${wing.name} + ${BOOK_ALL.coins} 🐚`; all.disabled = true; }
    all.addEventListener('click', () => { all.disabled = true; actions.onBookClaim('all'); });
    nodes.push(all);
    return ['Sổ sưu tầm', nodes];
  }

  function renderDaily() {
    const status = actions.getDaily();
    if (!status) return ['Quà mỗi ngày', [el('p', 'empty', 'Đang tải…')]];
    const nodes = [];
    const streak = status.broken ? 'Chuỗi cũ đã đứt, hôm nay bắt đầu lại nhé!' : status.count > 0 ? `🔥 Đã đăng nhập liên tiếp ${status.count} ngày` : 'Bắt đầu chuỗi đăng nhập của bạn!';
    nodes.push(el('p', 'summary', streak));
    const grid = el('div', 'daily-grid');
    status.rewards.forEach((reward, i) => {
      const day = i + 1;
      const state = day < status.cycleDay || (day === status.cycleDay && !status.claimable) ? 'done' : day === status.cycleDay ? 'today' : 'next';
      const cell = el('div', `daily-cell ${state}`);
      const items = Object.entries(reward.items).map(([id, n]) => `${ITEMS[id]?.icon ?? '🎁'}${n > 1 ? `×${n}` : ''}`).join(' ');
      cell.append(el('small', '', `Ngày ${day}`), el('strong', '', `${reward.coins} 🐚`), el('span', 'daily-items', items || '\u00a0'), el('i', 'daily-tick', state === 'done' ? '✓' : ''));
      grid.append(cell);
    });
    nodes.push(grid);
    const button = el('button', 'btn-primary daily-claim', status.claimable ? '🎁 Nhận quà hôm nay' : 'Hôm nay đã nhận ✓');
    button.type = 'button';
    button.disabled = !status.claimable;
    button.addEventListener('click', () => actions.onDailyClaim());
    nodes.push(button);
    nodes.push(el('p', 'where', status.claimable ? 'Bỏ lỡ một ngày vẫn giữ được chuỗi, bỏ lỡ hai ngày thì quay lại từ Ngày 1. Ngày mới bắt đầu lúc 0 giờ (giờ Việt Nam).' : 'Ngày mới bắt đầu lúc 0 giờ (giờ Việt Nam). Mai quay lại nhận tiếp nhé!'));
    return ['Quà mỗi ngày', nodes];
  }

  function renderQuests() {
    const status = profile.quests;
    if (!status) return ['Nhiệm vụ hôm nay', [el('p', 'empty', 'Đang tải…')]];
    const nodes = [];
    const finished = status.quests.filter((q) => q.claimed).length;
    nodes.push(el('p', 'summary', `🧭 Đã nhận thưởng ${finished}/${QUEST_COUNT} nhiệm vụ`));
    status.quests.forEach((quest, index) => {
      const card = el('div', `quest-card${quest.claimed ? ' claimed' : quest.done ? ' done' : ''}`);
      card.append(el('span', 'quest-icon', quest.icon));
      const body = el('div', 'quest-body');
      body.append(el('strong', '', quest.text));
      const bar = el('div', 'quest-bar');
      const fill = el('i');
      fill.style.width = `${Math.round((quest.progress / quest.target) * 100)}%`;
      bar.append(fill);
      body.append(bar, el('small', '', `${quest.progress}/${quest.target} · thưởng ${quest.coins} 🐚`));
      card.append(body);
      const button = el('button', 'quest-claim', quest.claimed ? '✓' : 'Nhận');
      button.type = 'button';
      button.disabled = !quest.done || quest.claimed;
      button.addEventListener('click', () => { button.disabled = true; actions.onQuestClaim(index); });
      if (quest.claimed || quest.done) card.append(button);
      nodes.push(card);
    });
    nodes.push(el('p', 'where', status.bonus.claimed ? `🏆 Đã nhận thưởng hoàn thành cả ${QUEST_COUNT} nhiệm vụ (+${status.bonus.coins} 🐚).` : `🏆 Nhận đủ cả ${QUEST_COUNT} nhiệm vụ để được thêm ${status.bonus.coins} 🐚. Bộ nhiệm vụ đổi mới lúc 0 giờ (giờ Việt Nam).`));
    return ['Nhiệm vụ hôm nay', nodes];
  }

  const PAGES = { quests: renderQuests, games: renderGames, pets: renderPets, account: renderAccount, privacy: renderPrivacy, admin: renderAdmin, adminPlayer: renderAdminPlayer, home: renderHome, book: renderBook, daily: renderDaily, cook: renderCook, wardrobe: renderWardrobe, report: renderReport, settings: renderSettings, people: renderPeople, bag: renderBag, shop: renderShop, plant: (s) => renderPlant(s.plot), buddy: renderBuddy, gift: renderGift };

  function render() {
    if (!current || !profile) return;
    const [title, nodes] = PAGES[current.kind](current);
    $('sheet-title').textContent = title;
    body.replaceChildren(...nodes);
  }

  function open(next) {
    if (current?.kind === 'wardrobe' && next.kind !== 'wardrobe') setTry(null);
    if (next.kind === 'report' && (current?.kind !== 'report' || current.subject !== next.subject)) draft = { reason: null, note: '' };
    current = next;
    sheet.classList.toggle('side', next.kind === 'wardrobe' || next.kind === 'home'); // Dời sang bên để còn nhìn thấy nhân vật mặc thử
    render();
    sheet.hidden = false;
  }
  function closeSheet() {
    if (current?.kind === 'wardrobe') setTry(null);
    current = null;
    sheet.hidden = true;
  }

  $('sheet-close').addEventListener('click', closeSheet);
  $('scene').addEventListener('pointerdown', closeSheet);
  $('wallet').addEventListener('click', () => (current?.kind === 'bag' ? closeSheet() : open({ kind: 'bag' })));
  $('action').addEventListener('click', () => action?.run?.());
  // Phản ứng ngay khi chạm xuống và giữ được để kéo cá; click detail = 0 là bấm bằng bàn phím.
  const reel = $('reel');
  reel.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    try { reel.setPointerCapture(e.pointerId); } catch { /* sự kiện giả lập */ }
    actions.onHold('button', true);
    actions.onPress();
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) reel.addEventListener(type, () => actions.onHold('button', false));
  reel.addEventListener('click', (e) => { if (e.detail === 0) actions.onPress(); });
  $('fishing').addEventListener('contextmenu', (e) => e.preventDefault());
  $('fish-stop').addEventListener('click', () => actions.onStopFishing());
  let near = null;
  const openBuddy = () => { if (near) open({ kind: 'buddy', target: near.id, name: near.nickname }); };
  $('buddy').addEventListener('click', openBuddy);
  $('admin-open').addEventListener('click', () => { if (current?.kind === 'admin') closeSheet(); else { open({ kind: 'admin' }); actions.onAdminRefresh(); } });
  $('settings-open').addEventListener('click', () => (current?.kind === 'settings' ? closeSheet() : open({ kind: 'settings' })));
  $('people-open').addEventListener('click', () => { if (current?.kind === 'people') closeSheet(); else { peopleTab = 'island'; open({ kind: 'people' }); } });
  $('cook-take').addEventListener('click', () => actions.onCookTake());
  $('cook-stop').addEventListener('click', () => actions.onCookStop());
  $('invite-yes').addEventListener('click', () => actions.onAnswer(true));
  $('invite-no').addEventListener('click', () => actions.onAnswer(false));

  return {
    sheet: () => current,
    closeSheet,
    /** Vẽ lại danh sách người chơi khi có người đến, đi hoặc bị chặn. */
    refresh() { if (current?.kind === 'people' || current?.kind === 'settings' || current?.kind === 'wardrobe') render(); },
    refreshHome() { if (current?.kind === 'home') render(); },
    refreshAccount() { if (current?.kind === 'account' || current?.kind === 'settings') render(); },
    refreshAdmin() { if (current?.kind === 'admin' || (current?.kind === 'people' && peopleTab === 'island')) render(); },
    setAdmin({ on, open: count }) {
      const button = $('admin-open');
      const badge = $('admin-count');
      button.hidden = !on;
      badge.hidden = !count;
      badge.textContent = count > 99 ? '99+' : String(count);
      if (!on && (current?.kind === 'admin' || current?.kind === 'adminPlayer')) closeSheet();
    },
    openHome() { open({ kind: 'home' }); },
    openFriends() { peopleTab = 'friends'; open({ kind: 'people' }); },
    openReport: (id, name) => open({ kind: 'report', subject: id, name }),
    openBag: () => open({ kind: 'bag' }),
    openDaily() { open({ kind: 'daily' }); actions.onDailyOpen(); },
    refreshDaily() { if (current?.kind === 'daily' || current?.kind === 'bag') render(); },
    setGift(on) { giftOn = on; showBadge(); },
    openQuests() { open({ kind: 'quests' }); actions.onDailyOpen(); },
    toggleBag: () => (current?.kind === 'bag' ? closeSheet() : open({ kind: 'bag' })),
    openShop: () => open({ kind: 'shop' }),
    openCook: () => open({ kind: 'cook' }),
    openWardrobe: (shop) => open({ kind: 'wardrobe', shop: Boolean(shop) }),
    openBuddy,
    setBuddy(next) {
      near = next;
      const button = $('buddy');
      button.hidden = !next;
      if (!next) return;
      const label = `🤝 Chơi cùng ${next.nickname}`;
      if (button.textContent !== label) button.textContent = label;
    },
    showInvite({ icon, text, ms }) {
      $('invite-icon').textContent = icon;
      $('invite-text').textContent = text;
      const card = $('invite');
      card.hidden = true;
      void card.offsetWidth; // Chạy lại thanh đếm ngược
      card.style.setProperty('--time', `${ms}ms`);
      card.hidden = false;
    },
    hideInvite() { $('invite').hidden = true; },
    openPlant: (plot) => open({ kind: 'plant', plot }),
    setProfile(next) {
      profile = next;
      questOn = (next.quests?.ready ?? 0) > 0;
      showBadge();
      $('coins').textContent = String(next.coins);
      render();
    },
    setAction(next) {
      action = next;
      const button = $('action');
      button.hidden = !next;
      if (!next) return;
      if (button.textContent !== next.label) button.textContent = next.label;
      button.disabled = !next.run;
    },
    /** @param {null|{text:string, phase:'raw'|'good'|'perfect'|'burning', mark:number, good:[number,number], perfect:[number,number]}} info vị trí tính theo 0..1 của thanh lửa */
    setCooking(info) {
      const panel = $('cooking');
      panel.hidden = !info;
      if (!info) return;
      if (panel.dataset.phase !== info.phase) panel.dataset.phase = info.phase;
      if ($('cooking-text').textContent !== info.text) $('cooking-text').textContent = info.text;
      Object.assign($('heat-good').style, { left: `${info.good[0] * 100}%`, width: `${(info.good[1] - info.good[0]) * 100}%` });
      Object.assign($('heat-perfect').style, { left: `${info.perfect[0] * 100}%`, width: `${(info.perfect[1] - info.perfect[0]) * 100}%` });
      $('heat-mark').style.left = `${Math.min(1, info.mark) * 100}%`;
    },
    setFishing(phase, text) {
      const panel = $('fishing');
      panel.hidden = !phase;
      $('hud').classList.toggle('angling', Boolean(phase));
      if (!phase) return;
      panel.dataset.phase = phase;
      panel.dataset.alert = '';
      $('fishing-text').textContent = text ?? FISHING_TEXT[phase];
      reel.textContent = BUTTON_TEXT[phase] ?? 'GIẬT CẦN!';
      if (phase === 'aim') {
        const [from, to] = FISHING.perfectCast;
        Object.assign($('power-zone').style, { left: `${from * 100}%`, width: `${(to - from) * 100}%` });
      }
    },
    setAim(power, perfect) {
      $('power-mark').style.left = `${power * 100}%`;
      $('fishing').dataset.alert = perfect ? 'perfect' : '';
    },
    setFight(state, { surging, soon, holding, ready }) {
      const panel = $('fishing');
      const slack = state.slack > 0.5;
      const alert = surging ? 'surge' : state.tension > 0.82 ? 'danger' : soon ? 'soon' : slack ? 'slack' : '';
      panel.dataset.alert = alert;
      panel.classList.toggle('holding', holding);
      const message = !ready ? 'Dính câu! Chuẩn bị…'
        : { surge: 'CÁ VÙNG! THẢ TAY!', danger: 'Dây sắp đứt! Thả ra!', soon: '⚠ Cá sắp vùng…', slack: 'Dây chùng, giữ lại kẻo sổng!' }[alert]
          ?? (holding ? 'Đang kéo…' : `Giữ ${document.body.classList.contains('touch') ? 'nút' : 'Space'} để kéo, thả để dây nghỉ`);
      if ($('fishing-text').textContent !== message) $('fishing-text').textContent = message;
      $('tension-fill').style.width = `${state.tension * 100}%`;
      $('progress-fill').style.width = `${state.progress * 100}%`;
      $('progress-fish').style.left = `${(1 - state.progress) * 100}%`;
    },
    showCatch({ fish: id, kg, isNew, record, big, perfect, bonus }) {
      const fish = FISH[id];
      const card = $('catch');
      const tags = el('div', 'tags');
      for (const [on, text] of [[isNew, 'Loài mới'], [record, 'Kỷ lục mới'], [big, 'Cá to'], [perfect, 'Kéo hoàn hảo'], [bonus > 0, `Thưởng +${bonus} 🐚`]]) {
        if (on) tags.append(el('b', '', text));
      }
      card.replaceChildren(
        el('span', 'catch-icon', fish.icon),
        el('strong', '', fish.name),
        el('small', '', `${kg} kg · giá bán ${fish.price} 🐚`),
        tags,
      );
      card.hidden = true;
      void card.offsetWidth; // Chạy lại hiệu ứng nảy
      card.hidden = false;
      clearTimeout(catchTimer);
      catchTimer = setTimeout(() => { card.hidden = true; }, 3600);
    },
    reset() {
      closeSheet();
      this.setAction(null);
      this.setFishing(null);
      $('catch').hidden = true;
    },
  };
}
