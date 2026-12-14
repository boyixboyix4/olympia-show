# HƯỚNG DẪN SỬ DỤNG HỆ THỐNG WEB MINIGAME THUYẾT TRÌNH “THỜI KÌ PHỤC HƯNG & LEONARDO DA VINCI”

Trong kho mã nguồn này có **3 phiên bản web** (xếp theo thứ tự khuyên dùng):

| Phiên bản | Thư mục | Đặc điểm nổi bật | Khi nào nên dùng |
| :--- | :--- | :--- | :--- |
| **1. Bản LAN 4 Đội (Khuyên dùng)** | `renaissance-olympia-lan/` | **3 giao diện thời gian thực** qua Wi-Fi/LAN (`Node.js + Express + Socket.IO + QRCode offline`): Máy chiếu `/stage`, MC `/control`, 4 điện thoại `/buzzer`. | Khi thuyết trình có **4 đội thi dùng điện thoại bấm còi giành quyền**, tính điểm Đợt 1 + Đợt 2, Undo 10 bước, bảng tổng kết & pháo hoa. |
| **2. Bản 2 Màn hình Offline (Dự phòng nhanh)** | `renaissance-olympia/` | **HTML/CSS/JS thuần** (không cần Node.js/npm), mở trực tiếp `file://` hoặc `START-SERVER.bat`, đồng bộ qua `BroadcastChannel` + `localStorage`. | Khi hội trường **không có Wi-Fi/router** cho điện thoại bấm còi hoặc chỉ cần 1 người thuyết trình + 1 máy chiếu (Extend). |
| **3. Bản Khung Lõi 3 Vòng (V1)** | `olympia-show/` | Bản khung lõi đầu tiên (Chờ + Phần 2 Ô chữ Phục Hưng + placeholder Phần 1 & 3). | Dùng làm tham khảo kiến trúc module 3 vòng. |

---

## PHẦN A — HƯỚNG DẪN BẢN CHÍNH: LAN 4 ĐỘI (`renaissance-olympia-lan/`)

### 1. Chuẩn bị trước giờ thuyết trình
1. **Kết nối chung mạng:** Laptop MC và 4 điện thoại của 4 đội bắt chung cùng 1 mạng Wi-Fi (hoặc bật *Mobile Hotspot* ngay trên laptop Windows để 4 điện thoại bắt vào).
2. **Cài gói lần đầu (chỉ làm 1 lần nếu chưa có `node_modules`):**
   ```bash
   cd renaissance-olympia-lan
   npm install
   ```
3. **Khởi động hệ thống 1-Click:**
   - Nháy đúp file **`renaissance-olympia-lan/START-LAN-SERVER.bat`** (hoặc chạy `npm start` trong terminal).
   - Nếu Windows Defender Firewall hiện bảng hỏi quyền mạng cho Node.js, chọn **Allow access** (cả Private & Public) để điện thoại truy cập được cổng `3000`.
   - Trình duyệt trên laptop sẽ tự mở 2 tab:
     - `http://127.0.0.1:3000/control` *(Giữ trên màn hình Laptop của MC)*
     - `http://127.0.0.1:3000/stage` *(Kéo sang màn hình Máy chiếu ở chế độ Extend)*
   - *(Mẹo chạy thử / tập duyệt trên 1 màn hình)*: Mở `http://127.0.0.1:3000/split` để xem song song **Control (trái) | Stage 16:9 (phải) | 4 Tay bấm giả lập** trong cùng 1 cửa sổ!

---

### 2. Vận hành 3 Màn hình

#### Màn hình 1: Sân khấu Máy chiếu (`/stage`)
1. Kéo cửa sổ `/stage` sang màn hình máy chiếu và nhấn **`F11`** để vào Toàn màn hình `16:9` (sạch 100%, không thanh cuộn, không nút điều khiển).
2. **Click 1 lần** vào lớp phủ *"Click vào màn hình sân khấu để kích hoạt âm thanh"* trước giờ chiếu để mở khóa âm thanh Web Audio API.
3. Trong suốt Đợt 1 & Đợt 2, **Thanh điểm 4 đội** luôn hiển thị ở cạnh trên và tự phát sáng vàng kim khi đội đó bấm chuông giành quyền.

#### Màn hình 2: Điện thoại 4 Đội (`/buzzer`)
1. Trên `/control`, bấm nút **`📱 QR & Luật điểm`** (hoặc xem ngay ở Màn hình Chờ):
   - Dùng điện thoại quét **mã QR** hoặc gõ link `http://<IP-LAN>:3000/buzzer`.
   - *Mẹo chống chọn nhầm IP:* Nếu laptop có cài VPN/card ảo (VMware, WSL, Tailscale…), chọn lại đúng IP Wi-Fi trong menu **“Chọn IPv4 máy chủ”** hoặc nhập tay IP để mã QR cập nhật tức thì.
2. Trên điện thoại:
   - **Bước 1:** Chọn đúng đội (`Đội 1` – `Đội 4`). Các đội đã có máy kết nối sẽ hiện đèn xanh `● Đang online` để tránh chọn trùng.
   - **Bước 2:** Giữ nguyên trình duyệt (hệ thống tự kích hoạt chống tắt màn hình *Wake Lock* nếu trình duyệt hỗ trợ).
