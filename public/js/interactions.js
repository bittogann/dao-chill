// Điều phối tương tác ở phía client: bạn bè, ghế ngồi, cây dừa, đồ biển, bóng biển.
import { GOODS, ITEMS } from '../../shared/activities.js';
import { BUG, BUG_SPOTS, BUGS } from '../../shared/bugs.js';
import { PITCH } from '../../shared/ball.js';
import { EMOTES, EVENTS } from '../../shared/config.js';
import { GATHER, nearestPalm, nearestSeat, nearestShell, SEATS, SHELL_SPOTS, SOCIAL, within } from '../../shared/interactions.js';
import { groundHeight } from '../../shared/world.js';

const nearestBug = (x, z, usable) => {
  let best = -1;
  let distance = BUG.reach;
  BUG_SPOTS.forEach((spot, i) => {
    const d = Math.hypot(spot.x - x, spot.z - z);
    if (d <= distance && usable(i)) { best = i; distance = d; }
  });
  return best;
};

const CONFETTI = ['#ff5d8f', '#ffd23f', '#2fa8ff', '#70e000'];

export function createInteractions({ net, hud, view, labels, players, selfId, flushMove, sfx, effects, props, island, onProfile, stopFishing, isFishing }) {
  let invite = null;      // { from, until }
  let drinkUntil = 0;
  let lastKick = 0;
  const palmReadyAt = new Map();

  const me = () => players.get(selfId()) ?? null;
  const at = () => me()?.character.group.position;
  const vector = (x, y, z) => Object.assign(me().character.group.position.clone(), { x, y, z });

  const seatTaken = (i) => [...players.entries()].some(([id, p]) => id !== selfId() && p.character.emote?.seat === i);

  /** Người chơi khác ở gần nhất, đủ gần để chơi cùng. */
  function buddy() {
    const mine = at();
    if (!mine) return null;
    let best = null;
    let distance = SOCIAL.reach;
    for (const [id, player] of players) {
      if (id === selfId()) continue;
      const p = player.character.group.position;
      const d = Math.hypot(p.x - mine.x, p.z - mine.z);
      if (d <= distance) { best = { id, nickname: player.nickname }; distance = d; }
    }
    return best;
  }

  /** Gửi một yêu cầu, hiện lời nhắn và cập nhật balo. */
  async function act(send) {
    const player = me();
    if (!player) return { ok: false };
    flushMove(player.character);
    const result = await send();
    if (result.profile) onProfile(result.profile);
    const message = result.ok ? result.message : result.error;
    if (message) hud.toast(message);
    return result;
  }

  async function sit(index) {
    const result = await act(() => net.sit(index));
    const player = me();
    if (!result.ok || !player) return;
    const seat = SEATS[index];
    player.character.group.position.set(seat.x, groundHeight(seat.x, seat.z), seat.z);
    player.character.group.rotation.y = seat.ry;
    player.character.anim = 'idle';
    player.character.setEmote('sit', 0, { seat: index });
  }

  function stand() {
    me()?.character.setEmote(null);
    net.sendEmote(null);
  }

  async function pick(slot) {
    const spot = SHELL_SPOTS[slot];
    const result = await act(() => net.pickShell(slot));
    const player = me();
    if (!result.ok || !player) return;
    sfx('pick');
    props.flyIcon(GOODS[result.item].icon, vector(spot.x, groundHeight(spot.x, spot.z) + 0.3, spot.z), player.character);
  }

  async function catchBug(index) {
    const spot = BUG_SPOTS[index];
    const type = props.bugType(index);
    const result = await act(() => net.catchBug(index));
    const player = me();
    if (!player) return;
    if (result.spooked) { sfx('thud'); return; }
    if (!result.ok) return;
    sfx('pick');
    props.flyIcon(BUGS[result.item]?.icon ?? BUGS[type].icon, vector(spot.x, groundHeight(spot.x, spot.z) + 0.6, spot.z), player.character);
  }

  function kick(strong) {
    const player = me();
    const now = performance.now();
    if (!player || now - lastKick < 340) return;
    lastKick = now;
    flushMove(player.character);
    net.kick(strong);
    sfx('kick');
    for (let i = 0; i < 4; i += 1) effects.puff(vector(props.ball.x, groundHeight(props.ball.x, props.ball.z), props.ball.z), 1.3);
  }

  function context() {
    const player = me();
    if (!player) return null;
    const { x, z } = player.character.group.position;
    if (player.character.emote?.seat !== null && player.character.emote?.seat !== undefined) return { label: '🧍 Đứng dậy', run: stand };
    const seat = nearestSeat(x, z, (i) => !seatTaken(i));
    if (seat >= 0) return { label: '🪵 Ngồi khúc gỗ', run: () => sit(seat) };
    const bug = nearestBug(x, z, props.bugReady);
    if (bug >= 0) {
      const info = BUGS[props.bugType(bug)];
      return player.character.anim === 'run'
        ? { label: `🤫 ${info.icon} Đi nhẹ thôi, đừng chạy…` }
        : { label: `🥅 Bắt ${info.name} ${info.icon}`, run: () => catchBug(bug) };
    }
    const shell = nearestShell(x, z, props.shellReady);
    if (shell >= 0) return { label: '🏖️ Nhặt đồ biển', run: () => pick(shell) };
    const palm = nearestPalm(x, z);
    if (palm >= 0) {
      const wait = (palmReadyAt.get(palm) ?? 0) - performance.now();
      if (wait > 0) return { label: `🌴 Chờ dừa mọc · ${Math.ceil(wait / 1000)}s` };
      return { label: '🌴 Rung cây dừa', run: () => act(() => net.shakePalm(palm)) };
    }
    if (within({ x, z }, props.ball, GATHER.kickReach)) return { label: '⚽ Sút mạnh', run: () => kick(true) };
    return null;
  }

  async function answer(accept) {
    if (!invite) return;
    const { from } = invite;
    invite = null;
    view.hideInvite();
    if (accept) stopFishing();
    await act(() => net.socialReply(from, accept));
  }

  function reset() {
    invite = null;
    drinkUntil = 0;
    palmReadyAt.clear();
    props.clear();
    view.hideInvite();
    view.setBuddy(null);
  }

  net.on(EVENTS.SOCIAL_INVITE, ({ from, nickname, type, ms }) => {
    invite = { from, until: performance.now() + ms };
    view.showInvite({ icon: EMOTES[type].icon, text: `${nickname} ${EMOTES[type].ask}`, ms });
    labels.say(from, `${EMOTES[type].icon} ?`, 3000);
    sfx('invite');
    navigator.vibrate?.(60);
  });
  net.on(EVENTS.SOCIAL_RESULT, ({ message, closeInvite }) => {
    if (closeInvite) { invite = null; view.hideInvite(); }
    if (message) hud.toast(message);
  });
  net.on(EVENTS.SOCIAL_PLAY, ({ type, players: pair }) => {
    for (const { id, x, y, z, ry, mirror, partner } of pair) {
      const player = players.get(id);
      if (!player) continue;
      const { character } = player;
      if (id === selfId()) {
        stopFishing();
        view.closeSheet();
        character.group.position.set(x, y, z);
        character.group.rotation.y = ry;
        character.anim = 'idle';
      } else {
        Object.assign(player.target, { x, y, z, ry, anim: 'idle' });
      }
      character.setEmote(type, 0, { mirror, partner });
    }
  });
  net.on(EVENTS.GIFTED, ({ from, to, item }) => {
    const giver = players.get(from);
    const receiver = players.get(to);
    if (!giver || !receiver || !ITEMS[item]) return;
    const { position } = giver.character.group;
    props.flyIcon(ITEMS[item].icon, Object.assign(position.clone(), { y: position.y + 1.4 }), receiver.character);
    labels.say(from, `🎁 ${ITEMS[item].icon}`, 2500);
    for (let i = 0; i < 6; i += 1) effects.heart(receiver.character.group.position);
    if (to === selfId()) {
      const text = `${giver.nickname} tặng bạn ${ITEMS[item].icon} ${ITEMS[item].name}!`;
      hud.toast(text);
      hud.addSystem(text);
      sfx('gift');
    }
  });
  net.on(EVENTS.PALM_SHAKE, ({ id, palm, drop }) => {
    const player = players.get(id);
    island.shakePalm(palm);
    palmReadyAt.set(palm, performance.now() + GATHER.palmCooldown);
    const top = island.crownPosition(palm);
    for (let i = 0; i < 14; i += 1) effects.puff(top, 2.2, '#58cc45');
    if (id === selfId()) sfx('shake');
    if (drop && player) props.dropCoconut(top, player.character, id === selfId() ? () => sfx('thud') : undefined);
  });
  net.on(EVENTS.SHELLS_STATE, ({ remaining }) => props.setShells(remaining));
  net.on(EVENTS.BUGS_STATE, ({ bugs }) => props.setBugs(bugs));
  net.on(EVENTS.PLAYER_DRINK, ({ id, ms }) => {
    const player = players.get(id);
    if (!player) return;
    player.character.drink = ms / 1000;
    if (id === selfId()) { drinkUntil = performance.now() + ms; sfx('sip'); }
  });
  net.on(EVENTS.BALL_STATE, (ball) => props.setBall(ball));
  net.on(EVENTS.BALL_GOAL, ({ id, nickname }) => {
    for (const side of [-1, 1]) {
      const x = PITCH.x + side * PITCH.goalLine;
      if (me()) for (let i = 0; i < 16; i += 1) effects.puff(vector(x, groundHeight(x, PITCH.z) + 1, PITCH.z), 2.6, CONFETTI[i % 4]);
    }
    if (id) labels.say(id, '⚽ VÀOOO!', 2800);
    if (nickname) hud.addSystem(`⚽ ${nickname} ghi bàn!`);
    if (at() && within(at(), PITCH, 12)) sfx('goal');
  });

  return {
    context,
    buddy,
    answer,
    /** Cất lời mời của một người (vừa bị chặn). */
    dismiss(id) {
      if (invite?.from !== id) return;
      invite = null;
      view.hideInvite();
    },
    ask: (id, type) => { stopFishing(); view.closeSheet(); return act(() => net.socialAsk(id, type)); },
    gift: (id, item) => { view.closeSheet(); return act(() => net.gift(id, item)); },
    speed: () => (performance.now() < drinkUntil ? GATHER.drinkSpeed : 1),
    /** Chạy vào bóng là đá luôn. */
    touchBall(moving) {
      const mine = at();
      if (moving && mine && props.ball.y < 1.1 && within(mine, props.ball, 0.78)) kick(false);
    },
    join(world) {
      reset();
      props.setShells(world.shells);
      props.setBugs(world.bugs);
      props.setBall(world.ball);
    },
    reset,
    update() {
      const player = me();
      if (!player) return;
      if (invite && performance.now() > invite.until) { invite = null; view.hideInvite(); }

      const { emote } = player.character;
      // Bạn nhảy đã bỏ đi thì mình cũng dừng
      if (emote?.partner && emote.time > 0.8) {
        const other = players.get(emote.partner)?.character.emote;
        if (!other || other.type !== emote.type) stand();
      }
      // Tia sáng đúng lúc hai bàn tay chạm nhau, tim bay khi ôm
      for (const { character } of players.values()) {
        const current = character.emote;
        if (!current?.partner || current.mirror) continue;
        const partner = players.get(current.partner)?.character;
        if (!partner) continue;
        const a = character.group.position;
        const b = partner.group.position;
        if (current.type === 'highfive' && current.time >= 0.68 && !current.clapped) {
          current.clapped = true;
          const middle = Object.assign(a.clone(), { x: (a.x + b.x) / 2, y: a.y + 1.05, z: (a.z + b.z) / 2 });
          for (let i = 0; i < 14; i += 1) effects.puff(middle, 2, '#ffe27a');
          if (current.partner === selfId() || character === player.character) sfx('clap');
        }
        if (current.type !== 'highfive' && current.time > (current.nextHeart ?? 0.3)) {
          current.nextHeart = current.time + (current.type === 'hug' ? 0.28 : 0.8);
          effects.heart(Object.assign(a.clone(), { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }));
        }
      }

      const near = isFishing() || view.sheet() ? null : buddy();
      view.setBuddy(near);
      const sheet = view.sheet();
      if (sheet?.target && !within(at(), players.get(sheet.target)?.character.group.position, SOCIAL.reach + 0.6)) view.closeSheet();
    },
  };
}
