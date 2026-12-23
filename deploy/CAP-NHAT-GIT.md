# Cập nhật game liên tục bằng git

Ý tưởng: mã nguồn nằm trong một kho git trên GitHub. Mỗi lần sửa game: **commit → push** từ máy bạn, rồi trên máy chủ chạy **một lệnh** để lấy bản mới. Dữ liệu người chơi nằm ngoài kho git nên không bị ảnh hưởng.

## 1. Đưa kho git lên GitHub (làm một lần, trên máy bạn)
1. Vào github.com, tạo kho mới tên `dao-chill`, chọn **Private** (riêng tư). Đừng tích "Add README".
2. Giải nén `play-island.zip` (đã có sẵn thư mục `.git` với lịch sử commit), mở dòng lệnh trong thư mục `play-island`:
```bash
git config user.name "Tên của bạn"
git config user.email "email-của-bạn@example.com"
git branch -M main
git remote add origin https://github.com/<tên-bạn>/dao-chill.git
git push -u origin main
```
GitHub sẽ hỏi đăng nhập (dùng trình duyệt hoặc Personal Access Token). Sau khi đẩy lên, tab Actions sẽ tự chạy bộ test (`.github/workflows/test.yml`).

**Không bao giờ commit** `deploy/.env` hay `.env` (chứa `ADMIN_TOKEN`). Chúng đã nằm trong `.gitignore`; kiểm tra bằng `git status` trước mỗi commit.

## 2. Mỗi lần cập nhật (trên máy bạn)
```bash
git pull                                   # lấy bản mới nhất (nếu làm việc từ nhiều máy)
# ...sửa mã, chạy thử: npm test, npm start...
git add -A
git commit -m "Mô tả ngắn thay đổi"
git tag v0.15.4                            # tùy chọn: đánh số phiên bản để quay lại được
git push --follow-tags
```
Đặt `version` trong `package.json` cho khớp với tag.

## 3. Lấy bản mới lên máy chủ
Lần đầu, trên máy chủ (Oracle hoặc VPS), thay cho bước chép zip:
```bash
git clone https://github.com/<tên-bạn>/dao-chill.git && cd dao-chill
```
Kho riêng tư cần quyền đọc. Cách gọn nhất: trên GitHub vào kho → Settings → Deploy keys → Add deploy key (chỉ đọc), dán khóa công khai tạo bằng `ssh-keygen -t ed25519` trên máy chủ, rồi clone bằng địa chỉ SSH `git@github.com:<tên-bạn>/dao-chill.git`.

Sau đó làm các bước cấu hình `deploy/.env` như trong `HUONG-DAN-MIEN-PHI.md` mục B4 (tệp này không nằm trong git, chỉ tạo một lần trên máy chủ). Từ lần sau, mỗi bản mới chỉ cần:
```bash
cd dao-chill && ./scripts/update.sh
```
Script lấy mã mới, dựng lại và khởi động lại game, rồi kiểm tra `/healthz`. Người đang chơi sẽ thấy thông báo "sắp khởi động lại" và vào lại sau vài giây.

## 4. Quay lại bản cũ khi bản mới có lỗi
```bash
git tag                                    # xem các phiên bản
git checkout v0.15.3
docker compose --env-file deploy/.env -f deploy/docker-compose.yml up -d --build
```
Muốn trở về bản mới nhất sau đó: `git checkout main`. Nếu bản mới làm hỏng dữ liệu, khôi phục từ bản sao lưu (DEPLOY.md mục 3).

## 5. Nên làm khi làm việc nghiêm túc
- Mỗi tính năng làm trên một nhánh: `git switch -c ten-tinh-nang`, xong thì mở Pull Request trên GitHub; test tự chạy trước khi gộp vào `main`.
- Chỉ gộp vào `main` khi `npm test` đạt. Máy chủ luôn lấy từ `main`.
- Sau này có thể cho GitHub tự triển khai lên máy chủ mỗi khi `main` đổi (GitHub Actions kết nối SSH). Làm khi đã chạy ổn định bằng tay vài tuần.
