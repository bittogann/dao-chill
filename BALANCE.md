# Cân bằng kinh tế

Chạy `node tools/economy-sim.js` để xem thu nhập mỗi phút của từng hoạt động và thời gian mua đồ.
Công cụ dùng đúng bảng số trong `shared/` (giá cá, nấm, côn trùng, món ăn, tủ đồ, quà đăng nhập), chỉ giả định thêm nhịp thao tác
của người chơi tập trung (đầu file). Người chơi thật chậm hơn nên công cụ nhân thêm hệ số 0.6.

Mục tiêu thiết kế hiện tại

| Hoạt động | Thu nhập tối đa (🐚/phút) | Ghi chú |
|---|---|---|
| Câu cá | 70-110 | Hoạt động cần kỹ năng, thưởng cao nhất |
| Côn trùng | 25-70 | Nguồn chung cả đảo: 17 điểm, hồi 120 giây, nên đông người thì ít đi |
| Nấm (4 ô) | 30-40 | Phần lớn là chờ; loại càng đắt càng ít phải canh |
| Nấu ăn | lãi 20-37 mỗi lượt | Biến nguyên liệu rẻ thành món giá cao, thưởng thêm nếu lấy đúng lúc |

* Món rẻ nhất trong tiệm: ~5 phút chơi. Trọn bộ 22 món: ~5,5 giờ chơi tập trung, khoảng 9 ngày nếu chơi 30 phút mỗi ngày.
* Quà đăng nhập: chu kỳ 7 ngày, trung bình ~320 🐚/ngày (khoảng 9 phút chơi); ngày đầu đủ mua món rẻ nhất.
  Được bỏ lỡ 1 ngày mà không đứt chuỗi. Ngày đổi lúc 0 giờ giờ Việt Nam (`STREAK.tzOffsetMin`).
* Khi chỉnh bất kỳ giá nào, chạy lại công cụ và xem 3 con số: thu nhập từng hoạt động, phút để mua món đầu, giờ để mua trọn bộ.
* Chống gian lận: `incomeAlert` trong `ProgressStore` (mặc định 20 000 🐚/giờ) báo bất thường; với bảng số này người chơi
  tập trung kiếm tối đa vài nghìn mỗi giờ nên ngưỡng vẫn hợp lý.
* Sổ sưu tầm: 22 loài (8 cá, 6 côn trùng, 4 món, 4 nấm). Thưởng trang: cá 1200, côn trùng 500, món ăn 400, nấm 300; đủ cả bốn trang
  nhận thêm 2000 🐚 và Cánh thiên thần (món này không bán trong tiệm). Bảng thưởng nằm ở `shared/collection.js`.
* Nhà riêng: 13 món đồ, 60-1200 🐚, trọn bộ 4260 🐚 (`totalCatalogPrice()` trong `shared/home.js`). Chiếm thêm khoảng 1-1,5 giờ chơi
  tập trung nếu muốn đủ bộ, cộng vào tủ đồ và sổ sưu tầm. Nhà là bản đảo riêng không ai cạnh tranh nên côn trùng/vỏ sò ở đó
  không bị người khác nhặt trước (giống một đảo công cộng vắng người); nếu thấy quá dễ, giảm tài nguyên của phòng `kind: 'home'`.
  Con số này là ước tính, chưa có dữ liệu người chơi thật.


## Thú cưng và trò chơi nhỏ (v0.15.0)
* **Thú cưng** (chỉ để làm đẹp, không tác động kinh tế): vịt 300, cua 350, mèo 400, cún 450, rùa 500 🐚, tương đương 6 đến 12 phút chơi. Cả bộ 2000 🐚. Giá nằm ở `shared/pets.js`.
* **Hứng dừa**: ván 30 giây; điểm = dừa +1, vỏ sò +3, sao vàng +5, đá -2 (không xuống dưới 0). Thưởng = 0,3 🐚 mỗi điểm, **trần 18 🐚 mỗi ván**, **8 ván có thưởng mỗi ngày** (trần 144 🐚/ngày, khoảng 4 phút chơi). Người chơi giỏi đạt chừng 40 đến 55 điểm (12 đến 16 🐚), tức khoảng 25 đến 30 🐚 mỗi phút, ngang hoặc thấp hơn câu cá nên không phá cân bằng. Hết lượt vẫn chơi được nhưng không có thưởng. Các hằng số ở `shared/minigame.js` (`GAME`).
* **Chống bịa điểm**: máy chủ cấp hạt giống và tính điểm tối đa có thể đạt của vòng đó; điểm nộp phải là số nguyên không vượt mức này, và ván phải kéo dài đủ thời gian. Máy chủ không xem được người chơi đỡ trúng gì nên một chương trình tự chơi hoàn hảo vẫn nhận được mức thưởng tối đa; trần theo ván và theo ngày giới hạn thiệt hại đó.

## Nhiệm vụ hằng ngày (v0.17.0)
* Mỗi ngày mỗi người có **3 nhiệm vụ** từ 3 trong 4 nhóm (câu cá, nông trại, thủ công, vui chơi). Bộ nhiệm vụ sinh từ mã người chơi và ngày, nên cố định trong ngày và mỗi người một bộ khác nhau. Đổi lúc 0 giờ giờ Việt Nam (cùng mốc với quà đăng nhập).
* Thưởng mỗi nhiệm vụ 35 đến 70 🐚 theo công sức, **thêm 80 🐚 khi nhận đủ cả 3**. Tổng một ngày khoảng 200 đến 320 🐚, tương đương 4 đến 7 phút làm việc tập trung, nên là phần thưởng thêm chứ không thay thế câu cá. Bảng nhiệm vụ ở `shared/quests.js` (`QUESTS`, `BONUS`); test `quests.test.js` giữ tổng thưởng trong khoảng 180 đến 330.
* Cùng với quà đăng nhập (~320 🐚/ngày), người chơi chăm chỉ có thêm tối đa khoảng 600 🐚/ngày từ hai nguồn "cố định", dưới ngưỡng cảnh báo bất thường của `incomeAlert`.
* **Chống gian lận:** tiến độ chỉ do máy chủ cộng, sau khi chính hành động đó đã được xác nhận (cá đã câu, nấm đã gieo/tưới/hái, món nấu đã chín, côn trùng/vỏ sò đã nhặt, ván Hứng dừa đã nộp hợp lệ, quà đã tặng cho người khác). Client không có sự kiện nào để tự khai tiến độ. Tiến độ có trần theo mục tiêu, mỗi nhiệm vụ nhận thưởng một lần, nhiệm vụ của ngày cũ không nhận được.
* Điểm yếu đã biết: người dùng hai tài khoản có thể tự tặng quà cho nhau để xong nhiệm vụ "Tặng quà" (35 🐚, và món tặng vẫn bị mất khỏi balo người tặng nên không có lãi). Chấp nhận được; nếu bị lạm dụng thì tăng mục tiêu hoặc đổi thành "tặng cho người chưa từng nhận".

