// Đồng ý điều khoản, nhóm tuổi khai báo và các giới hạn an toàn cho trẻ em. Dùng chung cho server, client và test.
// Lưu ý: game không có tài khoản nên KHÔNG xác minh được tuổi; đây là tuổi do người chơi tự khai.

export const LEGAL = Object.freeze({
  version: 1,          // Tăng số này khi điều khoản đổi nội dung quan trọng: mọi người phải đồng ý lại
  breakMinutes: 60,    // Nhắc nghỉ ngơi sau mỗi chừng này phút chơi liên tục
  exportLimit: 3,
});

export const AGE_BANDS = Object.freeze(['u13', 'u16', 'adult']);
export const AGE_LABELS = Object.freeze({ u13: 'Dưới 13 tuổi', u16: '13–15 tuổi', adult: 'Từ 16 tuổi' });
const RANK = { u13: 0, u16: 1, adult: 2 };

/** Có cần sự đồng ý của bố mẹ / người giám hộ (người dưới 16 tuổi). */
export const isMinor = (age) => age === 'u13' || age === 'u16';
/** Chat chung: tắt với người dưới 13 tuổi. */
export const canPublicChat = (age) => age !== 'u13';
/** Tin nhắn riêng: tắt với mọi người dưới 16 tuổi, và không ai nhắn riêng được cho họ. */
export const canDm = (age) => !isMinor(age);

/** Nhóm tuổi chặt hơn (nhỏ hơn): không cho đổi sang nhóm lớn hơn sau khi đã khai. */
export const strictest = (a, b) => (!a ? b : !b ? a : RANK[a] <= RANK[b] ? a : b);

/** Làm sạch bản ghi đồng ý đọc từ cơ sở dữ liệu. */
export function cleanConsent(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (!AGE_BANDS.includes(raw.age) || !Number.isInteger(raw.v) || raw.v < 1 || !Number.isFinite(raw.at)) return null;
  return { v: raw.v, at: Math.round(raw.at), age: raw.age };
}

/** Đồng ý do client gửi lên khi vào game: { v, age } hợp lệ với phiên bản hiện tại, hoặc null. */
export function parseConsent(raw) {
  if (!raw || typeof raw !== 'object') return null;
  return raw.v === LEGAL.version && AGE_BANDS.includes(raw.age) ? { v: raw.v, age: raw.age } : null;
}
