const express = require('express');
const router = express.Router();
const { generateTicketQR } = require('../services/qrService');
const { sendTicketEmail } = require('../services/mailService');
const { getOrder, updateOrder } = require('../store/orderStore');
const { NODE_ENV } = require('../config/env');
const { requireAdmin } = require('../middleware/requireAdmin');

/**
 * Gửi lại vé cho đơn đã thanh toán (khi lần đầu gửi mail bị lỗi):
 * POST /api/ticket/resend/:orderId
 * Chỉ admin được gọi.
 */
router.post('/resend/:orderId', requireAdmin, async (req, res) => {
  try {
    const order = getOrder(req.params.orderId);
    if (!order) return res.status(404).json({ success: false, message: 'Không tìm thấy đơn' });
    if (!['PAID', 'CHECKED_IN'].includes(order.status)) {
      return res.status(409).json({ success: false, message: 'Đơn chưa thanh toán' });
    }
    const { qrDataUrl } = await generateTicketQR(order.orderId);
    await sendTicketEmail(order.email, {
      bookingId: order.orderId,
      customerName: order.customerName,
      itemName: order.itemName,
      amount: order.amount,
    }, qrDataUrl);
    updateOrder(order.orderId, { emailSent: true, emailError: undefined });
    res.json({ success: true, message: `Đã gửi lại vé tới ${order.email}` });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Gửi vé thất bại', error: error.message });
  }
});

/**
 * Gửi mail thử (CHỈ chạy ở môi trường dev): POST /api/ticket/send-test
 * Body: { email, customerName?, bookingId?, itemName?, amount? }
 */
router.post('/send-test', async (req, res) => {
  if (NODE_ENV === 'production') return res.status(404).end();
  try {
    const { email, customerName, bookingId, itemName, amount } = req.body || {};
    if (!email) return res.status(400).json({ success: false, message: 'Thiếu email' });

    const code = bookingId || `TEST${Date.now()}`;
    const { qrDataUrl } = await generateTicketQR(code);
    await sendTicketEmail(email, {
      bookingId: code,
      customerName: customerName || 'Khách hàng',
      itemName: itemName || 'Sân cầu lông 1',
      amount: amount || 80000,
    }, qrDataUrl);
    res.json({ success: true, message: `Đã gửi vé thử tới ${email}` });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Gửi vé thất bại', error: error.message });
  }
});

module.exports = router;
