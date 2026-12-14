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
   - Chạy **100% offline** trên 1 máy tính (2 màn hình chế độ Extend) thông qua local server (`START-SERVER.bat` / `node server.js` / `npx serve`).
   - Đồng bộ thời gian thực giữa `control.html` và `stage.html` bằng **BroadcastChannel API** (`olympia_show_channel`) kết hợp lưu trạng thái tạm vào `localStorage` để giữ nguyên tiến độ nếu lỡ tải lại trang.

---

## 2. Cấu trúc thư mục hiện tại

```text
olympia-show/
├── PLAN.md                   # Tài liệu kế hoạch & theo dõi tiến độ
├── HUONG-DAN-TRINH-CHIEU.md  # Hướng dẫn vận hành 2 màn hình Extend
├── START-SERVER.bat          # Khởi chạy local server 1-click (100% offline)
├── server.js                 # Local HTTP server thuần Node.js (0 dependency)
├── stage.html                # Màn hình trình chiếu duy nhất (16:9, F11)
├── control.html              # Bảng điều khiển duy nhất (MC / Kỹ thuật)
├── assets/
│   ├── bg-round2.png         # Ảnh nền sân khấu Phục Hưng sạch (16:9)
│   └── fonts/                # Bộ font Lora .woff2 cục bộ (tiếng Việt offline)
├── css/
│   ├── fonts.css             # Khai báo @font-face Lora cục bộ
│   ├── core.css              # Layout chung 16:9, màn hình chờ, giao diện control
│   ├── round1.css            # (Chờ bổ sung ở Giai đoạn 3)
│   ├── round2.css            # Giao diện riêng Phần 2: Ô chữ Phục Hưng
│   └── round3.css            # (Chờ bổ sung ở Giai đoạn 4)
├── data/
│   ├── round1.json           # Placeholder (Chờ bổ sung ở Giai đoạn 3)
│   ├── round2.json           # Dữ liệu 7 hàng ngang Phần 2 (ưu tiên qua localhost)
│   └── round3.json           # Placeholder (Chờ bổ sung ở Giai đoạn 4)
└── js/
    ├── audio.js              # Bộ tổng hợp âm thanh Web Audio API thuần
    ├── core.js               # BroadcastChannel ('olympia_show_channel'), chuyển cảnh, module registry
    ├── round1.js             # Module Phần 1 (placeholder)
    ├── round2-data.js        # Dữ liệu fallback window.ROUND2_DATA (chống CORS khi mở file://)
    ├── round2.js             # Module Phần 2 (Ô chữ Phục Hưng)
    └── round3.js             # Module Phần 3 (placeholder)
```

---

## 3. Lộ trình thực hiện (Trạng thái hiện tại)

- [x] **Giai đoạn 1 — Khung lõi & Đồng bộ 2 màn hình:**
  - Hoàn thiện `stage.html`, `control.html`, `css/core.css`, `js/core.js`, `js/audio.js`, bộ font `Lora` cục bộ và các placeholder cho `round1`, `round3`.
  - Đồng bộ tức thì qua `olympia_show_channel` + `localStorage` giữa `Chờ | Phần 1 | Phần 2 | Phần 3`.
- [x] **Giai đoạn 2 — Xây dựng Phần 2: Ô chữ Phục Hưng:**
  - Hoàn thiện `data/round2.json`, `js/round2-data.js`, `css/round2.css`, `js/round2.js`, ảnh nền sạch `assets/bg-round2.png` và launcher `START-SERVER.bat`.
  - Đầy đủ 7 huy hiệu hình thoi cố định mép trái, 7 hàng ngang căn thẳng cột dọc `TÁI SINH` theo `keyIndex`, đồng hồ 15s chuẩn từ `control.html`, phím tắt `1–7` / `Space` / `T` / `H`, mở riêng từ khóa `TÁI SINH` giữ nguyên `Ả` ở hàng 2.
- [ ] **Giai đoạn 3 — Xây dựng Phần 1 (CHƯA LÀM):**
  - Giữ nguyên placeholder, tuyệt đối không tự ý bịa luật chơi hay câu hỏi.
- [ ] **Giai đoạn 4 — Xây dựng Phần 3 (CHƯA LÀM):**
  - Giữ nguyên placeholder, tuyệt đối không tự ý bịa luật chơi hay câu hỏi.
