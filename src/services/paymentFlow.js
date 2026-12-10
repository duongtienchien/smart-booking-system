/**
 * Điểm ghép duy nhất: thanh toán thành công → cập nhật đơn → tạo QR vé đã ký → gửi mail.
 * Được gọi từ cả IPN và trang return (sau khi đã xác minh với MoMo), nên phải idempotent:
 * gọi bao nhiêu lần cũng chỉ gửi mail 1 lần.
 */
const { getOrder, updateOrder, syncBookingStatus } = require('../store/orderStore');
const { generateTicketQR } = require('./qrService');
const { sendTicketEmail } = require('./mailService');

// Chặn 2 request xử lý cùng 1 đơn cùng lúc (IPN và return về gần như đồng thời)
const inProgress = new Set();

const onPaymentSuccess = async ({ orderId, amount, transId }) => {
  const order = getOrder(orderId);
  if (!order) {
    console.warn(`[payment] Không tìm thấy đơn ${orderId}`);
    return { ok: false, reason: 'ORDER_NOT_FOUND' };
  }
  if (Number(amount) !== Number(order.amount)) {
    console.warn(`[payment] Sai số tiền đơn ${orderId}: MoMo=${amount}, đơn=${order.amount}`);
    return { ok: false, reason: 'AMOUNT_MISMATCH' };
  }
  if (order.status !== 'PENDING' || inProgress.has(orderId)) {
    return { ok: true, alreadyProcessed: true, order };
  }

  inProgress.add(orderId);
  try {
    updateOrder(orderId, { status: 'PAID', transId, paidAt: new Date().toISOString() });
    // Chốt các slot của đơn đặt sân: PENDING → PAID
    if (order.bookingCode && syncBookingStatus(order.bookingCode, 'PAID') === 0) {
      // Booking không còn PENDING (vd. đã hết hạn giữ chỗ) mà tiền vẫn về → cần admin xử lý / hoàn tiền
      console.warn(`[payment] Đơn ${orderId} đã trả tiền nhưng booking ${order.bookingCode} không còn ở trạng thái PENDING`);
    }

    const { token, qrDataUrl } = await generateTicketQR(orderId);
    updateOrder(orderId, { ticketToken: token });

    try {
      await sendTicketEmail(order.email, {
        bookingId: orderId,
        customerName: order.customerName,
        itemName: order.itemName,
        amount: order.amount,
      }, qrDataUrl);
      updateOrder(orderId, { emailSent: true });
    } catch (mailErr) {
      // Tiền đã nhận → không rollback; chỉ ghi lại để gửi lại sau (POST /api/ticket/resend/:orderId)
      console.error(`[payment] Gửi mail đơn ${orderId} lỗi:`, mailErr.message);
      updateOrder(orderId, { emailSent: false, emailError: mailErr.message });
    }
    return { ok: true, order: getOrder(orderId) };
  } finally {
    inProgress.delete(orderId);
  }
};

const onPaymentFailed = ({ orderId, resultCode, message }) => {
  const order = getOrder(orderId);
  if (order && order.status === 'PENDING') {
    updateOrder(orderId, { status: 'FAILED', failReason: `${resultCode}: ${message}` });
    // Nhả slot: booking PENDING → FAILED để người khác đặt được
    syncBookingStatus(order.bookingCode, 'FAILED');
  }
};

module.exports = { onPaymentSuccess, onPaymentFailed };
