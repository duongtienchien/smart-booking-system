const express = require('express');
const router = express.Router();
const { verifyTicket } = require('../services/qrService');
const { getOrder, updateOrder, syncBookingStatus } = require('../store/orderStore');
const { requireAdmin } = require('../middleware/requireAdmin');

// Chỉ admin (người quét vé ở cổng) mới được check-in
router.use(requireAdmin);

/**
 * Check-in bằng QR: POST /api/checkin
 * Body: { token }  — chính là chuỗi đọc được từ QR (scanner của Sơn gửi lên nguyên văn)
 */
router.post('/', (req, res) => {
  const { token } = req.body || {};
  if (!token) return res.status(400).json({ success: false, message: 'Thiếu mã QR' });

  let code;
  try {
    ({ code } = verifyTicket(token));
  } catch (err) {
    const expired = err.name === 'TokenExpiredError';
    return res.status(401).json({
      success: false,
      result: expired ? 'EXPIRED' : 'INVALID',
      message: expired ? 'Vé đã hết hạn' : 'Mã QR không hợp lệ hoặc đã bị chỉnh sửa',
    });
  }

  const order = getOrder(code);
  if (!order) {
    return res.status(404).json({ success: false, result: 'NOT_FOUND', code, message: 'Không tìm thấy đơn' });
  }
  if (order.status === 'CHECKED_IN') {
    return res.status(409).json({
      success: false, result: 'ALREADY_USED', code,
      checkedInAt: order.checkedInAt, message: 'Vé đã được sử dụng',
    });
  }
  if (order.status !== 'PAID') {
    return res.status(409).json({ success: false, result: 'NOT_PAID', code, message: 'Đơn chưa thanh toán' });
  }

  const updated = updateOrder(code, { status: 'CHECKED_IN', checkedInAt: new Date().toISOString() });
  syncBookingStatus(updated.bookingCode, 'CHECKED_IN');
  res.json({
    success: true,
    result: 'OK',
    message: 'Check-in thành công!',
    code,
    customerName: updated.customerName,
    itemName: updated.itemName,
    checkedInAt: updated.checkedInAt,
  });
});

module.exports = router;
