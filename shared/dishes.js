// Món ăn nấu ở bếp lửa (tách riêng để activities.js đưa vào ITEMS mà không bị vòng import).
export const DISHES = Object.freeze({
  grilledFish: { name: 'Cá Nướng Muối Ớt', icon: '🍢', price: 30 },
  skewer:      { name: 'Xiên Nấm Nướng',   icon: '🍡', price: 24 },
  soup:        { name: 'Súp Nghêu Dừa',    icon: '🍲', price: 26 },
  honey:       { name: 'Dừa Nướng Mật Ong', icon: '🍯', price: 40 },
});
