# HƯỚNG DẪN VẬN HÀNH TRÌNH CHIẾU OFFLINE (2 MÀN HÌNH EXTEND)

## 1. Khởi động 1-Click (Khuyên dùng — 100% Offline, đồng bộ BroadcastChannel tối đa)
1. Kết nối laptop với máy chiếu ở chế độ **Extend** (`Win + P` → chọn *Extend*).
2. Nháy đúp file **`START-SERVER.bat`** trong thư mục `olympia-show/`.
   - Script tự khởi động máy chủ cục bộ `node server.js` tại `http://127.0.0.1:8080` (không cần internet, ưu tiên đọc trực tiếp `data/round2.json`).
   - Tự động mở sẵn hai cửa sổ:
     - `http://127.0.0.1:8080/control.html` *(Giữ trên màn hình Laptop MC / Kỹ thuật)*
     - `http://127.0.0.1:8080/stage.html` *(Kéo sang màn hình Máy chiếu)*
3. Trên màn hình máy chiếu (`stage.html`), nhấn **`F11`** để vào Toàn màn hình, sau đó **click 1 lần** lên lớp phủ *"Click vào sân khấu để bật âm thanh"* để mở khóa hệ thống loa Web Audio API.
4. Trên `control.html`, kiểm tra đèn trạng thái góc phải trên chuyển xanh (**`Stage: Sẵn sàng 🔊`**) và bấm **Test loa** nếu cần.

*(Hoặc chạy thủ công bằng terminal: `cd olympia-show` rồi `node server.js` hoặc `npx serve . -l 8080`.)*

## 2. Phím tắt nhanh trên `control.html` (Phần 2: Ô chữ Phục Hưng)
- **`1` – `7`**: Chọn hàng ngang 1–7 (sáng viền + hiện câu hỏi + chuẩn bị đồng hồ 15s)
- **`T`**: Bắt đầu / Tạm dừng đồng hồ đếm ngược 15 giây (3 giây cuối đổi sắc cảnh báo, hết giờ báo âm thanh)
- **`Space`**: Lật mở đáp án của hàng đang chọn
- **`H`**: Ẩn khung câu hỏi phía dưới

## 3. Chỉnh sửa đề bài Phần 2
- Sửa trực tiếp file `data/round2.json` khi chạy qua `START-SERVER.bat` (`localhost`).
- Nếu muốn mở trực tiếp không cần server (`file:///`), cập nhật đồng bộ cả file `js/round2-data.js`.
- Lưu ý: `keyIndex` tính từ `0` trên chuỗi `answerNoSpace` (đã bỏ dấu cách).
