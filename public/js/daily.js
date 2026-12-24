// Quà đăng nhập hằng ngày ở phía client: giữ bản sao tình trạng để vẽ lịch 7 ngày. Server quyết định có nhận được hay không.

export function createDaily({ net, hud, view, onProfile, sfx, tutorialActive }) {
  let status = null;   // Tình trạng mới nhất do server gửi
  let session = 0;
  let timer = 0;
  let offered = false; // Chỉ tự mở bảng một lần mỗi lần mở trang, đổi đảo không làm phiền lại

  function set(next) {
    status = next ?? null;
    view.setGift(Boolean(status?.claimable));
    view.refreshDaily();
  }

  async function refresh() {
    const mine = session;
    const result = await net.dailyInfo();
    if (mine === session && result.ok) {
      if (result.profile) onProfile(result.profile); // Cũng làm mới nhiệm vụ khi qua nửa đêm
      set(result.daily);
    }
    return status;
  }

  return {
    status: () => status,
    refresh,
    /** Sau khi vào đảo: nếu có quà thì mở bảng (trừ lúc đang hướng dẫn, khi đó chỉ nhắc nhẹ). */
    join(daily) {
      session += 1;
      clearTimeout(timer);
      set(daily);
      if (!status?.claimable || offered) return;
      if (tutorialActive()) { hud.toast('🎁 Có quà đăng nhập! Mở Balo để nhận nhé.'); return; }
      offered = true;
      timer = setTimeout(() => { if (status?.claimable && !view.sheet()) view.openDaily(); }, 1400);
    },
    reset() { session += 1; clearTimeout(timer); set(null); },
    async claim() {
      const mine = session;
      const result = await net.dailyClaim();
      if (mine !== session) return;
      if (result.profile) onProfile(result.profile);
      if (result.daily) set(result.daily);
      if (result.ok) {
        hud.toast(result.message);
        hud.addSystem(`🎁 ${result.message}`);
        sfx('gift');
      } else if (result.error) {
        hud.toast(result.error);
      }
    },
  };
}
