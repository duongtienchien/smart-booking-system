# Payment · QR · Mail — Smart Booking

## Chạy
```bash
npm install
cp .env.example .env     # rồi điền EMAIL_USER, EMAIL_PASS, TICKET_SECRET
npm run dev              # http://localhost:3000
npm test                 # test toàn luồng, không gọi MoMo/Gmail thật
```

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
| POST | `/api/payment/create-momo` | `{ email, customerName, itemName, amount, bookingId? }` → `{ orderId, payUrl, qrCodeUrl, deeplink }` |
| GET | `/api/payment/status/:orderId` | `{ status: PENDING/PAID/FAILED/CHECKED_IN, emailSent }` — dùng để polling |
| GET | `/api/qr/:orderId` | ảnh QR vé (data URL), chỉ khi đã PAID |
| POST | `/api/checkin` | `{ token }` = chuỗi đọc từ QR, gửi nguyên văn → `result: OK / ALREADY_USED / NOT_PAID / INVALID / EXPIRED / NOT_FOUND` |
| POST | `/api/ticket/resend/:orderId` | gửi lại vé |
| POST | `/api/ticket/send-test` | gửi mail thử (tắt khi `NODE_ENV=production`) |
| GET | `/api/payment/momo-query/:orderId` | hỏi thẳng MoMo trạng thái (debug) |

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
| GET | `/api/admin/stats?days=7` | `summary`, `byStatus`, `revenueByDay`, `byVenue` |
| GET | `/api/admin/orders?status=&q=&limit=50` | danh sách đơn, mới nhất trước |
| POST | `/api/admin/demo-data` | tạo đơn mẫu (chỉ dev) |

Giao diện dùng đúng màu/font trong `style.css` của Sơn; Sơn có thể chuyển trang này sang thư mục `public/` chung.

## Chỗ cần ghép với Core Booking (tìm `TODO(Core Booking)`)
- `src/store/orderStore.js`: kho đơn **tạm trong RAM**, restart là mất. Có model Booking thì thay ruột 4 hàm,
  giữ nguyên tên hàm.
- `src/services/paymentFlow.js`: thanh toán xong thì xoá giữ chỗ Redis; thất bại thì nhả slot.
- `create-momo`: khi có DB, chỉ nhận `bookingId`, số tiền lấy từ DB (không tin client).

## Còn thiếu trước khi deploy
- Xác thực admin cho `/api/checkin` và `/api/ticket/resend`.
- Module Admin/Thống kê (chờ schema Booking).