3. **5 trạng thái nút chuông trên điện thoại:**
   - **Xám (`🔒 CHỜ MỞ CHUÔNG`):** Khóa bấm, chờ MC đọc xong câu hỏi.
   - **Đỏ rực (`🔔 NHẤN CHUÔNG GIÀNH QUYỀN!`):** Chạm ngay để giành quyền trả lời (phản hồi `pointerdown` + rung).
   - **Vàng kim (`👑 ĐỘI BẠN GIÀNH QUYỀN TRẢ LỜI!`):** Đội bạn đã thắng còi.
   - **Xanh đêm (`⏱️ ĐỘI [X] ĐÃ BẤM NHANH HƠN`):** Hiển thị độ trễ thực tế so với đội thắng.
   - **Đỏ sẫm (`🚫 ĐỘI BẠN ĐÃ MẤT LƯỢT Ở CÂU NÀY`):** Đội đã trả lời sai ở câu/hàng này.
   - **Nút phụ Đợt 2 (`⚡ ĐOÁN TỪ KHÓA HÀNG DỌC`):** Chỉ hiện ở Đợt 2 khi MC bật quyền đoán từ khóa dọc; đoán sai sẽ bị khóa riêng quyền đoán từ khóa đến hết vòng.

#### Màn hình 3: Bàn Đạo diễn MC (`/control`)
- **Thanh chuyển cảnh trên cùng:** `Màn hình Chờ` | `Đợt 1: Trắc Nghiệm` | `Bảng Điểm Đợt 1` | `Đợt 2: Ô Chữ TÁI SINH` | `Tổng Kết Chung Cuộc`.
- **Chấm điểm 1 chạm & Hàng đợi mili-giây:**
  - Khi có đội bấm chuông, đồng hồ `15s` tự dừng và hiển thị độ trễ các đội bấm sau (vd: `Đội 2 chậm hơn 0.14s`).
  - Bấm **`✅ ĐÚNG`** hoặc **`❌ SAI`** để cộng/trừ điểm tự động theo thang điểm đã cấu hình (mặc định: Đợt 1 `+10 / -5`, Đợt 2 Hàng ngang `+10 / 0`, Từ khóa `TÁI SINH` `+40 / -20`).
  - Nếu đội vừa trả lời sai, bấm **`🔔 Mở lại chuông (đội còn lại)`** để các đội khác tiếp tục tranh quyền.
  - Bấm **`↩ Hoàn tác`** (tối đa 10 bước) nếu lỡ thao tác nhầm.
  - Bấm **`Reset trận`** (có xác nhận) để xóa `state.json` và bắt đầu trận mới.
- **Phím tắt nhanh trên `/control`** *(tự động vô hiệu hóa khi đang gõ trong ô nhập tên đội/điểm)*:
  - **Đợt 1:** `A`–`D` hoặc `1`–`4` (đánh dấu phương án đội chọn) • `Space` (chốt đáp án đúng + hiện Dẫn giải + tự đối chiếu cộng/trừ điểm nếu chưa chấm tay) • `M` (mở/khóa chuông) • `T` (bật/tắt đồng hồ 15s) • `←` / `→` (câu trước/sau).
  - **Đợt 2:** `1`–`7` (chọn hàng ngang & hiện câu hỏi) • `Space` (mở đáp án hàng đang chọn) • `M` (mở/khóa chuông) • `T` (đồng hồ 15s) • `H` (ẩn khung câu hỏi).
  - **Mở từ khóa `TÁI SINH`:** Bấm **`★ Mở từ khóa TÁI SINH`** để lật riêng 7 chữ cái cột dọc (ô giao Hàng 2 tự chuẩn hóa từ `Ả` → `Á` thành trọn vẹn **`TÁI SINH`**) và hiện thông điệp tổng kết.

---

## PHẦN B — HƯỚNG DẪN BẢN DỰ PHÒNG 2 MÀN HÌNH (`renaissance-olympia/`)

Nếu không cần điện thoại bấm còi, bạn dùng thư mục `renaissance-olympia/`:
1. **Cách 1 (Khuyên dùng):** Nháy đúp `renaissance-olympia/START-SERVER.bat` (chạy cổng `8081`, mở sẵn `control.html` và `stage.html`).
2. **Cách 2 (Mở file trực tiếp, 0 cần Node.js):** Nháy đúp trực tiếp `renaissance-olympia/control.html` và `renaissance-olympia/stage.html` trên cùng trình duyệt (đồng bộ qua `localStorage` + `storage` event).
3. Phím tắt giống hệt bản LAN (ngoại trừ phím `M` mở chuông không cần dùng vì không có còi điện thoại).

---

## PHẦN C — CHỈNH SỬA CÂU HỎI & ĐÁP ÁN

- **Bản LAN (`renaissance-olympia-lan/`):** Sửa file `renaissance-olympia-lan/public/js/data.js` (`window.GAME_DATA`), sau đó khởi động lại `node server.js`.
- **Bản 2 màn hình (`renaissance-olympia/`):** Sửa file `renaissance-olympia/js/data.js` (`window.GAME_DATA`) rồi tải lại trình duyệt (`F5`).
- Khi sửa ô chữ Đợt 2, lưu ý `keyIndex` đếm từ `0` trên chuỗi `answerNoSpace` (đã bỏ dấu cách).
