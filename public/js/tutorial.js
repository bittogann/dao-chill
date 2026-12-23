// Hướng dẫn ngắn cho người mới: vài bước, tự chuyển khi bạn làm đúng, bỏ qua được bất cứ lúc nào.
const $ = (id) => document.getElementById(id);
const touch = () => document.body.classList.contains('touch');

const STEPS = [
  {
    title: 'Đi dạo thôi!',
    text: () => (touch() ? 'Kéo cần gạt bên trái để đi. Vuốt lên màn hình để xoay camera, chụm hai ngón để zoom.' : 'Dùng W A S D để đi, giữ Shift để chạy, Space để nhảy. Kéo chuột để xoay camera.'),
    done: (ctx) => ctx.moved() >= 4,
    hint: 'Thử đi vài bước nhé',
  },
  {
    title: 'Có gì để làm?',
    text: () => (touch() ? 'Lại gần cầu cảng, vườn nấm, khúc gỗ hay cây dừa sẽ hiện nút hành động ở dưới. Ra cầu cảng để thả cần câu.' : 'Lại gần cầu cảng, vườn nấm, khúc gỗ hay cây dừa rồi bấm E. Ra cầu cảng để thả cần câu.'),
  },
  {
    title: 'Kiếm vỏ sò',
    text: () => 'Bán cá, nấm và đồ nhặt được ở quầy nước dừa phía bên trái để lấy vỏ sò. Mở balo bằng nút 🎒 (hoặc phím B).',
    spot: 'wallet',
  },
  {
    title: 'Kết bạn an toàn',
    text: () => 'Bấm số người online ở góc trên để nhắn riêng, chặn hoặc báo cáo ai đó. Lại gần bạn bè để đập tay, ôm, nhảy đôi.',
    spot: 'people-open',
  },
  {
    title: 'Máy chậm hay hết pin?',
    text: () => 'Mở ⚙️ để giảm đồ họa, bật tiết kiệm pin hoặc tắt chat chung. Chúc bạn chơi vui!',
    spot: 'settings-open',
  },
];

export function createTutorial({ getPosition, onFinish }) {
  const card = $('tutorial');
  let index = -1;
  let origin = null;
  let spotted = null;
  let advancing = false;

  const moved = () => {
    const p = getPosition();
    return p && origin ? Math.hypot(p.x - origin.x, p.z - origin.z) : 0;
  };

  function spot(id) {
    spotted?.classList.remove('spot');
    spotted = id ? $(id) : null;
    spotted?.classList.add('spot');
  }

  function render() {
    const step = STEPS[index];
    $('tutorial-title').textContent = step.title;
    $('tutorial-text').textContent = step.text();
    $('tutorial-count').textContent = `${index + 1}/${STEPS.length}`;
    $('tutorial-next').textContent = index === STEPS.length - 1 ? 'Bắt đầu chơi!' : 'Tiếp';
    $('tutorial-hint').textContent = step.hint ?? '';
    spot(step.spot);
    const p = getPosition();
    origin = p ? { x: p.x, z: p.z } : null;
  }

  function finish() {
    index = -1;
    card.hidden = true;
    spot(null);
    onFinish();
  }

  function go(next) {
    if (next >= STEPS.length) { finish(); return; }
    index = next;
    card.hidden = false;
    render();
  }

  $('tutorial-next').addEventListener('click', () => go(index + 1));
  $('tutorial-skip').addEventListener('click', finish);

  return {
    start() { go(0); },
    /** Dừng mà không đánh dấu đã xem (ví dụ khi quay về sảnh). */
    stop() { index = -1; card.hidden = true; spot(null); },
    active: () => index >= 0,
    update() {
      if (index < 0 || advancing || !STEPS[index].done?.({ moved })) return;
      advancing = true;
      const at = index;
      setTimeout(() => { advancing = false; if (index === at) go(at + 1); }, 600); // Cho người chơi kịp thấy mình làm đúng
    },
  };
}
