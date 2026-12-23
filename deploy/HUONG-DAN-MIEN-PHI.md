# Đưa Đảo Chill lên mạng miễn phí cho mọi người chơi

Giả định của hướng dẫn này: bạn chưa có tên miền và đợt đầu chỉ mời bạn bè, người quen (dưới khoảng 50 người). Mở rộng cho công chúng thì xem mục 6.

Ba đường, theo thứ tự nên làm:

| | Chi phí | Dữ liệu có giữ được không | Dùng khi |
|---|---|---|---|
| **A. Cloudflare Tunnel từ máy bạn** | 0 đồng | Có (nằm trên máy bạn) | Thử với bạn bè ngay hôm nay |
| **B. Oracle Cloud Always Free** | 0 đồng | Có (ổ đĩa bền) | Chạy lâu dài, máy bạn không cần bật |
| C. Render miễn phí | 0 đồng | **Không** (xóa mỗi lần khởi động) | Không khuyên dùng |

Fly.io không còn gói miễn phí thật (cần thẻ, tính tiền theo mức dùng).

---

## A. Thử ngay trong 10 phút (máy bạn làm máy chủ)

Cần: Node.js 22.13 trở lên, và công cụ `cloudflared` (tải từ trang Cloudflare, không cần tài khoản cho đường hầm nhanh).

```bash
unzip play-island.zip && cd play-island
npm install
ADMIN_TOKEN=$(openssl rand -hex 24) TRUST_PROXY=1 npm start      # nhớ lưu lại ADMIN_TOKEN
# mở cửa sổ dòng lệnh thứ hai:
cloudflared tunnel --url http://localhost:3000
```
Lệnh thứ hai in ra một địa chỉ dạng `https://xxxx.trycloudflare.com`. Gửi địa chỉ đó cho bạn bè.

Cần biết:
- **Máy bạn phải bật và chạy cả hai lệnh** suốt lúc mọi người chơi. Tắt là game đóng.
- Địa chỉ **đổi mỗi lần chạy lại**.
- Cloudflare ghi rõ đường hầm nhanh dành cho thử nghiệm, không cam kết hoạt động liên tục, và giới hạn 200 yêu cầu đồng thời. Tài liệu của họ không nói rõ về WebSocket, nên hãy thử bằng một người bạn trước khi mời cả nhóm.
- Dữ liệu người chơi nằm trong thư mục `data/` ở máy bạn. Đừng xóa.

---

## B. Chạy lâu dài, miễn phí: Oracle Cloud Always Free

Theo bài tổng hợp ngày 8/12/2026 dẫn tài liệu Oracle, gói Always Free hiện gồm: máy Ampere A1 (tương đương 2 lõi, 12 GB RAM, đã giảm một nửa từ tháng 6/2026), hoặc tối đa 2 máy AMD nhỏ (1 GB RAM), 200 GB ổ đĩa, 10 TB truyền ra mỗi tháng. Oracle có thể thu hồi máy Always Free nếu **7 ngày liền gần như không dùng** (chi tiết ngưỡng chưa rõ). Hãy kiểm lại trang chính thức khi đăng ký vì điều kiện hay đổi. Tôi chưa xác minh được từ nguồn chính thức việc có cần thẻ ngân hàng khi đăng ký hay không; thường là có, để xác minh danh tính.

### B1. Tạo máy
1. Đăng ký tại `oracle.com/cloud/free`. **Chọn vùng gần người chơi (Singapore nếu chơi ở Việt Nam). Vùng gốc không đổi được sau này.**
2. Tạo Compute Instance: hệ Ubuntu 24.04, kiểu máy `VM.Standard.A1.Flex` với 1 lõi, 6 GB RAM. Nếu báo hết chỗ ("out of capacity") thì thử lại sau, hoặc dùng máy AMD 1 GB (thêm 2 GB swap).
3. Tải khóa SSH khi được hỏi, giữ cẩn thận.
4. Vào mạng ảo (VCN) của máy → Security List → thêm luật cho phép vào (ingress) **TCP 80, TCP 443, UDP 443** từ `0.0.0.0/0`.
5. Trên chính máy, hệ điều hành cũng chặn cổng. Đăng nhập SSH rồi mở:
```bash
sudo iptables -L INPUT --line-numbers          # xem dòng REJECT nằm ở số mấy
sudo iptables -I INPUT 5 -p tcp --dport 80  -j ACCEPT
sudo iptables -I INPUT 5 -p tcp --dport 443 -j ACCEPT
sudo iptables -I INPUT 5 -p udp --dport 443 -j ACCEPT
sudo netfilter-persistent save
```
(chèn các dòng này **trước** dòng REJECT; sửa số 5 nếu REJECT của bạn ở vị trí khác.)

