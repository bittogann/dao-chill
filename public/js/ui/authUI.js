// Đăng ký / đăng nhập / đổi mật khẩu. Hộp thoại dùng chung cho sảnh và trong game.
// Mật khẩu chỉ nằm trong ô nhập rồi gửi thẳng lên máy chủ: không lưu ở trình duyệt. Chỉ tên đăng nhập được nhớ để hiển thị.
const $ = (id) => document.getElementById(id);
const KEY = 'dao-chill-account';
const read = () => { try { return localStorage.getItem(KEY) || null; } catch { return null; } };
const write = (value) => { try { if (value) localStorage.setItem(KEY, value); else localStorage.removeItem(KEY); } catch { /* chế độ riêng tư */ } };

const MODES = {
  register: {
    title: 'Tạo tài khoản',
    lead: 'Tài khoản giúp giữ nhân vật, vỏ sò, đồ và nhà riêng, và chơi tiếp được trên máy khác. Nhân vật khách hiện tại sẽ được giữ nguyên.',
    submit: 'TẠO TÀI KHOẢN',
    switchTo: 'login',
    switchText: 'Đã có tài khoản? Đăng nhập',
    note: 'Đừng dùng tên thật hay thông tin cá nhân làm tên đăng nhập. Hiện chưa có cách lấy lại mật khẩu, nên hãy nhớ kỹ hoặc ghi ra nơi an toàn.',
  },
  login: {
    title: 'Đăng nhập',
    lead: 'Vào lại nhân vật đã lưu trong tài khoản.',
    submit: 'ĐĂNG NHẬP',
    switchTo: 'register',
    switchText: 'Chưa có tài khoản? Tạo mới',
    note: 'Đăng nhập sẽ thay nhân vật khách đang dùng trên máy này bằng nhân vật của tài khoản. Nhân vật khách cũ (nếu có) vẫn còn nhưng sẽ không vào lại được sau khi bạn đăng nhập.',
  },
  password: {
    title: 'Đổi mật khẩu',
    lead: 'Sau khi đổi, các thiết bị khác đang đăng nhập sẽ bị đăng xuất.',
    submit: 'ĐỔI MẬT KHẨU',
    note: '',
  },
};

export function createAuthUI({ net, toast, adoptConsent, onChange }) {
  let username = read();
  let mode = 'login';
  let busy = false;
  let opener = null;
  const root = $('auth');
  const form = $('auth-form');

  function renderBox() {
    $('account-text').textContent = username
      ? `👤 Tài khoản: ${username}. Nhân vật của bạn được lưu theo tài khoản.`
      : '🧳 Đang chơi khách: nhân vật chỉ lưu trên máy này. Tạo tài khoản để giữ nhân vật và chơi ở máy khác.';
    $('account-register').hidden = Boolean(username);
    $('account-login').hidden = Boolean(username);
    $('account-logout').hidden = !username;
  }

  function setUser(name) {
    username = name || null;
    write(username);
    renderBox();
    onChange?.(username);
  }

  function setError(message) { $('auth-error').textContent = message ?? ''; }

  function render() {
    const m = MODES[mode];
    $('auth-title').textContent = m.title;
    $('auth-lead').textContent = m.lead;
    $('auth-note').textContent = m.note;
    $('auth-note').hidden = !m.note;
    $('auth-submit').textContent = m.submit;
    $('auth-switch').hidden = !m.switchTo;
    $('auth-switch').textContent = m.switchText ?? '';
    const isPass = mode === 'password';
    $('auth-user-row').hidden = isPass;
    $('auth-old-row').hidden = !isPass;
    $('auth-again-row').hidden = mode !== 'register' && !isPass;
    $('auth-pass-label').textContent = isPass ? 'Mật khẩu mới' : 'Mật khẩu';
    $('auth-pass').autocomplete = mode === 'login' ? 'current-password' : 'new-password';
    $('auth-pass').placeholder = mode === 'login' ? '' : 'Ít nhất 8 ký tự';
    $('auth-again').value = '';
  }

  function open(next) {
    if (next === 'password' && !username) next = 'register';
    mode = next;
    opener = document.activeElement;
    setError('');
    for (const id of ['auth-pass', 'auth-old', 'auth-again']) $(id).value = '';
    render();
    root.hidden = false;
    setTimeout(() => (mode === 'password' ? $('auth-old') : $('auth-user')).focus(), 30);
  }

  function close() {
    root.hidden = true;
    for (const id of ['auth-pass', 'auth-old', 'auth-again']) $(id).value = ''; // Không để mật khẩu nằm lại trong ô nhập
    opener?.focus?.();
    opener = null;
  }

  async function submit() {
    if (busy) return;
    const user = $('auth-user').value.trim();
    const pass = $('auth-pass').value;
    if (mode !== 'password' && !user) { setError('Hãy nhập tên đăng nhập.'); return; }
    if (mode === 'login' && !pass) { setError('Hãy nhập mật khẩu.'); return; }
    if (mode !== 'login' && pass !== $('auth-again').value) { setError('Hai lần nhập mật khẩu chưa giống nhau.'); return; }
    busy = true;
    $('auth-submit').disabled = true;
    setError('');
    let result;
    try {
      if (mode === 'register') result = await net.register(user, pass);
      else if (mode === 'login') result = await net.login(user, pass);
      else result = await net.changePassword($('auth-old').value, pass);
    } finally {
      busy = false;
      $('auth-submit').disabled = false;
    }
    if (!result.ok) { setError(result.error); return; }
    if (mode === 'password') toast('Đã đổi mật khẩu. Các thiết bị khác đã bị đăng xuất.');
    else {
      setUser(result.username);
      if (mode === 'login') adoptConsent?.(result.consent);
      toast(mode === 'register' ? 'Đã tạo tài khoản! Nhân vật của bạn giờ lưu theo tài khoản 🎉' : `Chào mừng trở lại, ${result.username}!`);
    }
    close();
  }

  form.addEventListener('submit', (e) => { e.preventDefault(); submit(); });
  $('auth-close').addEventListener('click', close);
  $('auth-switch').addEventListener('click', () => open(MODES[mode].switchTo));
  root.addEventListener('pointerdown', (e) => { if (e.target === root) close(); });
  root.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } });
  $('account-register').addEventListener('click', () => open('register'));
  $('account-login').addEventListener('click', () => open('login'));
  renderBox();

  return {
    username: () => username,
    open,
    close,
    /** Nút Đăng xuất ở sảnh: game.js lo việc rời đảo và thu hồi phiên. */
    onLogoutClick(handler) { $('account-logout').addEventListener('click', handler); },
    forget() { setUser(null); },
    /** Máy chủ cho biết tài khoản của phiên vừa vào đảo. Phiên bị thu hồi (null) thì quay về chế độ khách. */
    sync(serverName) {
      if (serverName === undefined) return;
      if (serverName !== username) {
        const lost = username && !serverName;
        setUser(serverName);
        if (lost) toast('Phiên đăng nhập đã hết hạn, bạn đang chơi như khách. Hãy đăng nhập lại để vào nhân vật của mình.');
      }
    },
  };
}
