// Quản trị viên điều hành ngay trong game. Giao diện chỉ gửi yêu cầu; máy chủ kiểm tra quyền cho từng thao tác.
// Mã quản trị chỉ giữ trong sessionStorage của thẻ trình duyệt này (đóng thẻ là mất) để tự đăng nhập lại khi đổi đảo hoặc nối lại mạng.
import { EVENTS } from '../../shared/config.js';

const KEY = 'dao-chill-admin';
const read = () => { try { return sessionStorage.getItem(KEY); } catch { return null; } };
const write = (value) => { try { if (value) sessionStorage.setItem(KEY, value); else sessionStorage.removeItem(KEY); } catch { /* chế độ riêng tư */ } };

export function createAdmin({ net, hud, view, onBadge }) {
  const state = { on: false, open: 0, reports: [], players: [], sanctions: [], audit: [] };

  const sync = () => { view.setAdmin({ on: state.on, open: state.open }); view.refreshAdmin(); };

  net.on(EVENTS.ADMIN_ALERT, ({ reports, text }) => {
    if (!state.on) return;
    state.open = reports;
    if (text) hud.toast(`🛡️ ${text}`);
    sync();
    if (text) refresh();
  });
  net.on(EVENTS.ADMIN_BADGE, ({ id, admin }) => onBadge(id, admin));

  async function refresh() {
    if (!state.on) return;
    const result = await net.admin({ action: 'overview' });
    if (!result.ok) { if (/quyền/.test(result.error ?? '')) { state.on = false; sync(); } return; }
    Object.assign(state, { reports: result.reports, players: result.players, sanctions: result.sanctions, open: result.open });
    sync();
  }

  async function login(token) {
    const result = await net.adminLogin(String(token ?? '').trim());
    if (!result.ok) { hud.toast(result.error); return false; }
    write(String(token).trim());
    Object.assign(state, { on: true, open: result.reports });
    hud.toast(result.reports ? `🛡️ Đã đăng nhập quản trị · ${result.reports} báo cáo chờ xử lý` : '🛡️ Đã đăng nhập quản trị · không có báo cáo chờ');
    sync();
    refresh();
    return true;
  }

  return {
    state,
    supported: () => true,
    /** Gọi mỗi lần vào đảo: nếu thẻ này đã đăng nhập quản trị thì đăng nhập lại cho kết nối mới. */
    async join() {
      const saved = read();
      if (!saved) return;
      const result = await net.adminLogin(saved);
      if (result.ok) { Object.assign(state, { on: true, open: result.reports }); sync(); refresh(); } else { state.on = false; if (!/chờ|nhanh/.test(result.error ?? '')) write(null); sync(); }
    },
    reset() { state.on = false; sync(); },
    login,
    refresh,
    async logout() {
      await net.admin({ action: 'logout' });
      write(null);
      Object.assign(state, { on: false, open: 0, reports: [], players: [], sanctions: [], audit: [] });
      hud.toast('Đã thoát chế độ quản trị.');
      sync();
    },
    /** Một thao tác quản trị (mute, kick, ban, resolve, unsanction, notice, backup...). */
    async act(body) {
      const result = await net.admin(body);
      hud.toast(result.message ?? result.error ?? (result.ok ? 'Xong.' : 'Không làm được.'));
      if (result.ok || /quyền/.test(result.error ?? '')) await refresh();
      return result;
    },
    async loadAudit() {
      const result = await net.admin({ action: 'audit' });
      if (result.ok) { state.audit = result.audit; view.refreshAdmin(); }
    },
  };
}
