# Payment · QR · Mail — Smart Booking

## Chạy
Cần **Node.js ≥ 22.5** (dùng SQLite có sẵn trong Node, không phải cài thêm database).
```bash
npm install
cp .env.example .env     # rồi điền EMAIL_USER, EMAIL_PASS, TICKET_SECRET, ADMIN_PASSWORD, ADMIN_JWT_SECRET
npm run db:seed          # tạo danh sách sân (chạy 1 lần)
npm run dev              # http://localhost:3000
npm test                 # test toàn luồng, dùng DB tạm, không gọi MoMo/Gmail thật
```
Dữ liệu lưu ở `data/booking.db` (SQLite): bảng `venues`, `bookings` (Hiếu) và `payments` (đơn thanh toán).

> Nếu dùng lại file `.env` cũ: đổi `PORT=3000`, **thêm** `TICKET_SECRET=...`,
> và xoá (hoặc sửa sang cổng 3000) hai dòng `MOMO_REDIRECT_URL`, `MOMO_IPN_URL`.

## Luồng
```
Frontend ──POST /api/payment/create-momo──► tạo đơn PENDING + link MoMo
Khách trả tiền trên MoMo
MoMo ──POST /api/payment/momo-ipn──► kiểm tra chữ ký + số tiền → PAID → QR (JWT) → gửi mail
Khách quay về /api/payment/momo-return  (kiểm tra chữ ký + hỏi lại MoMo, không tin URL)
Admin quét QR ──POST /api/checkin──► PAID → CHECKED_IN
```

## Chế độ MoMo giả lập (dùng để demo)
Sandbox MoMo đang trả `403 Forbidden` (bị chặn từ phía MoMo, đổi mạng không hết). Đặt trong `.env`:
```env
MOMO_MOCK=true
```
Khi đó `payUrl` trỏ tới trang thanh toán giả trên chính server (`/api/payment/mock-momo/pay`) có hai nút
**Xác nhận thanh toán** và **Huỷ**. Trang giả gửi IPN **có chữ ký** về `/momo-ipn` rồi đưa khách về `/momo-return`,
y như MoMo thật, nên toàn bộ phần kiểm tra chữ ký → PAID → QR → gửi mail vẫn chạy thật.
Khi MoMo hoạt động lại thì đặt `MOMO_MOCK=false`, không phải sửa code.

## Test thật với MoMo sandbox
MoMo không gọi được `localhost`, nên IPN cần ngrok:
```bash
ngrok http 3000
# đặt BASE_URL=https://xxxx.ngrok-free.app trong .env rồi chạy lại server
```
Không có ngrok vẫn chạy được: trang `momo-return` tự hỏi MoMo (query API) rồi hoàn tất đơn.
Tài khoản/thẻ test: xem trang developers.momo.vn mục "Test instructions".

## API (gửi cho Sơn)
| Method | URL | Body / ghi chú |
|---|---|---|
| POST | `/api/payment/create-momo` | `{ bookingId }` (mã từ `POST /api/bookings`) → `{ orderId, amount, payUrl, qrCodeUrl, deeplink }`. **Số tiền tính từ DB** (giá sân × số slot), `amount` client gửi lên bị bỏ qua |
| GET | `/api/payment/status/:orderId` | `{ status: PENDING/PAID/FAILED/CHECKED_IN, emailSent }` — dùng để polling |
| GET | `/api/qr/:orderId` | ảnh QR vé (data URL), chỉ khi đã PAID |
| POST | `/api/checkin` (admin) | `{ token }` = chuỗi đọc từ QR, gửi nguyên văn → `result: OK / ALREADY_USED / NOT_PAID / INVALID / EXPIRED / NOT_FOUND` |
| POST | `/api/ticket/resend/:orderId` (admin) | gửi lại vé |
| POST | `/api/ticket/send-test` | gửi mail thử (tắt khi `NODE_ENV=production`) |
| GET | `/api/payment/momo-query/:orderId` (admin) | hỏi thẳng MoMo trạng thái (debug) |

(admin) = cần header `Authorization: Bearer <token admin>`. Các trang admin đã tự gắn qua `public/js/adminAuth.js` (`AdminAuth.fetch(...)`).

**Scanner của Sơn:** QR giờ là một chuỗi JWT, không phải JSON, nên bỏ `JSON.parse` và `MOCK_VALID_TICKETS`,
gửi chuỗi quét được lên `POST /api/checkin`.

## Trang Admin · Thống kê
Mở `http://localhost:3000/admin-stats.html`.
- 4 chỉ số: doanh thu, giá trị TB/đơn, tỉ lệ check-in, tỉ lệ thất bại; đếm đơn theo trạng thái.
- Biểu đồ doanh thu theo ngày (7/14/30 ngày, rê chuột xem chi tiết, có "Xem dạng bảng"), doanh thu theo sân.
- Bảng đơn hàng: tìm theo mã/tên/email/sân, lọc trạng thái. Tự làm mới mỗi 15 giây.
- Chưa có đơn → bấm **"Tạo dữ liệu mẫu"** để có 80 đơn mẫu (đánh dấu "(mẫu)", restart server là mất).

| Method | URL | Ghi chú |
|---|---|---|
| POST | `/api/admin/login` | `{ username, password }` → `{ token }` (hạn 8 giờ). Sai 5 lần → khoá IP 15 phút |
| GET | `/api/admin/me` (admin) | kiểm tra token còn hạn |
| GET | `/api/admin/stats?days=7` (admin) | `summary`, `byStatus`, `revenueByDay`, `byVenue` |
| GET | `/api/admin/orders?status=&q=&limit=50` (admin) | danh sách đơn, mới nhất trước |
| POST | `/api/admin/demo-data` (admin) | tạo 80 đơn mẫu (chỉ dev); bấm lại thì thay bộ mẫu cũ, không đụng đơn thật |

Giao diện dùng đúng màu/font trong `style.css` của Sơn; Sơn có thể chuyển trang này sang thư mục `public/` chung.

## Đã ghép với Core Booking
- `create-momo` đọc đơn từ bảng `bookings` theo `bookingId`: phải còn `PENDING`, tiền = giá sân × số slot.
- Thanh toán xong → các slot chuyển `PAID`; thất bại/huỷ → `FAILED` (slot được nhả, người khác đặt được);
  check-in → `CHECKED_IN`. Code ở `syncBookingStatus()` trong `src/store/orderStore.js`.
- **Cho Hiếu (giữ chỗ 5 phút):** khi đơn hết hạn, đổi booking sang `EXPIRED`. Nếu khách vẫn trả tiền sau đó,
  server ghi cảnh báo `không còn ở trạng thái PENDING` — xử lý hoàn tiền bằng tay.

## Đăng nhập admin
- Tài khoản đặt trong `.env`: `ADMIN_USERNAME`, `ADMIN_PASSWORD`. Ở máy dev, bỏ trống thì mặc định `admin` / `admin123`.
- Token ký bằng `ADMIN_JWT_SECRET` — khác `TICKET_SECRET`, nên token vé QR không dùng làm token admin được.
- Production (`NODE_ENV=production`) bắt buộc đặt `ADMIN_PASSWORD` và `ADMIN_JWT_SECRET`.
