// Nhà riêng ở phía client: giữ danh sách đồ đang đặt để vẽ, cho chủ nhà đặt / cất đồ, và đưa người chơi về nhà hoặc ra đảo.
// Luật nằm ở shared/home.js và server; ở đây chỉ gửi yêu cầu và hiển thị kết quả.
import { EVENTS } from '../../shared/config.js';
import { FURNITURE, HOME, homeRoomId, nearestFurniture } from '../../shared/home.js';

export function createHome({ net, hud, view, props, players, selfId, profileId, onProfile, sfx, goTo, goOut }) {
  let info = null;      // { ownerId, items } khi đang ở một nhà, null khi ở đảo công cộng
  let nearIndex = -1;
  const me = () => players.get(selfId()) ?? null;
  const isOwner = () => Boolean(info) && info.ownerId === profileId();

  function show(items) {
    props.setHome(items);
    nearIndex = -1;
  }

  async function act(payload) {
    const result = await net.home(payload);
    if (result.profile) onProfile(result.profile);
    const text = result.ok ? result.message : result.error;
    if (text) hud.toast(text);
    if (result.ok && payload.action === 'place') sfx('pick');
    if (result.ok && payload.action === 'buy') sfx('gift');
    view.refreshHome();
    return result;
  }

  net.on(EVENTS.HOME_STATE, ({ items }) => {
    if (!info) return;
    info.items = items;
    show(items);
    view.refreshHome();
  });
  net.on(EVENTS.HOME_KICK, ({ message }) => {
    if (!info) return;
    hud.toast(message);
    goOut();
  });

  return {
    inHome: () => Boolean(info),
    isOwner,
    items: () => info?.items ?? [],
    ownerId: () => info?.ownerId ?? null,
    join(world) {
      info = world?.home ? { ownerId: world.home.ownerId, items: world.home.items } : null;
      show(info?.items ?? []);
    },
    reset() { info = null; show([]); },
    buy: (id) => act({ action: 'buy', id }),
    place: (id) => act({ action: 'place', id }),
    pickup: (index) => act({ action: 'pickup', index }),
    setAccess: (access) => act({ action: 'access', access }),
    /** Về nhà mình (nhà riêng dùng cùng cổng vào đảo, nhưng id phòng là id nhà). */
    goHome: () => goTo(homeRoomId(profileId())),
    goOut,
    /** Nút hành động giữa màn hình: cất món đồ ở gần (chỉ chủ nhà). */
    context() {
      if (!isOwner() || nearIndex < 0) return null;
      const item = FURNITURE[info.items[nearIndex]?.id];
      if (!item) return null;
      const index = nearIndex;
      return { label: `🧺 Cất ${item.name}`, run: () => this.pickup(index) };
    },
    update() {
      if (!isOwner()) return;
      const player = me();
      if (!player) return;
      const { x, z } = player.character.group.position;
      const next = nearestFurniture(info.items, x, z, HOME.pickupReach - 0.4);
      if (next !== nearIndex) {
        nearIndex = next;
        props.highlightHome(next, next >= 0 ? FURNITURE[info.items[next].id].r + 0.25 : 0);
      }
    },
  };
}
