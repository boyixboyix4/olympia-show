# KẾ HOẠCH TỔNG THỂ DỰ ÁN: HỆ THỐNG TRÌNH CHIẾU OLYMPIA (3 PHẦN THI)

> **Hướng dẫn cho AI / Developer:** Đọc kỹ tài liệu này trước khi viết bất kỳ dòng code nào. Đây là chuẩn kiến trúc xuyên suốt dự án. Luôn tuân thủ đúng ranh giới từng giai đoạn và không tự ý sinh nội dung cho các phần thi chưa được giao.

---

## 1. Mục tiêu & Nguyên tắc bất di bất dịch

1. **Mô hình 2 màn hình tách biệt tuyệt đối:**
   - `stage.html` *(Màn hình trình chiếu khán giả)*: Chạy chế độ Toàn màn hình (`F11`), tỷ lệ chuẩn 16:9. **Sạch 100%** — chỉ hiển thị nội dung chương trình (màn hình chờ, câu hỏi, ô chữ, đáp án đúng khi được lệnh, hiệu ứng). Tuyệt đối không có nút điều khiển, thanh cuộn hay giao diện thừa.
   - `control.html` *(Bảng điều khiển kỹ thuật / MC)*: Mở riêng trên laptop. Chứa toàn bộ nút chuyển cảnh, chọn câu hỏi, mở/ẩn đáp án, xem trước đáp án đúng và điều khiển âm thanh.
2. **Kiến trúc "1 Web – 3 Module":**
   - Chỉ sử dụng duy nhất 1 cặp `stage.html` và `control.html` cho toàn bộ chương trình để chuyển cảnh mượt mà giữa các phần thi mà không phải đổi tab trên máy chiếu.
   - Logic, giao diện và dữ liệu của 3 phần thi được tách thành 3 module độc lập để dễ bảo trì và mở rộng.
3. **Môi trường chạy & Đồng bộ:**
   - Công nghệ: **HTML, CSS, JavaScript thuần** (không dùng framework nặng).
   - Chạy **100% offline** trên 1 máy tính (2 màn hình chế độ Extend) thông qua local server (ví dụ `npx serve` hoặc Live Server).
   - Đồng bộ thời gian thực giữa `control.html` và `stage.html` bằng **BroadcastChannel API** (tên kênh thống nhất: `olympia_show_channel`) kết hợp lưu trạng thái tạm vào `localStorage` để giữ nguyên tiến độ nếu lỡ tải lại trang.

---

## 2. Cấu trúc thư mục chuẩn

```text
olympia-show/
├── PLAN.md                 # Tài liệu kế hoạch & theo dõi tiến độ
├── stage.html              # Màn hình trình chiếu duy nhất (16:9, F11)
├── control.html            # Bảng điều khiển duy nhất (MC / Kỹ thuật)
├── css/
│   ├── core.css            # Layout chung 16:9, màn hình chờ, giao diện control
│   ├── round1.css          # (Chờ bổ sung ở Giai đoạn 3)
│   ├── round2.css          # Giao diện riêng Phần 2 (Giai đoạn 2)
│   └── round3.css          # (Chờ bổ sung ở Giai đoạn 4)
├── data/
│   ├── round1.json         # (Chờ bổ sung ở Giai đoạn 3)
│   ├── round2.json         # Dữ liệu câu hỏi & đáp án Phần 2 (Giai đoạn 2)
│   └── round3.json         # (Chờ bổ sung ở Giai đoạn 4)
└── js/
    ├── core.js             # Quản lý BroadcastChannel, chuyển cảnh, âm thanh chung
    ├── round1.js           # Module Phần 1 (placeholder)
    ├── round2.js           # Module Phần 2 (Ô chữ Phục Hưng)
    └── round3.js           # Module Phần 3 (placeholder)
```

---

## 3. Yêu cầu khung lõi (`core.js` & `core.css`)

- **Quản lý cảnh trình chiếu (`activeScene`):** Thanh điều hướng cố định trên đầu `control.html` cho phép chuyển tức thì giữa 4 trạng thái:
  1. `standby` — Màn hình chờ / Logo chương trình (dùng lúc mở đầu, giải lao hoặc chuyển giữa các phần).
  2. `round1` — Phần 1.
  3. `round2` — Phần 2.
  4. `round3` — Phần 3.
- **Kích hoạt âm thanh & Toàn màn hình:** Trên `stage.html` có một lớp phủ khởi động gọn nhẹ (*"Nhấn để vào Toàn màn hình & Kích hoạt âm thanh"*). Nhấn 1 lần duy nhất trước giờ chiếu để mở khóa Web Audio API rồi tự ẩn vĩnh viễn.
- **Cơ chế gắn module sạch:** Mỗi phần thi (`round1`, `round2`, `round3`) đăng ký giao diện hiển thị trên `stage.html`, bảng nút bấm riêng trên `control.html` và xử lý sự kiện riêng qua kênh `olympia_show_channel` mà không làm ảnh hưởng đến các module khác.

---

## 4. Lộ trình thực hiện (Trạng thái hiện tại)

- [ ] **Giai đoạn 1 — Khung lõi & Đồng bộ 2 màn hình (ƯU TIÊN LÀM NGAY):**
  - Khởi tạo đầy đủ cấu trúc thư mục ở Mục 2.
  - Hoàn thiện `stage.html`, `control.html`, `css/core.css`, `js/core.js`.
  - Tạo màn hình giữ chỗ (placeholder) đơn giản cho `round1`, `round2`, `round3` để kiểm thử việc chuyển cảnh mượt mà giữa 2 cửa sổ.
- [ ] **Giai đoạn 2 — Xây dựng Phần 2: Ô chữ Phục Hưng (LÀM TIẾP THEO):**
  - Thực hiện ngay sau khi người dùng xác nhận Giai đoạn 1 chạy ổn định và cung cấp prompt chi tiết kèm ảnh mẫu.
- [ ] **Giai đoạn 3 — Xây dựng Phần 1 (CHƯA LÀM):**
  - Giữ nguyên placeholder, tuyệt đối không tự ý bịa luật chơi hay câu hỏi.
- [ ] **Giai đoạn 4 — Xây dựng Phần 3 (CHƯA LÀM):**
  - Giữ nguyên placeholder, tuyệt đối không tự ý bịa luật chơi hay câu hỏi.

---

## 5. Nhiệm vụ hiện tại cần thực hiện

1. Khởi tạo cấu trúc thư mục và code hoàn chỉnh cho **Giai đoạn 1**.
2. Kiểm tra chạy thử qua local server (`npx serve`), đảm bảo bấm chuyển giữa `Chờ | Phần 1 | Phần 2 | Phần 3` ở `control.html` thì `stage.html` cập nhật tức thì.
3. Dừng lại báo cáo kết quả và chờ yêu cầu chi tiết cho **Giai đoạn 2 (Phần 2)**.