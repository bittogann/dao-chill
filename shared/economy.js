// Luật chơi thuần túy (không phụ thuộc mạng hay DOM): server là nơi quyết định.
import { ECONOMY, FARM, FISH, FISHING, GARDEN, isPerfectCast, ITEMS, MUSHROOMS } from './activities.js';
import { discover, NEW_TAG } from './dex.js';
import { DEFAULT_OUTFIT } from './cosmetics.js';
import { emptyHome, publicHome } from './home.js';
import { emptyPets } from './pets.js';
import { emptyGames } from './minigame.js';
import { emptyQuests, questStatus } from './quests.js';
import { makeFight, MAX_TICKS, replayFight, TICK } from './fishfight.js';

const fail = (error) => ({ ok: false, error });
const has = (table, key) => typeof key === 'string' && Object.hasOwn(table, key);
const between = ([min, max], rng) => min + rng() * (max - min);

export function createProfile(id) {
  return { id, coins: ECONOMY.startCoins, rod: 0, bag: {}, dex: {}, best: {}, blocked: [], friends: [], owned: [], outfit: { ...DEFAULT_OUTFIT }, streak: { day: 0, count: 0 }, book: [], home: emptyHome(), pets: emptyPets(), games: emptyGames(), quests: emptyQuests(), consent: null };
}

export const emptyGarden = () => GARDEN.plots.map(() => null);

export function publicProfile({ id, coins, rod, bag, dex, best, owned, outfit, book, home, pets, games, quests, consent }, now = Date.now()) {
  return { age: consent?.age ?? null, id, coins, rod, bag: { ...bag }, dex: { ...dex }, best: { ...best }, owned: [...owned], outfit: { ...outfit }, book: [...(book ?? [])], home: publicHome(home ?? emptyHome()), pets: { owned: [...(pets?.owned ?? [])], active: pets?.active ?? null }, games: { day: games?.day ?? 0, plays: games?.plays ?? 0, best: games?.best ?? 0 }, quests: questStatus({ id, quests }, now) };
}

export function bagValue(bag) {
  return Object.entries(bag).reduce((sum, [id, count]) => sum + (ITEMS[id]?.price ?? 0) * count, 0);
}

// ---------- Câu cá ----------
export function rollFish({ rod, deep, power = 0 }, rng = Math.random) {
  const boost = (deep ? FISHING.deepBoost : 1)
    * (rod ? FISHING.proBoost : 1)
    * (1 + power * FISHING.farBoost)
    * (isPerfectCast(power) ? FISHING.perfectCastBoost : 1);
  const table = Object.entries(FISH).map(([id, f]) => [id, f.weight * (f.rare ? boost : 1)]);
  let ticket = rng() * table.reduce((sum, [, w]) => sum + w, 0);
  for (const [id, weight] of table) {
    ticket -= weight;
    if (ticket < 0) return id;
  }
  return table[0][0];
}

/** Ghi cá vào balo, tính cân nặng, kỷ lục và tiền thưởng. */
export function awardCatch(profile, id, size, perfect) {
  const fish = FISH[id];
  const [low, high] = fish.kg;
  const kg = Math.round((low + size * (high - low)) * 100) / 100;
  const isNew = !profile.dex[id];
  const record = !isNew && kg > (profile.best[id] ?? 0);
  const big = !fish.calm && size >= FISHING.bigSize;
  const clean = !fish.calm && perfect;
  const bonus = (big ? Math.round(fish.price * 0.5) : 0) + (clean ? Math.max(1, Math.round(fish.price * 0.25)) : 0);
  profile.dex[id] = (profile.dex[id] ?? 0) + 1;
  profile.bag[id] = (profile.bag[id] ?? 0) + 1;
  profile.best[id] = Math.max(kg, profile.best[id] ?? 0);
  profile.coins += bonus;
  return { fish: id, kg, isNew, record, big, perfect: clean, bonus };
}

/**
 * Một lượt câu: chờ -> (cá rỉa mồi) -> cá cắn -> giật cần -> giằng co -> xác nhận.
 * Giật lúc đang chờ hoặc lúc cá mới rỉa thì cá sợ chạy mất.
 */
