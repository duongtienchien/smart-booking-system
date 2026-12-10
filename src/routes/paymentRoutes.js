const express = require('express');
const router = express.Router();
const {
  createMomoPayment,
  verifyMomoSignature,
  queryMomoTransaction,
  encodeExtraData,
} = require('../services/momoService');
const { onPaymentSuccess, onPaymentFailed } = require('../services/paymentFlow');
const { createOrder, getOrder, removeOrder } = require('../store/orderStore');
const escapeHtml = require('../utils/escapeHtml');

const { getBooking, getVenue } = require('../store/bookingStore');
const { requireAdmin } = require('../middleware/requireAdmin');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * 1. Tạo link thanh toán: POST /api/payment/create-momo
 * Body: { bookingId, email? }
 * Số tiền, tên sân, tên khách đều LẤY TỪ DATABASE theo bookingId — không tin số tiền client gửi lên.
 * (Trường amount / itemName client gửi kèm sẽ bị bỏ qua.)
 */
router.post('/create-momo', async (req, res) => {
  let createdId = null; // đơn vừa tạo trong lần gọi này (để xoá nếu MoMo lỗi)
  try {
    const { bookingId } = req.body || {};
    if (!bookingId || typeof bookingId !== 'string') {
      return res.status(400).json({ success: false, message: 'Thiếu mã đặt sân (bookingId)' });
    }

    const slots = getBooking(bookingId); // mỗi dòng là 1 slot của cùng một đơn
    if (!slots.length) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy đơn đặt sân' });
    }
    if (slots.some((s) => s.status !== 'PENDING')) {
      return res.status(409).json({ success: false, message: 'Đơn đặt sân không còn chờ thanh toán' });
    }
    if (getOrder(bookingId)) {
      return res.status(409).json({ success: false, message: 'Đơn này đã tạo thanh toán rồi' });
    }

    const venue = getVenue(slots[0].venue_id);
    if (!venue) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy sân' });
    }
    let customer = {};
    try { customer = JSON.parse(slots[0].customer); } catch { /* để trống */ }

    const email = String(customer.email || req.body.email || '').trim();
    if (!EMAIL_RE.test(email)) {
      return res.status(400).json({ success: false, message: 'Email không hợp lệ' });
    }

    const amountNum = venue.price * slots.length;
    if (!Number.isInteger(amountNum) || amountNum < 1000 || amountNum > 50000000) {
      return res.status(400).json({ success: false, message: 'Số tiền phải là số nguyên 1.000 – 50.000.000' });
    }

    const [y, m, d] = slots[0].date.split('-');
    const hours = slots.map((s) => `${s.start_time}-${s.end_time}`).join(', ');
    const orderId = bookingId;
    const order = createOrder({
      orderId,
      bookingCode: bookingId,
      email,
      customerName: customer.name || 'Khách hàng',
      itemName: `${venue.name} · ${d}/${m}/${y} · ${hours}`,
      amount: amountNum,
    });
    createdId = orderId;

    const orderInfo = `Thanh toan dat lich ${orderId}`;
    const momoRes = await createMomoPayment(orderId, amountNum, orderInfo, encodeExtraData({ orderId }));

    if (momoRes && momoRes.payUrl) {
      return res.json({
        success: true,
        orderId: order.orderId,
        amount: order.amount,
        payUrl: momoRes.payUrl,
        qrCodeUrl: momoRes.qrCodeUrl,
        deeplink: momoRes.deeplink,
      });
    }
    removeOrder(orderId); // cho phép bấm thanh toán lại
    res.status(400).json({ success: false, message: 'Không tạo được link MoMo', details: momoRes });
  } catch (err) {
    if (createdId) removeOrder(createdId);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * 2. IPN: MoMo gọi server-to-server khi có kết quả. ĐÂY là nguồn sự thật.
 * Phải trả 204 nhanh, nếu không MoMo sẽ gửi lại nhiều lần.
 */
router.post('/momo-ipn', async (req, res) => {
  const data = req.body || {};
  if (!verifyMomoSignature(data)) {
    console.warn('[IPN] Sai chữ ký, bỏ qua:', data.orderId);
    return res.status(400).json({ message: 'Invalid signature' });
  }
  try {
    if (Number(data.resultCode) === 0) {
      const result = await onPaymentSuccess(data);
      console.log(`[IPN] ${data.orderId}:`, result.ok ? (result.alreadyProcessed ? 'đã xử lý trước đó' : 'PAID') : result.reason);
    } else {
      onPaymentFailed(data);
      console.log(`[IPN] ${data.orderId}: thất bại (${data.resultCode} - ${data.message})`);
    }
  } catch (err) {
    console.error('[IPN] Lỗi xử lý:', err);
  }
  res.status(204).end();
});

/**
 * 3. Trang khách quay về sau khi thanh toán.
 * Không tin resultCode trên URL: kiểm tra chữ ký, rồi hỏi lại MoMo (query API).
 * Nhờ vậy chạy localhost không có ngrok (IPN không về) vẫn hoàn tất được đơn.
 */
router.get('/momo-return', async (req, res) => {
  const data = req.query;
  const page = (color, title, body) => res.send(`
    <div style="text-align:center;margin-top:50px;font-family:Arial;">
      <h1 style="color:${color};">${title}</h1>${body}
    </div>`);

  if (!verifyMomoSignature(data)) {
    return page('#e74c3c', '❌ Liên kết không hợp lệ', '<p>Chữ ký không đúng.</p>');
  }

  try {
    let order = getOrder(data.orderId);
    if (order && order.status === 'PENDING') {
      const q = await queryMomoTransaction(data.orderId);
      if (Number(q.resultCode) === 0) {
        await onPaymentSuccess({ orderId: q.orderId, amount: q.amount, transId: q.transId });
      } else if (Number(q.resultCode) !== 1000) { // 1000 = đang chờ khách xác nhận
        onPaymentFailed(q);
      }
      order = getOrder(data.orderId);
    }

    const code = escapeHtml(data.orderId);
    if (order && (order.status === 'PAID' || order.status === 'CHECKED_IN')) {
      return page('#27ae60', '🎉 Thanh toán MoMo thành công!', `
        <p>Mã đặt lịch: <strong>${code}</strong></p>
        <p>Số tiền: <strong>${Number(order.amount).toLocaleString('vi-VN')} VNĐ</strong></p>
        <p>${order.emailSent ? 'Vé điện tử kèm mã QR đã được gửi về email của bạn!' : 'Vé đang được gửi về email của bạn.'}</p>`);
    }
    if (!order) {
      return page('#e67e22', '⚠️ Không tìm thấy đơn', `<p>Mã: ${code}</p>`);
    }
    return page('#e74c3c', '❌ Thanh toán thất bại hoặc đã bị hủy!', `<p>Mã lỗi: ${escapeHtml(data.resultCode)}</p>`);
  } catch (err) {
    console.error('[return] Lỗi:', err);
    return page('#e67e22', '⚠️ Chưa xác nhận được thanh toán', '<p>Vui lòng tải lại trang sau ít phút.</p>');
  }
});

/** 4. Xem trạng thái đơn (frontend dùng để polling): GET /api/payment/status/:orderId */
router.get('/status/:orderId', (req, res) => {
  const order = getOrder(req.params.orderId);
  if (!order) return res.status(404).json({ success: false, message: 'Không tìm thấy đơn' });
  const { orderId, status, amount, emailSent, createdAt, paidAt } = order;
  res.json({ success: true, orderId, status, amount, emailSent, createdAt, paidAt });
});

/** 5. Hỏi thẳng MoMo trạng thái giao dịch (chỉ admin, để debug): GET /api/payment/momo-query/:orderId */
router.get('/momo-query/:orderId', requireAdmin, async (req, res) => {
  try {
    res.json({ success: true, momo: await queryMomoTransaction(req.params.orderId) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
