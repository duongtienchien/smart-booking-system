const express = require('express');
const router = express.Router();
const { verifyTicket } = require('../services/qrService');
const { getOrder, updateOrder } = require('../store/orderStore');

/**
 * Check-in bằng QR: POST /api/checkin
 * Body: { token }  — chính là chuỗi đọc được từ QR (scanner của Sơn gửi lên nguyên văn)
 * TODO: thêm middleware xác thực admin (JWT) trước khi deploy.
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

  // TODO(Core Booking): đổi sang Booking.findOneAndUpdate({ code, status: 'PAID' }, { status: 'CHECKED_IN' })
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