### B2. Cài Docker và chép game lên
```bash
curl -fsSL https://get.docker.com | sudo sh && sudo usermod -aG docker $USER   # rồi thoát SSH và vào lại
# trên máy bạn:
scp play-island.zip ubuntu@<IP-máy>:~
# trên máy chủ:
sudo apt-get install -y unzip && unzip play-island.zip && cd play-island
```

### B3. Tên miền miễn phí
Caddy cần một tên để xin chứng chỉ HTTPS. Hai cách không phải mua:
- **DuckDNS** (`duckdns.org`): đăng nhập, tạo một tên như `daochill.duckdns.org`, trỏ về IP máy. Ổn định hơn.
- **sslip.io**: không cần đăng ký; nếu IP là `129.150.1.2` thì dùng `129-150-1-2.sslip.io`. Nhanh nhưng nhiều người cùng dùng nên Let's Encrypt đôi khi từ chối vì giới hạn chung; nếu bị thì chuyển sang DuckDNS.

Tôi chưa kiểm tra được hai dịch vụ này còn hoạt động đúng vào ngày bạn làm; hãy mở trang của họ xem.

### B4. Cấu hình và chạy
```bash
cp deploy/.env.example deploy/.env
nano deploy/.env        # điền DOMAIN=<tên miền ở B3> và ADMIN_TOKEN=$(openssl rand -hex 24)
# kiểm tra trước khi chạy (không cần cài Node trên máy chủ):
docker run --rm -v "$PWD":/app -w /app node:22-alpine node scripts/preflight.js
docker compose --env-file deploy/.env -f deploy/docker-compose.yml up -d --build
curl https://<DOMAIN>/healthz       # phải thấy {"ok":true,...}
```
Mở `https://<DOMAIN>` trên điện thoại và máy tính, tạo hai nhân vật, thử chat và mua đồ. Mở `https://<DOMAIN>/admin/` hoặc bấm ⚙️ → Quản trị viên để kiểm tra mã quản trị.

### B5. Giữ cho nó sống và an toàn
- **Sao lưu ra ngoài máy** ít nhất mỗi tuần (chép thư mục `backups/` về máy bạn, lệnh ở DEPLOY.md mục 3). Máy Always Free có thể bị thu hồi.
- Đừng để máy hoàn toàn nhàn rỗi nhiều ngày liền: có người chơi hằng ngày là đủ, hoặc xem lại điều khoản Oracle.
- Cập nhật bản mới: chép zip mới lên rồi chạy lại lệnh `up -d --build`.

---

## C. Vì sao không dùng Render miễn phí
Theo trang chính thức của Render, dịch vụ miễn phí **ngủ sau 15 phút không có lưu lượng, mất cả ổ đĩa mỗi lần khởi động lại hoặc triển khai lại, và không có ổ đĩa bền**. Game lưu tiến trình bằng SQLite nên người chơi sẽ mất vỏ sò, thú cưng, nhà. Chỉ dùng được làm bản demo một lần.

---

## 6. Trước khi mời người khác (làm cả khi chỉ mời bạn bè)
1. Chạy `npm run preflight` (hoặc lệnh Docker ở B4). Sửa mọi dòng LỖI.
2. **Điền các chỗ `[...]` trong `public/legal/terms.html` và `privacy.html`**: tên người vận hành, email liên hệ, nơi đặt máy chủ, ngày hiệu lực. Game cho phép trẻ em chơi nên đây là phần không bỏ qua được.
3. Bạn bè dưới 16 tuổi sẽ bị đưa vào chế độ an toàn (hạn chế chat); đây là hành vi cố ý.
4. **Mở cho công chúng, quảng bá rộng hoặc có đông trẻ em:** chạy `npm run preflight -- --public`, và cần luật sư xem trước (giấy phép game, dữ liệu trẻ em, giới hạn thời gian chơi; xem DEPLOY.md mục 4b). Phần này tôi không thay được.
5. Không có chức năng quên mật khẩu: nhắc người chơi tạo tài khoản và nhớ mật khẩu.

Nguồn: [Render, giới hạn gói miễn phí](https://render.com/docs/free) · [Oracle Always Free, bài tổng hợp tháng 12/2026](https://dev.to/tinyvpslab/oracle-free-tier-limits-2026-the-a1-halving-15ki) · [Cloudflare, Quick Tunnels](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/do-more-with-tunnels/trycloudflare/) · [Fly.io, gói miễn phí](https://costbench.com/software/cloud-infrastructure/fly-io/free-plan/)
