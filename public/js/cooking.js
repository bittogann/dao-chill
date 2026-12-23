// Nấu ăn ở bếp lửa phía client: chọn món, canh lửa, lấy ra đúng lúc. Server quyết định kết quả.
import { COOK, FIRE, RECIPES } from '../../shared/cooking.js';
import { EVENTS } from '../../shared/config.js';
import { DISHES } from '../../shared/dishes.js';
import { groundHeight } from '../../shared/world.js';

const TIP_RADIUS = 2.2; // Đứng trong vòng này thì hiện nút "Nấu ăn" (ngoài vòng đá, trong vòng ghế gỗ)

export function createCooking({ net, hud, view, labels, players, selfId, flushMove, sfx, effects, onProfile }) {
  let cook = null; // { recipe, start, marks, busy }
  const me = () => players.get(selfId()) ?? null;
  const firePoint = () => Object.assign(me().character.group.position.clone(), { x: FIRE.x + 0.4, y: groundHeight(FIRE.x, FIRE.z) + 0.9, z: FIRE.z });

  function stop() {
    cook = null;
    view.setCooking(null);
  }

  async function start(recipe) {
    const player = me();
    if (!player || cook) return;
    view.closeSheet();
    flushMove(player.character);
    const sent = performance.now();
    const result = await net.cook('start', recipe);
    const received = performance.now();
    if (result.profile) onProfile(result.profile);
    if (!result.ok) { hud.toast(result.error); return; }
    cook = { recipe, marks: result.marks, start: (sent + received) / 2, busy: false }; // Mốc giờ ước tính của server
    sfx('pick');
    labels.say(selfId(), '🍳', 2500);
  }

  async function take() {
    if (!cook || cook.busy) return;
    cook.busy = true;
    const result = await net.cook('take');
    if (!cook) return; // Server đã kết thúc lượt (cháy, bỏ đi) trong lúc chờ
    cook.busy = false;
    if (result.profile) onProfile(result.profile);
    if (result.raw) { hud.toast(result.error); return; }
    stop();
    if (result.ok) {
      const dish = DISHES[result.dish];
      hud.toast(result.message);
      labels.say(selfId(), `${dish.icon} ${dish.name}${result.perfect ? ' ✨' : ''}`, 3200);
      sfx(result.perfect ? 'perfect' : 'catch');
      for (let i = 0; i < (result.perfect ? 12 : 5); i += 1) effects.heart(firePoint());
    } else {
      hud.toast(result.error);
      sfx('snap');
      labels.say(selfId(), '💨', 1500);
    }
  }

  async function cancel() {
    if (!cook) return;
    stop();
    const result = await net.cook('cancel');
    if (result.profile) onProfile(result.profile);
  }

  net.on(EVENTS.COOK_END, ({ result, message, profile }) => {
    if (profile) onProfile(profile);
    if (!cook) return;
    stop();
    if (message) hud.toast(message);
    if (result === 'burnt') { sfx('snap'); labels.say(selfId(), '💨', 1500); }
  });
  // Người khác nấu: bong bóng nhỏ phía trên đầu họ
  net.on(EVENTS.COOK_STATE, ({ id, recipe, result, dish }) => {
    if (id === selfId()) return;
    if (recipe) labels.say(id, '🍳', 2500);
    else if (result === 'perfect' || result === 'good') labels.say(id, `${DISHES[dish]?.icon ?? '🍽️'}${result === 'perfect' ? ' ✨' : ''}`, 3000);
    else if (result === 'burnt') labels.say(id, '💨', 1500);
  });

  return {
    active: () => Boolean(cook),
    take,
    cancel,
    start,
    /** Nút hành động ở giữa màn hình. */
    context() {
      const player = me();
      if (!player) return null;
      if (cook) return { label: '🍳 LẤY RA!', run: take };
      const { x, z } = player.character.group.position;
      if (Math.hypot(x - FIRE.x, z - FIRE.z) <= TIP_RADIUS && Math.hypot(x - FIRE.x, z - FIRE.z) > 1.2) return { label: '🔥 Nấu ăn', run: () => view.openCook() };
      return null;
    },
    reset() {
      if (cook) stop();
    },
    update() {
      const player = me();
      if (player && view.sheet()?.kind === 'cook') {
        const { x, z } = player.character.group.position;
        if (Math.hypot(x - FIRE.x, z - FIRE.z) > COOK.reach + 0.6) view.closeSheet();
      }
      if (!cook) return;
      const { marks } = cook;
      const total = marks.burn + 900 * (marks.ready / RECIPES[cook.recipe].cook); // Chừa thêm chút phần cháy cuối thanh
      const elapsed = performance.now() - cook.start;
      const phase = elapsed < marks.ready ? 'raw' : elapsed >= marks.burn ? 'burning' : elapsed >= marks.perfect[0] && elapsed <= marks.perfect[1] ? 'perfect' : 'good';
      const text = { raw: `Đang nướng ${DISHES[RECIPES[cook.recipe].dish].icon}… chờ chín nhé`, good: 'Chín rồi! Chờ vàng ươm để được thưởng', perfect: 'VÀNG ƯƠM! LẤY RA NGAY!', burning: 'Sắp cháy rồi!!' }[phase];
      view.setCooking({
        text, phase, mark: elapsed / total, good: [marks.ready / total, marks.burn / total], perfect: [marks.perfect[0] / total, marks.perfect[1] / total],
      });
      if (phase !== 'raw' && Math.random() < 0.04) effects.puff(firePoint(), 0.8, '#d9d4cf');
    },
  };
}
