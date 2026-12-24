# Triển khai và vận hành Đảo Chill

## 1. Chạy thử trên máy
```bash
npm install
npm start                      # http://localhost:3000
ADMIN_TOKEN=$(openssl rand -hex 24) npm start   # bật thêm /admin/
```
Cần Node.js 22.13 trở lên (dùng SQLite có sẵn của Node, không cài thêm gì).

> **Cập nhật game liên tục bằng git:** xem `deploy/CAP-NHAT-GIT.md`.

> **Muốn lên mạng miễn phí để bạn bè chơi?** Xem `deploy/HUONG-DAN-MIEN-PHI.md` (thử ngay bằng Cloudflare Tunnel, hoặc chạy lâu dài trên Oracle Always Free). `npm run preflight` kiểm tra cấu hình trước khi mở.
>
> **Không có thẻ, không muốn bật máy?** Xem `deploy/HUONG-DAN-RENDER.md`: chạy trên Render miễn phí, dữ liệu tự sao lưu (mã hóa) lên một kho GitHub riêng và tự khôi phục.

## 2. Đưa lên máy chủ có tên miền và HTTPS (Docker)
Cần một máy Linux có Docker, một tên miền trỏ bản ghi A/AAAA về IP máy đó, và mở cổng 80, 443.
```bash
cp deploy/.env.example deploy/.env      # điền DOMAIN và ADMIN_TOKEN
docker compose --env-file deploy/.env -f deploy/docker-compose.yml up -d --build
```
Caddy tự xin chứng chỉ HTTPS (Let's Encrypt) và gia hạn. Kiểm tra: `https://<tên miền>/healthz` trả `{"ok":true,...}`.

Cập nhật bản mới: `git pull` (hoặc chép mã mới) rồi chạy lại lệnh `up -d --build`. Máy chủ báo người chơi "sắp khởi động lại", ghi dữ liệu và sao lưu trước khi tắt.

## 3. Dữ liệu và sao lưu
- Mọi thứ nằm trong `DATA_DIR` (Docker: volume `game-data`): `dao-chill.db` (tiến trình, vườn nấm, báo cáo, xử phạt, nhật ký quản trị) và `backups/`.
- Sao lưu tự động mỗi `BACKUP_HOURS` giờ (mặc định 6), lúc khởi động và lúc tắt; giữ `BACKUP_KEEP` bản mới nhất. Bấm "Sao lưu ngay" trong `/admin/` để làm thủ công.
- **Sao lưu nằm cùng ổ đĩa với dữ liệu nên chưa đủ an toàn.** Hãy chép thư mục `backups/` sang nơi khác, ví dụ cron hằng ngày:
  `docker cp $(docker compose -f deploy/docker-compose.yml ps -q game):/data/backups ./offsite && rclone sync ./offsite remote:daochill-backups`
- Khôi phục (dừng máy chủ trước):
  ```bash
  docker compose -f deploy/docker-compose.yml stop game
  docker compose -f deploy/docker-compose.yml run --rm --no-deps game node --disable-warning=ExperimentalWarning scripts/restore.js /data/backups/<tệp>.db
  docker compose -f deploy/docker-compose.yml start game
  ```
  (chạy bằng `npm run restore -- <tệp>` nếu không dùng Docker). Bản hiện tại được giữ thành `*.before-restore`.
- Dữ liệu từ bản cũ (`data/progress.json`) tự được chuyển vào cơ sở dữ liệu ở lần chạy đầu tiên, tệp cũ đổi tên thành `progress.json.migrated`.

## 4. Quản trị cộng đồng
### Quản trị ngay trong game (khuyên dùng hằng ngày)
1. Đặt `ADMIN_TOKEN` (từ 16 ký tự trở lên) trong `deploy/.env`.
2. Vào game bình thường, bấm ⚙️ → "🛡️ Quản trị viên", nhập mã. Nút 🛡️ hiện trên thanh trên cùng, kèm số báo cáo đang chờ; có báo cáo mới thì tự hiện thông báo.
3. Bảng quản trị có 4 tab: **Báo cáo** (kèm tin chat chung gần đây và số người báo trong 24 giờ; tắt tiếng / mời ra / cấm / bỏ qua ngay trên thẻ, xử lý xong báo cáo tự đóng), **Người** (mọi người đang online trên mọi đảo, kể cả nhà riêng; bấm "Đến đó" để tới xem), **Phạt** (gỡ hình phạt), **Công cụ** (thông báo toàn đảo, sao lưu, nhật ký).
4. Ở danh sách "Người trên đảo", mỗi người có thêm nút 🛡️ để xử lý nhanh.
- Quản trị viên có huy hiệu 🛡️ cạnh tên và trong chat; người thường không đặt được tên giống "Admin", "Quản trị", "GM", "Mod"... (tự đổi thành "Khách ####").
- Mã quản trị chỉ lưu trong thẻ trình duyệt đang mở (sessionStorage), đóng thẻ là phải nhập lại. Quyền được máy chủ kiểm tra cho từng thao tác; không tự phạt mình hay phạt quản trị khác trong game; mọi thao tác ghi vào nhật ký kèm tên nhân vật đang đăng nhập.
- Quản trị viên vào xem được nhà riêng của người chơi đang có mặt trong nhà (để kiểm tra báo cáo); mỗi lần vào đều được ghi nhật ký, và không sửa được đồ trong nhà đó.
- Nên đăng nhập bằng một nhân vật riêng, đặt tên dễ nhận biết, chỉ dùng cho việc điều hành.
- Nếu dùng chung một mã cho nhiều người điều hành thì nhật ký chỉ phân biệt được qua tên nhân vật; muốn phân quyền theo từng người cần thêm hệ thống tài khoản.

### Trang /admin/ (dự phòng, dùng được cả khi không vào game)
Mở `https://<tên miền>/admin/`, nhập `ADMIN_TOKEN`. Tại đây có: báo cáo chờ xử lý (kèm các tin chat chung gần đây của người bị báo cáo), người đang online, tắt tiếng 10 phút, mời ra, cấm 24 giờ hoặc vĩnh viễn, gỡ hình phạt, gửi thông báo toàn đảo, nhật ký.
- Bộ lọc từ tục có sẵn danh sách ngắn. Thêm từ của riêng bạn vào một tệp văn bản (mỗi dòng một từ, từ ngắn chỉ bị che khi đứng riêng) và đặt `BLOCKLIST_FILE`.
- Nói tục 4 lần trong 5 phút sẽ tự bị tắt tiếng 5 phút.
- **Giới hạn cần biết:** game chưa có tài khoản đăng nhập. Người bị cấm có thể xóa dữ liệu trình duyệt để lấy hồ sơ mới; lệnh cấm vì thế còn chặn theo địa chỉ mạng (bản băm, tối đa 24 giờ). Muốn cấm bền vững cần thêm đăng nhập.
- Báo cáo chỉ có bằng chứng là chat chung do máy chủ giữ. Tin nhắn riêng không được lưu nên không thể làm bằng chứng.

## 4a-bis. Ngày đêm, thời tiết, thú cưng, trò chơi nhỏ
- **Ngày đêm và thời tiết** (`shared/sky.js`) tính từ đồng hồ, **không cần máy chủ lưu gì**: một ngày trên đảo dài 20 phút thật (`SKY.dayMs`), thời tiết đổi mỗi 6 phút (`SKY.slotMs`: khoảng 55% quang, 25% nhiều mây, 20% mưa). Mọi người thấy cùng một bầu trời nếu đồng hồ máy khớp nhau (lệch vài giây không đáng kể). Ở thiết bị yếu số hạt mưa giảm theo mức đồ họa.
- **Thú cưng**: nhận nuôi bằng vỏ sò trong Balo → Thú cưng; máy chủ phát diện mạng cho cả đảo, mỗi máy tự mô phỏng việc đi theo nên không tốn băng thông.
- **Hứng dừa**: Balo → Trò chơi nhỏ. Máy chủ cấp ván, kiểm tra điểm và trả thưởng có trần (xem `BALANCE.md`).

## 4a. Tài khoản người chơi
- Người chơi chơi khách (như trước) hoặc tạo tài khoản **tên đăng nhập + mật khẩu** ở sảnh hoặc ⚙️ → Tài khoản. Đăng ký giữ nguyên nhân vật khách đang chơi; đăng nhập ở máy khác vào lại đúng nhân vật đó (kể cả nhóm tuổi đã khai).
- Mật khẩu chỉ lưu dạng băm scrypt có muối (`server/Accounts.js`, bảng `accounts`). Máy chủ cấp "mã phiên" riêng cho từng thiết bị (bảng `links`, chỉ lưu băm, tối đa 8 thiết bị). Hồ sơ đã có tài khoản **không còn vào được bằng mã khách cũ**. Đổi mật khẩu hoặc đăng xuất thì phiên bị thu hồi.
- Chống dò mật khẩu: 8 lần sai trong 15 phút theo tên đăng nhập hoặc theo địa chỉ thì khóa tạm; tối đa 6 tài khoản mới/giờ/địa chỉ. Lưu ý khi đặt sau proxy: đặt `TRUST_PROXY` đúng, nếu không mọi người sẽ bị tính chung một địa chỉ.
- **Chưa có khôi phục mật khẩu** (không thu email / số điện thoại). Quên mật khẩu = mất tài khoản, trừ khi bạn tự xây quy trình hỗ trợ. Đây là cân nhắc có chủ ý để không thu thêm dữ liệu cá nhân của trẻ em; nếu sau này thêm email thì phải sửa Chính sách quyền riêng tư và tăng `LEGAL.version`.
- Xóa dữ liệu (⚙️ → Quyền riêng tư) xóa luôn tài khoản và mọi phiên. Hồ sơ bị dọn vì lâu không chơi cũng dọn tài khoản của nó.
- Không có tên người chơi nào lộ ra ngoài: tên đăng nhập là riêng tư, mọi người chỉ thấy biệt danh.

## 4b. Quyền riêng tư, trẻ em và pháp lý
**Phần này là kỹ thuật, không phải tư vấn pháp lý. Bắt buộc có người am hiểu pháp luật xem trước khi mở cho công chúng.**

Đã có trong game:
- Màn hình đồng ý Điều khoản + Chính sách quyền riêng tư và **tự khai nhóm tuổi** (dưới 13 / 13–15 / từ 16) ở sảnh; người dưới 16 phải tích xác nhận bố mẹ đồng ý. Máy chủ ghi lại nhóm tuổi, phiên bản điều khoản và thời điểm đồng ý trong hồ sơ; khai nhóm tuổi nhỏ rồi thì không nới ra được. `REQUIRE_CONSENT=0` tắt việc bắt buộc (chỉ nên dùng khi thử).
- **Chế độ an toàn do máy chủ ép buộc:** dưới 13 tuổi: không chat chung, không nhắn riêng; dưới 16 tuổi: không nhắn riêng, và không ai nhắn riêng được cho họ. Giới hạn nằm ở `shared/legal.js` (`canPublicChat`, `canDm`).
- ⚙️ → "Quyền riêng tư và dữ liệu": tải dữ liệu (JSON) và xóa toàn bộ dữ liệu của mình (hồ sơ, cây nấm, dấu vết trong danh sách bạn bè của người khác).
- Tự dọn dữ liệu cũ mỗi ngày: hồ sơ không quay lại sau `PRUNE_DAYS` (mặc định 365), báo cáo đã xử lý sau `REPORT_KEEP_DAYS` (90), hình phạt hết hạn và nhật ký sau `AUDIT_KEEP_DAYS` (365). Bản sao lưu giữ `BACKUP_HOURS × BACKUP_KEEP` (mặc định 7 ngày), dữ liệu đã xóa có thể còn trong đó đến hết thời gian này. Đặt 0 để giữ mãi (không khuyên dùng).
- Nhắc nghỉ ngơi sau mỗi giờ chơi.
- Chế độ chụp ảnh (📷): ảnh ghép ngay trên máy người chơi, **không gửi lên máy chủ**, tên người chơi luôn bị ẩn khỏi ảnh. Khi lưu, trình duyệt tự tải tệp PNG; trên điện thoại có nút Chia sẻ nếu máy hỗ trợ.
- Hai trang nháp `public/legal/terms.html` và `privacy.html`, mô tả đúng những gì code đang làm. Khi khởi động, máy chủ cảnh báo (`legal_unfinished`) nếu còn chỗ trống `[...]` hoặc còn khung "BẢN NHÁP". **Nếu bạn đổi cách lưu dữ liệu, phải sửa chính sách cho khớp.** Đổi nội dung quan trọng thì tăng `LEGAL.version` trong `shared/legal.js` để mọi người đồng ý lại.

Chưa làm được, cần bạn quyết định / xử lý ngoài code:
- **Giấy phép và quy định riêng của từng nước.** Ví dụ ở Việt Nam, theo các nguồn tôi tra cứu (chưa phải văn bản gốc, cần luật sư xác nhận): game có tương tác giữa người chơi qua máy chủ là nhóm G1 theo Nghị định 147/2024/NĐ-CP, cần giấy phép, pháp nhân Việt Nam, xác thực người chơi bằng số điện thoại và giới hạn thời gian chơi của người dưới 18 tuổi (60 phút mỗi game, 180 phút mỗi ngày); Luật Bảo vệ dữ liệu cá nhân 2025 (hiệu lực 1/1/2026) có điều riêng về dữ liệu trẻ em (từ đủ 7 tuổi cần cả sự đồng ý của trẻ và người đại diện). Game hiện **không** có xác thực điện thoại, không có tài khoản, và chỉ nhắc nghỉ chứ chưa giới hạn thời gian chơi, vì không có tài khoản thì không đếm được theo người. Ở Mỹ cần xem COPPA (người dưới 13 tuổi), ở EU xem GDPR.
- **Không xác minh được tuổi và người giám hộ.** Trẻ có thể khai sai. Muốn xác minh thật cần tài khoản + cách xác thực bố mẹ.
- Điền các chỗ `[...]` trong hai trang pháp lý, quy trình trả lời yêu cầu của người dùng qua email, và quy trình báo cáo khi có sự cố rò rỉ dữ liệu.
- Trang tải phông chữ từ Google Fonts nên gửi IP của người chơi cho Google. Muốn tránh, tải phông về và phục vụ từ chính máy chủ.
- Nhật ký truy cập của Caddy / nhà cung cấp hạ tầng (nếu bật) có thể chứa IP gốc: điền vào chính sách và đặt thời hạn xóa.

## 5. Giám sát
- `GET /healthz` (công khai): dùng cho Docker, UptimeRobot, v.v.
- `GET /metrics` (kèm `Authorization: Bearer <ADMIN_TOKEN>`): định dạng Prometheus, gồm số người online, số đảo, tin nhắn, báo cáo, lần mời ra, lỗi…
- Nhật ký là JSON mỗi dòng (`docker compose logs -f game`). Lỗi bất ngờ trong một sự kiện được ghi lại (`handler_error`) mà không làm sập máy chủ; lỗi nghiêm trọng làm tiến trình thoát và Docker tự khởi động lại.
- Cảnh báo kinh tế: hồ sơ nào kiếm hơn `INCOME_ALERT` (mặc định 20.000) giá trị trong một giờ được ghi `income_alert` vào nhật ký quản trị.

## 6. Sức chứa
Mỗi đảo `ROOM_CAPACITY` người (mặc định 24), tối đa `MAX_ROOMS` đảo (mặc định 20), đảo mới tự mở khi đảo cũ đầy và tự dọn khi trống. Mọi thứ chạy trong **một tiến trình Node** nên sức chứa thực tế phụ thuộc CPU của máy; hãy thử tải trước khi mở rộng số đảo. Chạy nhiều bản sao song song cần thêm Redis cho Socket.io và cơ sở dữ liệu dùng chung, chưa làm trong bản này.
Mỗi địa chỉ mạng được `MAX_CONN_PER_IP` kết nối cùng lúc (mặc định 40) để lớp học hay quán net vẫn chơi được.

## 7. Các biến môi trường
Xem `.env.example`.

## Bộ icon (v0.15.1)
Toàn bộ biểu tượng trong game là SVG cùng một phong cách (viền bo tròn cùng tông màu, tô màu đậm có chuyển sắc, điểm sáng), không còn phụ thuộc font emoji của từng máy.
- Dữ liệu icon: `public/js/ui/iconData.js` (một icon = màu nhấn + vài đường vẽ trên lưới 24x24). Thêm icon mới: thêm vào `ICONS`; nếu muốn dùng emoji làm khóa thì thêm vào `EMOJI`; hoặc dùng dạng `:tên:` trong dữ liệu.
- `public/js/ui/icons.js` tự đổi emoji trong mọi chữ hiển thị thành icon (kể cả thông báo máy chủ gửi về). Chữ do người chơi gõ (chat) nằm trong phần tử `data-raw` nên giữ nguyên. Canvas dùng `drawIcon`.
- `npm test` có `test/icons.test.js`: báo lỗi nếu còn emoji chưa có icon thay thế.
