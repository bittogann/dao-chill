// Thú cưng: danh mục, nhận nuôi và chọn bạn đồng hành. Thuần túy (server quyết định, client chỉ hiển thị).
// Thú cưng chỉ để làm đẹp: đi theo chủ, không ảnh hưởng câu cá hay kinh tế ngoài khoản vỏ sò bỏ ra nhận nuôi.

export const PETS = Object.freeze({
  duck:   { name: 'Vịt con',   icon: '🐥', price: 300, says: 'Quạc quạc!' },
  crab:   { name: 'Cua đỏ',    icon: '🦀', price: 350, says: 'Lạch bạch lạch bạch' },
  cat:    { name: 'Mèo con',   icon: '🐱', price: 400, says: 'Meo~' },
  dog:    { name: 'Cún con',   icon: '🐶', price: 450, says: 'Gâu gâu!' },
  turtle: { name: 'Rùa nhỏ',   icon: '🐢', price: 500, says: 'Từ từ thôi nào…' },
});

export const MAX_PETS = Object.keys(PETS).length;
export const emptyPets = () => ({ owned: [], active: null });
export const isPet = (id) => typeof id === 'string' && Object.hasOwn(PETS, id);

/** Làm sạch dữ liệu lưu (không tin dữ liệu đọc từ đĩa). */
export function cleanPets(raw) {
  const owned = Array.isArray(raw?.owned) ? [...new Set(raw.owned.filter(isPet))].slice(0, MAX_PETS) : [];
  const active = isPet(raw?.active) && owned.includes(raw.active) ? raw.active : null;
  return { owned, active };
}

const fail = (error) => ({ ok: false, error });

/** Nhận nuôi: trừ vỏ sò, thêm vào danh sách và cho đi theo ngay. */
export function adoptPet(profile, id) {
  if (!isPet(id)) return fail('Bạn thú cưng này không có.');
  if (profile.pets.owned.includes(id)) return fail('Bạn đã nuôi bé này rồi.');
  const { price, name } = PETS[id];
  if (profile.coins < price) return fail(`Chưa đủ vỏ sò để nhận nuôi ${name} (cần ${price}).`);
  profile.coins -= price;
  profile.pets = { owned: [...profile.pets.owned, id], active: id };
  return { ok: true, id, message: `${name} đã về với bạn! 🐾` };
}

/** Chọn bé đi cùng (null = cho nghỉ ở nhà). */
export function setActivePet(profile, id) {
  if (id !== null && !(isPet(id) && profile.pets.owned.includes(id))) return fail('Bạn chưa nuôi bé này.');
  profile.pets = { ...profile.pets, active: id };
  return { ok: true, id };
}

export const petValue = (profile) => profile.pets.owned.reduce((sum, id) => sum + PETS[id].price, 0);
