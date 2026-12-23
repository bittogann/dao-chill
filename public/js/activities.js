// Điều phối câu cá, vườn nấm và mua bán ở phía client. Server quyết định kết quả.
import {
  FISH, FISHING, fishingSpot, isNearPlot, isNearShop, isPerfectCast, MUSHROOMS, nearestPlot,
} from '../../shared/activities.js';
import { EVENTS } from '../../shared/config.js';
import { isNearBoutique } from '../../shared/cosmetics.js';
import { createFightState, MAX_TOGGLES, stepFight, surgeAt, surgeSoon, TICK } from '../../shared/fishfight.js';

export function formatTime(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

const FAIL_TEXT = {
  early: 'Giật sớm quá, cá sợ chạy mất rồi!',
  late: 'Chậm tay rồi, cá nhả mồi mất.',
  snapped: 'Đứt dây! Nhớ thả tay khi cá vùng.',
  escaped: 'Cá sổng mất! Đừng thả tay quá lâu.',
  invalid: 'Lượt câu bị hủy, thử lại nhé.',
  timeout: 'Lượt câu bị hủy, thử lại nhé.',
};
const READY_DELAY = 0.6; // Thời gian chuẩn bị tay trước khi giằng co

/** Thanh lực chạy 0 -> 1 -> 0. */
const aimPower = (elapsed) => {
  const phase = (elapsed % FISHING.aimPeriod) / FISHING.aimPeriod;
  return phase < 0.5 ? phase * 2 : 2 - phase * 2;
};

export function createActivities({ net, hud, view, labels, players, selfId, flushMove, onCast, sfx, catchFx, nearby }) {
  const state = { profile: null, plots: [], fishing: null };
  const holds = new Set();
  let aimStart = 0;
  let power = 0;
  let fight = null;
  let nibbleTimer = 0;
  let resultTimer = 0;
  let readyAt = 0; // Chặn bấm nhầm ngay sau khi xong một lượt

  const me = () => players.get(selfId()) ?? null;
  const inLine = () => ['wait', 'nibble', 'bite'].includes(state.fishing);

  function setProfile(profile) {
    state.profile = profile;
    view.setProfile(profile);
  }

  function setGarden(plots) {
    const now = performance.now();
    state.plots = plots.map((p) => p && { ...p, readyAt: now + p.remaining, wildAt: now + p.wildIn });
  }

  function setPhase(phase, text) {
    state.fishing = phase;
    view.setFishing(phase, text);
  }

  function endFishing() {
    state.fishing = null;
    fight = null;
    holds.clear();
    clearTimeout(nibbleTimer);
    clearTimeout(resultTimer);
    const player = me();
    if (player) {
      player.character.setFishing(null);
      player.fightView = null;
    }
    view.setFishing(null);
    readyAt = performance.now() + 700;
  }

  /** Bước 1: ngắm và canh lực ném. */
  function aim() {
    const player = me();
    if (!player || state.fishing) return;
    const { character } = player;
    const spot = fishingSpot(character.group.position.x, character.group.position.z);
    if (!spot) return;
    view.closeSheet();
    character.setEmote(null);
    character.anim = 'idle';
    character.group.rotation.y = spot.yaw;
    aimStart = performance.now();
    power = 0;
    character.setFishing({ power: 0, aim: true });
    onCast(spot);
    setPhase('aim');
  }

  /** Bước 2: ném. */
  async function throwLine() {
    const player = me();
    if (!player) return;
    const { character } = player;
    const thrown = power;
    character.setFishing({ power: thrown });
    flushMove(character);
    setPhase('pending');
    sfx('cast');
    const result = await net.cast(thrown);
    if (state.fishing !== 'pending') { if (result.ok) net.cancelFish(); return; }
    if (!result.ok) { endFishing(); hud.toast(result.error); return; }
    if (isPerfectCast(thrown)) { labels.say(selfId(), '✨ Ném đẹp!', 1500); sfx('perfect'); }
    setPhase('wait');
  }

  function press() {
    if (state.fishing === 'aim') throwLine();
    else if (inLine()) net.reel(); // Bước 3: giật cần
  }

  function cancel() {
    if (!state.fishing) return;
    if (!['aim', 'pending'].includes(state.fishing)) net.cancelFish();
    endFishing();
  }

  /** Bước 4: giằng co. */
  function runFight(dt) {
    const { params } = fight;
    const s = fight.state;
    fight.clock = Math.min(fight.clock + dt, 0.5);
    while (fight.clock >= TICK && s.status === 'running') {
      const want = holds.size > 0;
      if (want !== fight.holding && fight.toggles.length < MAX_TOGGLES) {
        fight.holding = want;
        fight.toggles.push(s.tick);
      }
      stepFight(params, s, fight.holding);
      fight.clock -= TICK;
    }
    const surging = Boolean(surgeAt(params, s.tick));
    const soon = !surging && surgeSoon(params, s.tick);
    if (surging && !fight.surging) { sfx('surge'); navigator.vibrate?.(70); }
    if (soon && !fight.soon) sfx('warn');
    Object.assign(fight, { surging, soon });

    const player = me();
    if (player) player.fightView = { progress: s.progress, tension: s.tension, surging, size: 0.2 + params.difficulty * 0.8 };
    view.setFight(s, { surging, soon, holding: fight.holding, ready: fight.clock >= 0 });

    if (s.status !== 'running') {
      const report = { ticks: s.tick, toggles: fight.toggles };
      fight = null;
      setPhase('result', s.status === 'caught' ? 'Kéo lên rồi!' : s.status === 'snapped' ? 'Phựt!' : 'Ôi không…');
      resultTimer = setTimeout(endFishing, 8000);
      net.fishDone(report); // Gửi sau cùng: kết quả có thể về ngay lập tức
    }
  }

  async function act(send) {
    const player = me();
    if (!player) return;
    flushMove(player.character);
    const result = await send();
    if (result.profile) setProfile(result.profile);
    hud.toast(result.ok ? result.message : result.error);
  }

  /** Hành động phù hợp với chỗ đang đứng. */
  function context() {
    const player = me();
    if (!player || !state.profile) return null;
    const { x, z } = player.character.group.position;
    const index = nearestPlot(x, z);
    if (index >= 0) {
      const plot = state.plots[index];
      if (!plot) return { label: '🌱 Trồng nấm', run: () => view.openPlant(index) };
      const now = performance.now();
      const { name } = MUSHROOMS[plot.type];
      const mine = plot.owner === state.profile.id;
      const whose = mine ? '' : ` của ${plot.ownerName}`;
      if (now >= plot.readyAt) {
        if (mine || now >= plot.wildAt) return { label: `🧺 Thu hoạch ${name}`, run: () => act(() => net.garden({ action: 'harvest', plot: index })) };
        return { label: `🍄 ${name}${whose} đã chín` };
      }
      const left = formatTime(plot.readyAt - now);
      if (!plot.watered) return { label: `💧 Tưới ${name}${whose} · ${left}`, run: () => act(() => net.garden({ action: 'water', plot: index })) };
      return { label: `⏳ ${name}${whose} · ${left}` };
    }
    const other = nearby();
    if (other) return other;
    if (isNearShop(x, z)) return { label: '🏪 Quầy nước dừa', run: () => view.openShop() };
    if (isNearBoutique(x, z)) return { label: '👗 Tiệm Xinh', run: () => view.openWardrobe(true) };
    const spot = fishingSpot(x, z);
    if (spot) return { label: spot.deep ? '🎣 Thả câu (nước sâu)' : '🎣 Thả câu', run: aim };
    return null;
  }

  net.on(EVENTS.PROFILE, ({ profile }) => setProfile(profile));
  net.on(EVENTS.GARDEN_STATE, ({ plots }) => setGarden(plots));
  net.on(EVENTS.PLAYER_ACTION, ({ id, fishing }) => {
    if (id !== selfId()) players.get(id)?.character.setFishing(fishing);
  });
  net.on(EVENTS.FISH_NIBBLE, () => {
    if (!inLine()) return;
    setPhase('nibble');
    sfx('nibble');
    me()?.gear?.nibble();
    nibbleTimer = setTimeout(() => { if (state.fishing === 'nibble') setPhase('wait'); }, 650);
  });
  net.on(EVENTS.FISH_BITE, ({ window: ms }) => {
    if (!inLine()) return;
    clearTimeout(nibbleTimer);
    setPhase('bite');
    sfx('bite');
    me()?.gear?.bite(ms);
    labels.say(selfId(), '❗ Cắn câu!', ms);
    navigator.vibrate?.(120);
  });
  net.on(EVENTS.FISH_FIGHT, ({ params }) => {
    if (!inLine()) return;
    clearTimeout(nibbleTimer);
    fight = { params, state: createFightState(params), toggles: [], holding: false, clock: -READY_DELAY, surging: false, soon: false };
    const player = me();
    if (player) player.character.setFishing({ ...player.character.fishing, fight: true });
    labels.say(selfId(), params.perfectHook ? '⚡ Giật đẹp!' : '🎣 Dính câu!', 1200);
    sfx(params.perfectHook ? 'perfect' : 'nibble');
    setPhase('fight');
  });
  net.on(EVENTS.FISH_END, (result) => {
    const { ok, reason, profile } = result;
    if (profile) setProfile(profile);
    // Phản hồi hủy của lượt cũ không được đụng tới lượt đang ngắm/ném.
    if (!state.fishing || (reason === 'cancel' && ['aim', 'pending'].includes(state.fishing))) return;
    const player = me();
    const from = player?.gear?.bobberPosition.clone();
    endFishing();
    if (ok) {
      view.showCatch(result);
      sfx('catch');
      if (player && from) catchFx.leap(from, player.character, result.fish, result.big ? 1 : 0.4);
      labels.say(selfId(), `${FISH[result.fish].icon} ${FISH[result.fish].name} ${result.kg} kg!`, 3500);
    } else if (FAIL_TEXT[reason]) {
      if (reason === 'snapped') sfx('snap');
      labels.say(selfId(), reason === 'snapped' ? '💥' : '💨', 1200);
      hud.toast(FAIL_TEXT[reason]);
    }
  });
  net.on(EVENTS.FISH_CAUGHT, ({ id, fish, kg }) => {
    const player = players.get(id);
    if (!player) return;
    const { position } = player.character.group;
    const spot = fishingSpot(position.x, position.z);
    const from = player.gear?.bobberPosition.clone() ?? position.clone().set(spot?.bobber.x ?? position.x, 0, spot?.bobber.z ?? position.z);
    catchFx.leap(from, player.character, fish);
    labels.say(id, `${FISH[fish].icon} ${FISH[fish].name} ${kg} kg!`, 3500);
    if (FISH[fish].rare) hud.addSystem(`${player.nickname} vừa câu được ${FISH[fish].name} ${kg} kg!`);
  });

  return {
    state,
    setProfile,
    press,
    cancel,
    isFishing: () => Boolean(state.fishing),
    /** Đang câu hoặc vừa xong: phím Space/E không được làm việc khác. */
    isBusy: () => Boolean(state.fishing) || performance.now() < readyAt,
    /** Đang giằng co: khóa di chuyển để không lỡ tay mất cá. */
    isLocked: () => state.fishing === 'fight' || state.fishing === 'result',
    setHold(source, held) {
      if (source === null) holds.clear();
      else if (held) holds.add(source);
      else holds.delete(source);
    },
    join({ profile, garden }) {
      this.reset();
      setProfile(profile);
      setGarden(garden);
    },
    reset() {
      endFishing();
      holds.clear();
      readyAt = 0;
      view.reset();
    },
    /** Phím E hoặc nút giữa màn hình. */
    primary() {
      if (state.fishing) { press(); return; }
      if (performance.now() < readyAt) return;
      if (view.sheet()) { view.closeSheet(); return; }
      context()?.run?.();
    },
    plant: (plot, type) => { view.closeSheet(); return act(() => net.garden({ action: 'plant', plot, type })); },
    shop: (action) => act(() => net.shop(action)),
    update(dt) {
      const player = me();
      if (state.fishing === 'aim' && player) {
        power = aimPower(performance.now() - aimStart);
        player.character.setFishing({ power, aim: true });
        view.setAim(power, isPerfectCast(power));
      }
      if (state.fishing === 'fight' && fight) runFight(dt);
      const sheet = view.sheet();
      if (player && sheet) {
        const { x, z } = player.character.group.position;
        if ((sheet.kind === 'shop' && !isNearShop(x, z)) || (sheet.kind === 'plant' && !isNearPlot(sheet.plot, x, z)) || (sheet.kind === 'wardrobe' && sheet.shop && !isNearBoutique(x, z, 0.6))) view.closeSheet();
      }
      view.setAction(state.fishing || view.sheet() ? null : context());
    },
  };
}
