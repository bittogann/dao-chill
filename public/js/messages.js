// Trò chuyện riêng và chặn người chơi ở phía client.
import { EVENTS } from '../../shared/config.js';

export function createMessages({ net, hud, view, labels, players, selfId, sfx, dismissInvite }) {
  let blocked = new Set(); // id kết nối của những người mình đang chặn
  let session = 0;         // đổi mỗi lần vào/rời đảo, bỏ qua câu trả lời của phiên cũ
  const nameOf = (id) => players.get(id)?.nickname;

  function apply(ids) {
    const next = new Set(ids);
    for (const id of new Set([...blocked, ...next])) {
      if (players.has(id)) hud.chat.setBlocked(id, next.has(id));
    }
    blocked = next;
    view.refresh();
  }

  function open(id) {
    const name = nameOf(id);
    if (!name || id === selfId()) { hud.toast('Bạn ấy đã rời đảo.'); return; }
    view.closeSheet();
    hud.chat.openPrivate(id, name, blocked.has(id));
  }

  async function send(id, text) {
    const mine = session;
    const result = await net.dm(id, text);
    if (result.ok && mine === session) {
      hud.chat.addPrivate(id, nameOf(id) ?? 'Bạn ấy', result.message.text, true);
      if (result.notice) hud.toast(result.notice);
      else if (result.filtered) hud.toast('Một số từ đã được che.');
    }
    return result;
  }

  function openReport(id) {
    const name = nameOf(id);
    if (!name || id === selfId()) { hud.toast('Bạn ấy đã rời đảo.'); return; }
    view.openReport(id, name);
  }

  async function report(id, reason, note) {
    const result = await net.report(id, reason, note);
    hud.toast(result.ok ? result.message : result.error);
    return result;
  }

  async function toggleBlock(id) {
    const name = nameOf(id);
    if (!name) return;
    const mine = session;
    const block = !blocked.has(id);
    const result = await net.block(id, block);
    if (mine !== session) return;
    if (!result.ok) { hud.toast(result.error); return; }
    if (block) dismissInvite(id);
    apply(result.ids);
    hud.toast(block ? `Đã chặn ${name}. Bạn sẽ không thấy tin nhắn của bạn ấy.` : `Đã bỏ chặn ${name}.`);
  }

  net.on(EVENTS.DM_MESSAGE, ({ from, nickname, text }) => {
    if (!selfId() || blocked.has(from)) return;
    const name = nameOf(from) ?? nickname;
    const seen = hud.chat.addPrivate(from, name, text, false);
    labels.say(from, '💌 ', undefined, 'private', text); // Chỉ hiện trên máy người nhận
    if (!seen) hud.toast(`💌 ${name} nhắn riêng cho bạn`);
    sfx('message');
  });
  net.on(EVENTS.DM_BLOCKED, ({ ids }) => { if (selfId()) apply(ids); });

  return {
    open,
    openReport,
    report,
    send,
    toggleBlock,
    isBlocked: (id) => blocked.has(id),
    people: () => [...players.entries()]
      .filter(([id]) => id !== selfId())
      .map(([id, p]) => ({ id, nickname: p.nickname, color: p.shirt, blocked: blocked.has(id), admin: Boolean(p.admin) })),
    join(ids = []) {
      session += 1;
      blocked = new Set(ids);
    },
    left(id) {
      hud.chat.setGone(id);
      blocked.delete(id);
      view.refresh();
    },
    arrived: () => view.refresh(),
    reset() {
      session += 1;
      blocked.clear();
      hud.chat.reset();
    },
  };
}
