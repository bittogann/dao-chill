# Chạy Đảo Chill trên Render miễn phí (không cần thẻ, không cần bật máy)

Render chạy game 24/7 trên máy của họ. Gói miễn phí có hai điểm cần biết:

1. **Ổ đĩa bị xóa** mỗi lần khởi động lại hoặc cập nhật. Game tự giải quyết bằng cách mã hóa dữ liệu rồi đẩy lên một kho GitHub riêng mỗi 5 phút. Máy mới bật lên sẽ tự tải về và khôi phục.
2. **Ngủ sau 15 phút không ai vào.** Người vào sau phải chờ khoảng 1 phút để game dậy. Khi có người đang chơi thì game không ngủ.

Cả hai đều ổn cho nhóm bạn bè thử game (dưới khoảng 50 người). Muốn chạy ổn định cho đông người thì cần gói trả phí hoặc VPS.

## Bước 1. Tạo kho GitHub RIÊNG để chứa bản sao lưu

1. Vào https://github.com/new
2. Repository name: `dao-chill-data`
3. Chọn **Private**.
4. Tích **Add a README file** (bắt buộc, kho trống thì GitHub không cho tạo bản phát hành).
5. Bấm **Create repository**.

Nếu tên tài khoản của bạn khác `bittogann`, sửa dòng `SNAPSHOT_REPO` trong `render.yaml` cho khớp.

## Bước 2. Tạo mã truy cập GitHub (token) chỉ cho kho đó

1. Vào https://github.com/settings/personal-access-tokens/new
2. Token name: `dao-chill-snapshot`. Expiration: chọn **No expiration** (hoặc 1 năm, nhưng đến hạn phải tạo lại, nếu không game sẽ không sao lưu được).
3. Repository access: **Only select repositories**, chọn `dao-chill-data`.
4. Permissions, Repository permissions: **Contents = Read and write**. Không cần quyền nào khác.
5. **Generate token**, chép chuỗi `github_pat_...` ra một chỗ tạm. Nó chỉ hiện một lần.

## Bước 3. Tạo hai chuỗi bí mật

Mở PowerShell và chạy hai lần (mỗi lần ra một chuỗi khác nhau):

```powershell
-join ((48..57)+(97..102) | Get-Random -Count 40 | % {[char]$_})
```

- Chuỗi thứ nhất là **ADMIN_TOKEN** (mật khẩu vào trang quản trị).
- Chuỗi thứ hai là **SNAPSHOT_KEY** (khóa mã hóa bản sao lưu).

**Lưu cả hai vào trình quản lý mật khẩu hoặc ghi giấy.** Mất SNAPSHOT_KEY thì không ai (kể cả tôi) giải mã được các bản sao lưu cũ. Đổi khóa giữa chừng cũng làm game từ chối khởi động (cố ý, để không chạy với dữ liệu rỗng).

## Bước 4. Đưa code mới lên GitHub

Chép các tệp của bản này đè vào thư mục `play-island` của bạn (giữ nguyên thư mục `.git`), rồi:

```powershell
cd C:\Users\ADMIN\Downloads\play-island
git add -A
git commit -m "Sao lưu đám mây + cấu hình Render"
git push
git push origin v0.15.4
```

## Bước 5. Tạo dịch vụ trên Render

1. Vào https://render.com, bấm **Get Started**, chọn **Sign in with GitHub**. Không cần thẻ.
2. Cấp cho Render quyền đọc kho `dao-chill` (nút **Configure GitHub**, chọn đúng kho đó).
3. **New +**, chọn **Blueprint**, chọn kho `bittogann/dao-chill`, nhánh `main`.
4. Render đọc `render.yaml` và hỏi 3 giá trị:
   - `ADMIN_TOKEN`: dán chuỗi thứ nhất.
   - `SNAPSHOT_TOKEN`: dán `github_pat_...` ở bước 2.
   - `SNAPSHOT_KEY`: dán chuỗi thứ hai.
5. Bấm **Deploy Blueprint**. Lần đầu build mất vài phút.
6. Khi xong, Render cho địa chỉ dạng `https://dao-chill-xxxx.onrender.com`. Mở lên là chơi được.

## Bước 6. Kiểm tra sao lưu có chạy

1. Mở `https://<địa-chỉ-của-bạn>/healthz`. Phải thấy `"snapshot":{...}`. Nếu không có mục này, các biến SNAPSHOT_* chưa được đặt.
2. Vào game, tạo nhân vật, chơi 1–2 phút, chờ 5 phút.
3. Vào kho `dao-chill-data`, mục **Releases**: phải có bản phát hành `data` chứa tệp `dao-chill-....enc`. Tệp này là dữ liệu đã mã hóa.
4. Thử khôi phục: ở trang Render, bấm **Manual Deploy, Restart service**. Vào lại game, nhân vật phải còn nguyên. Xem **Logs** thấy dòng khôi phục từ bản sao lưu.

Nếu Logs báo lỗi giải mã hoặc không tải được bản sao lưu, game **cố ý dừng** thay vì chạy với dữ liệu rỗng. Kiểm tra lại token và khóa.

## Cập nhật game về sau

`git push` lên `main` là Render tự build và chạy bản mới (`autoDeployTrigger: commit`). Khi bản cũ tắt, nó đẩy một bản sao lưu cuối. **Nên cập nhật lúc vắng người**: người đang chơi bị ngắt kết nối vài chục giây, và nếu bản cũ và bản mới chạy chồng nhau thì có thể mất tối đa vài phút tiến trình.

## Quản trị viên và giữ game không ngủ

- Trang quản trị: bấm vào mục quản trị trong game rồi nhập `ADMIN_TOKEN`.
- Muốn game không ngủ, nhờ một dịch vụ ping miễn phí (ví dụ UptimeRobot) gọi `/healthz` mỗi 10 phút. Gói miễn phí có giới hạn 750 giờ chạy mỗi tháng, đủ cho một dịch vụ chạy cả tháng. Ping liên tục sẽ dùng gần hết số giờ này.

## Địa chỉ IP

Game cần IP thật của người chơi để chống lạm dụng. `render.yaml` đặt `TRUST_PROXY=3` (số lớp proxy mà cộng đồng Render báo cáo), nhưng Render không công bố con số này. Nếu thấy mọi người dùng chung một IP (ví dụ giới hạn kết nối chặn cả nhóm), hãy báo lại để chỉnh.

## Những điều cần nhớ

- Mất điện đột ngột hoặc Render buộc tắt: mất tối đa 5 phút tiến trình gần nhất.
- Dữ liệu nằm ở GitHub (mã hóa). Chính sách quyền riêng tư đã có đoạn nói về điều này. Vẫn còn các chỗ `[...]` trong Điều khoản và Chính sách cần bạn điền trước khi mời người lạ.
- Máy chủ ở Singapore, nên người chơi ở Việt Nam sẽ có độ trễ khoảng 40–80 ms.
- Chưa mở cho trẻ em hoặc công chúng khi chưa có luật sư xem pháp lý (xem DEPLOY.md mục 4b).
