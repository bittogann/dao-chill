// Danh sách bạn bè: giới hạn và làm sạch dữ liệu. Quan hệ bạn bè luôn hai chiều (cả hai cùng đồng ý).
export const FRIENDS = Object.freeze({ max: 50, askMs: 30_000, offlineDelayMs: 4000 });

const ID = /^[a-f0-9]{16}$/;

/** Giữ lại các mục hợp lệ, không trùng, không phải chính mình. */
export function cleanFriends(list, selfId) {
  if (!Array.isArray(list)) return [];
  const seen = new Set([selfId]);
  const result = [];
  for (const item of list) {
    if (!item || typeof item.id !== 'string' || !ID.test(item.id) || seen.has(item.id)) continue;
    seen.add(item.id);
    const name = typeof item.name === 'string' ? item.name.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 16) : '';
    result.push({ id: item.id, name: name || 'Bạn đảo' });
    if (result.length >= FRIENDS.max) break;
  }
  return result;
}
