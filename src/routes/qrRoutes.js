const express = require('express');
const router = express.Router();
const { generateTicketQR } = require('../services/qrService');
const { getOrder } = require('../store/orderStore');

/**
 * Lấy lại QR vé của đơn đã thanh toán: GET /api/qr/:orderId
 * (frontend hiển thị QR trên trang xác nhận / cho tải về)
 */
router.get('/:orderId', async (req, res) => {
  try {
    const order = getOrder(req.params.orderId);
    if (!order) return res.status(404).json({ success: false, message: 'Không tìm thấy đơn' });
    if (!['PAID', 'CHECKED_IN'].includes(order.status)) {
      return res.status(409).json({ success: false, message: 'Đơn chưa thanh toán' });
    }
    const { qrDataUrl } = await generateTicketQR(order.orderId);
    res.json({ success: true, orderId: order.orderId, qrCode: qrDataUrl });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Lỗi server', error: error.message });
  }
});

module.exports = router;
