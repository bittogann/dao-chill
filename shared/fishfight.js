// Pha giằng co với cá. Mô phỏng tất định theo nhịp cố định:
// client chạy để phản hồi tức thì, server chạy lại chuỗi thao tác để xác nhận.
// Chỉ dùng + - * / và min/max nên mọi trình duyệt cho cùng một kết quả.

export const TICK = 0.05;          // giây mỗi nhịp
export const MAX_TICKS = 900;      // 45 giây
export const MAX_TOGGLES = 600;
export const WARN_TICKS = 10;      // Báo trước cú vùng 0,5 giây
export const LIMITS = Object.freeze({ slack: 0.08, slackSeconds: 2.2, danger: 0.85 });

const clamp01 = (v) => Math.min(1, Math.max(0, v));

/** Server tạo "kịch bản" của con cá: độ khó và lịch các cú vùng. */
export function makeFight({ difficulty, rod = 0, perfectHook = false, calm = false }, rng = Math.random) {
  const surges = [];
  if (!calm) {
    let at = Math.round(24 + rng() * 26);
    while (at < MAX_TICKS) {
      const length = Math.round((0.55 + rng() * 0.4 + difficulty * 0.25) / TICK);
      const power = Math.round((0.45 + difficulty * 0.4 + rng() * 0.15) * 100) / 100;
      surges.push([at, length, power]);
      at += length + Math.round((1.5 + rng() * 2 + (1 - difficulty) * 1.4) / TICK);
    }
  }
  return { difficulty, rod: rod ? 1 : 0, start: perfectHook ? 0.38 : 0.24, perfectHook: Boolean(perfectHook), surges };
}

export function createFightState(params) {
  return { tick: 0, progress: params.start, tension: 0.3, slack: 0, clean: true, status: 'running' };
}

export const surgeAt = (params, tick) => params.surges.find(([at, len]) => tick >= at && tick < at + len) ?? null;

export const surgeSoon = (params, tick) => params.surges.some(([at]) => at > tick && at - tick <= WARN_TICKS);

/** Tiến một nhịp. status: running | caught | snapped | escaped */
export function stepFight(params, state, holding) {
  if (state.status !== 'running') return state;
  const d = params.difficulty;
  const surge = surgeAt(params, state.tick);
  const power = surge ? surge[2] : 0;

  if (holding) {
    const rise = 0.38 + d * 0.18 + (surge ? 0.78 * power : 0);
    state.tension = clamp01(state.tension + rise * TICK * (params.rod ? 0.8 : 1));
    const pull = surge ? 0.03 : 0.255 - d * 0.065;
    state.progress += pull * TICK * (params.rod ? 1.15 : 1);
  } else {
    state.tension = clamp01(state.tension - (surge ? 0.25 : 0.75) * TICK);
    state.progress -= (0.025 + d * 0.025 + 0.05 * power) * TICK;
  }
  state.progress = clamp01(state.progress);
  state.tick += 1;

  if (state.tension > LIMITS.danger) state.clean = false; // Mất thưởng "kéo hoàn hảo"
  state.slack = state.tension <= LIMITS.slack ? state.slack + TICK : Math.max(0, state.slack - TICK * 2);

  if (state.tension >= 1) state.status = 'snapped';
  else if (state.progress >= 1) state.status = 'caught';
  else if (state.progress <= 0 || state.slack >= LIMITS.slackSeconds || state.tick >= MAX_TICKS) state.status = 'escaped';
  return state;
}

/** @param {number[]} toggles các nhịp mà người chơi đổi giữa giữ và thả (bắt đầu từ thả). */
export function replayFight(params, toggles, ticks) {
  const valid = Number.isInteger(ticks) && ticks > 0 && ticks <= MAX_TICKS
    && Array.isArray(toggles) && toggles.length <= MAX_TOGGLES
    && toggles.every((t, i) => Number.isInteger(t) && t >= 0 && t < ticks && (i === 0 || t > toggles[i - 1]));
  if (!valid) return null;
  const state = createFightState(params);
  let holding = false;
  let next = 0;
  while (state.tick < ticks && state.status === 'running') {
    if (toggles[next] === state.tick) { holding = !holding; next += 1; }
    stepFight(params, state, holding);
  }
  return state.tick === ticks && state.status !== 'running' ? state : null;
}
