// Màn hình đồng ý điều khoản + khai nhóm tuổi ở sảnh. Lưu trong trình duyệt; máy chủ ghi lại bản của riêng nó khi vào đảo.
// Tài khoản chỉ có tên đăng nhập + mật khẩu nên không xác minh được tuổi: đây là tuổi do người chơi tự khai.
import { AGE_LABELS, canDm, canPublicChat, isMinor, LEGAL } from '../../../shared/legal.js';

const KEY = 'dao-chill-consent';
const $ = (id) => document.getElementById(id);

export function readConsent() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY));
    return raw?.v === LEGAL.version && AGE_LABELS[raw.age] ? { v: raw.v, age: raw.age } : null;
  } catch { return null; }
}
export function writeConsent(value) { try { localStorage.setItem(KEY, JSON.stringify(value)); } catch { /* không sao */ } }
export function clearConsent() { try { localStorage.removeItem(KEY); } catch { /* không sao */ } }

const NOTES = {
  u13: 'Chế độ an toàn cho bé dưới 13 tuổi: tắt chat chung và nhắn riêng. Vẫn chơi, câu cá, trồng nấm, kết bạn và dùng biểu cảm bình thường.',
  u16: 'Chế độ an toàn cho bạn dưới 16 tuổi: tắt nhắn riêng. Chat chung vẫn dùng được và được lọc từ ngữ.',
};

export function createConsent() {
  const box = $('consent');
  const ages = $('consent-ages');
  const terms = $('consent-terms');
  const parent = $('consent-parent');
  const done = $('consent-done');
  let age = null;
  let saved = readConsent();
  let required = true;

  for (const [key, label] of Object.entries(AGE_LABELS)) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.age = key;
    button.className = 'age';
    button.textContent = label;
    button.setAttribute('role', 'radio');
    button.setAttribute('aria-checked', 'false');
    button.addEventListener('click', () => { age = key; render(); });
    ages.append(button);
  }
  terms.addEventListener('change', render);
  parent.addEventListener('change', render);

  function render() {
    const known = Boolean(saved) || !required;
    box.hidden = known;
    done.hidden = !(saved && required);
    if (saved && required) {
      done.replaceChildren(`🔒 ${AGE_LABELS[saved.age]} · `);
      for (const [href, text] of [['/legal/terms.html', 'Điều khoản'], ['/legal/privacy.html', 'Quyền riêng tư']]) {
        const a = document.createElement('a');
        a.href = href; a.target = '_blank'; a.rel = 'noopener'; a.textContent = text;
        done.append(a, ' · ');
      }
      done.lastChild.remove();
    }
    for (const b of ages.children) b.setAttribute('aria-checked', String(b.dataset.age === age));
    $('consent-parent-row').hidden = !isMinor(age);
    const note = $('consent-note');
    note.hidden = !isMinor(age);
    note.textContent = NOTES[age] ?? '';
  }
  render();

  return {
    /** Chế độ xem thử chạy offline: không có dữ liệu nào rời khỏi máy nên không cần màn hình này. */
    setRequired(on) { required = on; render(); },
    /** Đăng nhập tài khoản đã đồng ý ở thiết bị khác: dùng lại bản ghi của máy chủ. */
    adopt(value) {
      if (value?.v !== LEGAL.version || !AGE_LABELS[value.age]) return;
      saved = { v: value.v, age: value.age };
      writeConsent(saved);
      render();
    },
    /** Máy chủ yêu cầu đồng ý lại (đổi phiên bản điều khoản): hiện lại màn hình. */
    reset() { clearConsent(); saved = null; age = null; terms.checked = false; parent.checked = false; render(); },
    problem() {
      if (saved || !required) return null;
      if (!age) return 'Hãy chọn nhóm tuổi của bạn.';
      if (!terms.checked) return 'Hãy đọc và đồng ý Điều khoản và Chính sách quyền riêng tư.';
      if (isMinor(age) && !parent.checked) return 'Bạn dưới 16 tuổi cần bố mẹ / người giám hộ đồng ý nhé.';
      return null;
    },
    save() {
      if (saved || !required) return;
      saved = { v: LEGAL.version, age };
      try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* không sao */ }
      render();
    },
    age: () => saved?.age ?? age,
  };
}

export { canDm, canPublicChat, isMinor };
