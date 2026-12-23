// Hình học hòn đảo: server dùng để kiểm tra vị trí, client dùng để dựng địa hình.
// Hệ trục theo Three.js: Y hướng lên, mặt biển tại y = 0, cầu cảng hướng +Z.

export const WORLD = Object.freeze({
  seaLevel: 0,
  islandRadius: 30,
  walkRadius: 29,       // Đi được tới mép nước nông
  beachStart: 24,       // Từ đây bãi cát thoải dần xuống biển
  grassRadius: 17,
  hillTopRadius: 7,     // Đỉnh đồi phẳng, nơi đặt lửa trại
  sandHeight: 0.4,
  hillHeight: 1.8,
  shoreDrop: 0.9,
  pier: Object.freeze({ halfWidth: 1.6, startZ: 25, endZ: 44, deckHeight: 0.9, rampLength: 2 }),
  spawn: Object.freeze({ x: 0, z: 11, radius: 4 }),
});

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (edge0, edge1, x) => {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Độ cao địa hình tự nhiên (không tính cầu cảng). */
export function terrainHeight(x, z) {
  const r = Math.hypot(x, z);
  const hill = WORLD.hillHeight * (1 - smoothstep(WORLD.hillTopRadius, WORLD.grassRadius, r));
  const shore = WORLD.shoreDrop * smoothstep(WORLD.beachStart, WORLD.islandRadius, r);
  return WORLD.sandHeight + hill - shore;
}

export function isOnPier(x, z) {
  const p = WORLD.pier;
  return Math.abs(x) <= p.halfWidth && z >= p.startZ && z <= p.endZ;
}

/** Độ cao mặt đất mà nhân vật đứng lên. */
export function groundHeight(x, z) {
  if (!isOnPier(x, z)) return terrainHeight(x, z);
  const p = WORLD.pier;
  const t = clamp((z - p.startZ) / p.rampLength, 0, 1);
  return lerp(terrainHeight(x, z), p.deckHeight, t);
}

/** Kéo một điểm về vùng đi được gần nhất (đảo hình tròn + cầu cảng). */
export function clampToWalkable(x, z) {
  const r = Math.hypot(x, z);
  if (r <= WORLD.walkRadius || isOnPier(x, z)) return { x, z };

  const k = WORLD.walkRadius / r;
  const onIsland = { x: x * k, z: z * k };
  const p = WORLD.pier;
  const onPier = { x: clamp(x, -p.halfWidth, p.halfWidth), z: clamp(z, p.startZ, p.endZ) };

  const dIsland = Math.hypot(x - onIsland.x, z - onIsland.z);
  const dPier = Math.hypot(x - onPier.x, z - onPier.z);
  return dIsland <= dPier ? onIsland : onPier;
}

export function randomSpawn() {
  const { x, z, radius } = WORLD.spawn;
  const angle = Math.random() * Math.PI * 2;
  const dist = Math.sqrt(Math.random()) * radius;
  const px = x + Math.cos(angle) * dist;
  const pz = z + Math.sin(angle) * dist;
  return { x: px, y: groundHeight(px, pz), z: pz, ry: 0 };
}
