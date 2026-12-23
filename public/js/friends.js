// Danh sách bạn bè ở phía client: kết bạn, xem ai đang online, nhảy tới đảo của bạn.
// Dữ liệu và luật nằm trên server; ở đây chỉ giữ bản sao để vẽ giao diện.
import { EVENTS } from '../../shared/config.js';

export function createFriends({ net, hud, view, selfId, roomId, visit, sfx }) {
  let list = [];        // [{ id, name, online, room: { id, name, online, capacity } | null }]
  let request = null;   // { from, until } lời mời kết bạn đang chờ mình trả lời
  let session = 0;

  const byName = (a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name, 'vi');
  const sorted = () => [...list].sort(byName);

  async function refresh() {
    const mine = session;
    const result = await net.friendList();
    if (mine !== session || !result.ok) return;
    list = result.friends;
    view.refresh();
  }

  async function act(send) {
    const result = await send();
    const message = result.ok ? result.message : result.error;
    if (message) hud.toast(message);
    return result;
  }

  net.on(EVENTS.FRIEND_STATUS, ({ friend, removed }) => {
    if (removed) {
      list = list.filter((f) => f.id !== removed);
    } else if (friend) {
      const before = list.find((f) => f.id === friend.id);
      const { added, ...next } = friend;
      list = before ? list.map((f) => (f.id === friend.id ? next : f)) : [...list, next];
      if (added) { hud.toast(`Bạn và ${next.name} đã là bạn bè 💖`); hud.addSystem(`💖 Bạn và ${next.name} đã là bạn bè.`); sfx?.('gift'); }
      else if (next.online && before && !before.online && next.room?.id !== roomId()) {
        const text = `🟢 ${next.name} vừa online ở ${next.room.name}`;
        hud.toast(text);
        hud.addSystem(text);
      }
    }
    view.refresh();
  });

  net.on(EVENTS.FRIEND_REQUEST, ({ from, nickname, ms, closed }) => {
    if (closed) {
      if (request?.from === from) { request = null; view.hideInvite(); }
      return;
    }
    request = { from, until: performance.now() + ms };
    view.showInvite({ icon: '🤝', text: `${nickname} muốn kết bạn với bạn`, ms });
    sfx?.('invite');
    navigator.vibrate?.(60);
  });

  return {
    list: sorted,
    refresh,
    pending: () => request,
    ask: (id) => { view.closeSheet(); return act(() => net.friendAsk(id)); },
    async answer(accept) {
      if (!request) return;
      const { from } = request;
      request = null;
      view.hideInvite();
      await act(() => net.friendReply(from, accept));
    },
    async remove(id) {
      const mine = session;
      const result = await act(() => net.friendRemove(id));
      if (result.ok && mine === session) { list = list.filter((f) => f.id !== id); view.refresh(); }
    },
    /** Đi tới đảo của bạn. */
    go(friend) {
      if (!friend.online || !friend.room) { hud.toast(`${friend.name} đang offline.`); return; }
      if (friend.room.id === roomId()) { hud.toast(`${friend.name} đang ở cùng đảo với bạn rồi.`); return; }
      if (friend.room.online >= friend.room.capacity) { hud.toast(`${friend.room.name} đã đầy, thử lại sau nhé.`); return; }
      visit(friend);
    },
    join() {
      session += 1;
      request = null;
      list = [];
      refresh();
    },
    reset() {
      session += 1;
      request = null;
      list = [];
    },
    update() {
      if (request && performance.now() > request.until) { request = null; view.hideInvite(); }
    },
    onlineCount: () => list.filter((f) => f.online).length,
    total: () => list.length,
  };
}
