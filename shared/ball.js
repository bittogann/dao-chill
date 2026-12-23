// Bóng biển: vật lý thuần túy. Server chạy bản chính, client dùng cùng luật để nội suy.
// y là độ cao so với mặt đất ngay dưới quả bóng.
export const PITCH = Object.freeze({ x: -4.5, z: 20.2, r: 4.8, goalLine: 4.3, goalHalf: 1.05, goalHeight: 1.35 });
export const BALL_RADIUS = 0.34;
export const KICK = Object.freeze({ walk: 4.4, run: 7, strong: 8.6, lift: 1.6, strongLift: 4.4 });

export const createBall = () => ({ x: PITCH.x, y: 0, z: PITCH.z, vx: 0, vy: 0, vz: 0, by: null });

export const ballMoving = (b) => b.vx !== 0 || b.vz !== 0 || b.vy !== 0 || b.y > 0;

export function kickBall(ball, from, strong = false) {
  let dx = ball.x - from.x;
  let dz = ball.z - from.z;
  let d = Math.hypot(dx, dz);
  if (d < 0.05) { dx = Math.sin(from.ry ?? 0); dz = Math.cos(from.ry ?? 0); d = 1; }
  const speed = strong ? KICK.strong : from.anim === 'run' ? KICK.run : KICK.walk;
  ball.vx = (dx / d) * speed;
  ball.vz = (dz / d) * speed;
  ball.vy = strong ? KICK.strongLift : KICK.lift;
  ball.by = from.id ?? null;
}

/** Trả về 'left' / 'right' nếu bóng vừa lọt gôn (bóng được đặt lại giữa sân). */
export function stepBall(ball, dt) {
  if (!ballMoving(ball)) return null;
  ball.x += ball.vx * dt;
  ball.z += ball.vz * dt;
  ball.vy -= 12 * dt;
  ball.y += ball.vy * dt;
  if (ball.y <= 0) {
    ball.y = 0;
    ball.vy = ball.vy < -1.2 ? -ball.vy * 0.58 : 0;
    const grip = Math.max(0, 1 - 1.15 * dt);
    ball.vx *= grip;
    ball.vz *= grip;
  }

  const dx = ball.x - PITCH.x;
  const dz = ball.z - PITCH.z;
  if (Math.abs(dx) > PITCH.goalLine && Math.abs(dz) < PITCH.goalHalf && ball.y < PITCH.goalHeight && dx * ball.vx > 0) {
    Object.assign(ball, { ...createBall(), y: 1.8, by: ball.by }); // Thả lại bóng từ trên cao
    return dx < 0 ? 'left' : 'right';
  }
  // Viền sân: bật ngược lại
  const d = Math.hypot(dx, dz);
  const limit = PITCH.r - BALL_RADIUS * 0.5;
  if (d > limit) {
    const nx = dx / d;
    const nz = dz / d;
    ball.x = PITCH.x + nx * limit;
    ball.z = PITCH.z + nz * limit;
    const out = ball.vx * nx + ball.vz * nz;
    if (out > 0) {
      ball.vx = (ball.vx - 2 * out * nx) * 0.72;
      ball.vz = (ball.vz - 2 * out * nz) * 0.72;
    }
  }
  if (ball.y === 0 && ball.vy === 0 && Math.hypot(ball.vx, ball.vz) < 0.12) Object.assign(ball, { vx: 0, vz: 0 });
  return null;
}

const round = (v) => Math.round(v * 100) / 100;
export const serializeBall = ({ x, y, z, vx, vy, vz }) => ({ x: round(x), y: round(y), z: round(z), vx: round(vx), vy: round(vy), vz: round(vz) });
