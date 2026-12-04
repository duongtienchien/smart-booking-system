/**
 * CỔNG MOMO GIẢ LẬP — bật bằng MOMO_MOCK=true trong .env.
 * Dùng khi sandbox MoMo bị chặn (403). Mô phỏng đúng hành vi MoMo:
 *   tạo link → trang thanh toán → gửi IPN có chữ ký → redirect về momo-return có chữ ký.
 * Phần còn lại của hệ thống (verify chữ ký, PAID, QR, mail) chạy y như thật.
 */
const { BASE_URL } = require('../config/env');

const txns = new Map(); // orderId -> { request, resultCode, transId }

const createPayment = (requestBody) => {
  txns.set(requestBody.orderId, { request: requestBody, resultCode: 1000 }); // 1000 = chờ thanh toán
  const payUrl = `${BASE_URL}/api/payment/mock-momo/pay?orderId=${encodeURIComponent(requestBody.orderId)}`;
  return {
    partnerCode: requestBody.partnerCode,
    orderId: requestBody.orderId,
    requestId: requestBody.requestId,
    amount: requestBody.amount,
    resultCode: 0,
    message: 'Thành công (giả lập)',
    payUrl,
    qrCodeUrl: payUrl,
    deeplink: payUrl,
  };
};

const getTxn = (orderId) => txns.get(orderId) || null;

/** Khách bấm nút trên trang giả → tạo payload kết quả giống MoMo gửi */
const complete = (orderId, success) => {
  const txn = txns.get(orderId);
  if (!txn) return null;
  const { request } = txn;
  txn.resultCode = success ? 0 : 1006; // 1006 = khách từ chối thanh toán
  txn.transId = Date.now();
  return {
    partnerCode: request.partnerCode,
    orderId: request.orderId,
    requestId: request.requestId,
    amount: request.amount,
    orderInfo: request.orderInfo,
    orderType: 'momo_wallet',
    transId: txn.transId,
    resultCode: txn.resultCode,
    message: success ? 'Thành công.' : 'Giao dịch bị từ chối bởi người dùng.',
    payType: 'qr',
    responseTime: Date.now(),
    extraData: request.extraData,
  };
};

const queryPayment = (orderId) => {
  const txn = txns.get(orderId);
  if (!txn) return { orderId, resultCode: 42, message: 'Không tìm thấy giao dịch' };
  return {
    orderId,
    amount: txn.request.amount,
    transId: txn.transId,
    resultCode: txn.resultCode,
    message: txn.resultCode === 0 ? 'Thành công.' : 'Chưa thanh toán',
  };
};

module.exports = { createPayment, getTxn, complete, queryPayment };