export function createFishingSession({ profile, deep, power = 0, onNibble, onBite, onFight, onEnd, timing = FISHING, rng = Math.random }) {
  const timers = [];
  let phase = 'wait';
  let bitAt = 0;
  let fight = null; // { id, size, params, startedAt }
  const later = (ms, fn) => timers.push(setTimeout(fn, ms));
  const clear = () => timers.splice(0).forEach(clearTimeout);

  function finish(result) {
    if (phase === 'done') return;
    phase = 'done';
    clear();
    onEnd(result);
  }

  let at = between(timing.castDelay, rng) * (profile.rod ? 0.75 : 1) * (isPerfectCast(power) ? 0.8 : 1);
  const nibbles = Math.floor(rng() * (timing.maxNibbles + 1));
  for (let i = 0; i < nibbles; i += 1) {
    later(at, onNibble);
    at += between(timing.gap, rng);
  }
  const window = profile.rod ? timing.proWindow : timing.window;
  later(at, () => {
    phase = 'bite';
    bitAt = Date.now();
    onBite(window);
    later(window + timing.grace, () => finish({ ok: false, reason: 'late' }));
  });

  return {
    reel() {
      if (phase === 'wait') { finish({ ok: false, reason: 'early' }); return; }
      if (phase !== 'bite') return;
      clear();
      phase = 'fight';
      const id = rollFish({ rod: profile.rod, deep, power }, rng);
      const params = makeFight({
        difficulty: FISH[id].difficulty,
        calm: FISH[id].calm,
        rod: profile.rod,
        perfectHook: Date.now() - bitAt <= timing.perfectHook,
      }, rng);
      fight = { id, size: rng() ** 1.6, params, startedAt: Date.now() };
      later(MAX_TICKS * TICK * 1000 + 20_000, () => finish({ ok: false, reason: 'timeout' }));
      onFight(params);
    },
    /** Client báo chuỗi thao tác; kết quả được tính lại ở đây. */
    report(input) {
      if (phase !== 'fight') return;
      const state = replayFight(fight.params, input?.toggles, input?.ticks);
      const tooFast = state && Date.now() - fight.startedAt < state.tick * TICK * 1000 - timing.timeSlack;
      if (!state || tooFast) { finish({ ok: false, reason: 'invalid' }); return; }
      if (state.status !== 'caught') { finish({ ok: false, reason: state.status }); return; }
      finish({ ok: true, ...awardCatch(profile, fight.id, fight.size, state.clean) });
    },
    cancel() { finish({ ok: false, reason: 'cancel' }); },
  };
}

// ---------- Trồng nấm ----------
export function plant(garden, profile, ownerName, index, type, now = Date.now()) {
  if (!Number.isInteger(index) || index < 0 || index >= garden.length) return fail('Ô đất không hợp lệ.');
  if (!has(MUSHROOMS, type)) return fail('Không có loại nấm này.');
  if (garden[index]) return fail('Ô này đã có người trồng rồi.');
  if (garden.filter((p) => p?.owner === profile.id).length >= FARM.maxPerPlayer) {
    return fail(`Mỗi người trồng tối đa ${FARM.maxPerPlayer} ô. Thu hoạch bớt đã nhé!`);
  }
  const info = MUSHROOMS[type];
  if (profile.coins < info.cost) return fail(`Cần ${info.cost} vỏ sò để mua phôi ${info.name}.`);
  profile.coins -= info.cost;
  garden[index] = { type, owner: profile.id, ownerName, readyAt: now + info.grow, total: info.grow, watered: false };
  return { ok: true, message: `Đã gieo ${info.name}.` };
}

export function water(garden, profile, index, now = Date.now()) {
  const plot = garden[index];
  if (!plot) return fail('Ô này chưa trồng gì.');
  if (plot.watered) return fail('Ô này được tưới rồi.');
  const remaining = plot.readyAt - now;
  if (remaining <= 0) return fail('Nấm đã chín, hái được rồi!');
  plot.readyAt -= Math.round(remaining * FARM.waterCut);
  plot.watered = true;
  if (plot.owner === profile.id) return { ok: true, message: 'Đã tưới, nấm lớn nhanh hơn.' };
  profile.coins += FARM.helpReward;
  return { ok: true, message: `Tưới giúp ${plot.ownerName}: +${FARM.helpReward} vỏ sò.` };
}

export function harvest(garden, profile, index, now = Date.now(), rng = Math.random) {
  const plot = garden[index];
  if (!plot) return fail('Ô này chưa trồng gì.');
  if (now < plot.readyAt) return fail('Nấm chưa chín.');
  if (plot.owner !== profile.id && now < plot.readyAt + FARM.wildAfter) return fail(`Đây là nấm của ${plot.ownerName}.`);
  const count = plot.watered && rng() < FARM.bonusChance ? 2 : 1;
  profile.bag[plot.type] = (profile.bag[plot.type] ?? 0) + count;
  const isNew = discover(profile, plot.type);
  garden[index] = null;
  return { ok: true, message: `Thu hoạch ${count} ${MUSHROOMS[plot.type].name}!${isNew ? NEW_TAG : ''}` };
}

/** Gửi thời gian CÒN LẠI thay vì mốc giờ, để đồng hồ máy khách lệch cũng không sai. */
export function serializeGarden(garden, now = Date.now()) {
  return garden.map((p) => p && {
    type: p.type,
    owner: p.owner,
    ownerName: p.ownerName,
    total: p.total,
    watered: p.watered,
    remaining: Math.max(0, p.readyAt - now),
    wildIn: Math.max(0, p.readyAt + FARM.wildAfter - now),
  });
}

// ---------- Mua bán ----------
export function sellAll(profile) {
  const total = bagValue(profile.bag);
  if (total <= 0) return fail('Balo chưa có gì để bán.');
  profile.coins += total;
  profile.bag = {};
  return { ok: true, message: `Đã bán hết: +${total} vỏ sò.` };
}

export function buyProRod(profile) {
  if (profile.rod) return fail('Bạn đã có cần câu xịn rồi.');
  if (profile.coins < ECONOMY.proRodPrice) return fail(`Cần ${ECONOMY.proRodPrice} vỏ sò.`);
  profile.coins -= ECONOMY.proRodPrice;
  profile.rod = 1;
  return { ok: true, message: 'Đã mua cần câu xịn!' };
}
