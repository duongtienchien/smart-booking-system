const crypto = require('crypto');
const axios = require('axios');
const { momo, requireEnv } = require('../config/env');

const sign = (raw) => crypto.createHmac('sha256', momo.secretKey).update(raw).digest('hex');

/** So sánh chữ ký an toàn (chống timing attack) */
const safeEqual = (a, b) => {
  const bufA = Buffer.from(String(a || ''));
  const bufB = Buffer.from(String(b || ''));
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
};

const checkConfig = () =>
  requireEnv(['MOMO_PARTNER_CODE', 'MOMO_ACCESS_KEY', 'MOMO_SECRET_KEY']);

/**
 * Tạo link thanh toán MoMo
 * @param {string} orderId   - mã đơn (duy nhất, nên dùng chính mã booking)
 * @param {number} amount    - số tiền VNĐ (1.000 – 50.000.000)
 * @param {string} orderInfo - mô tả đơn
 * @param {string} extraData - chuỗi base64 tuỳ ý, MoMo trả lại nguyên vẹn ở IPN
 */
const createMomoPayment = async (orderId, amount, orderInfo, extraData = '') => {
  checkConfig();
  const { partnerCode, accessKey, redirectUrl, ipnUrl, endpoint } = momo;
  const requestId = `${orderId}_${Date.now()}`;
  const requestType = 'captureWallet';

  const rawSignature =
    `accessKey=${accessKey}&amount=${amount}&extraData=${extraData}&ipnUrl=${ipnUrl}` +
    `&orderId=${orderId}&orderInfo=${orderInfo}&partnerCode=${partnerCode}` +
    `&redirectUrl=${redirectUrl}&requestId=${requestId}&requestType=${requestType}`;

  const requestBody = {
    partnerCode,
    partnerName: 'Smart Booking',
    storeId: 'SmartBookingStore',
    requestId,
    amount: Number(amount),
    orderId,
    orderInfo,
    redirectUrl,
    ipnUrl,
    requestType,
    extraData,
    signature: sign(rawSignature),
    lang: 'vi',
  };

  if (momo.mock) {
    // Cổng giả lập: không gọi MoMo, trả link tới trang thanh toán giả trên chính server mình
    return require('./momoMock').createPayment(requestBody);
  }

  try {
    const response = await axios.post(endpoint, requestBody, { timeout: 30000 });
    return response.data;
  } catch (error) {
    if (error.response) {
      console.error('Lỗi phản hồi từ MoMo:', error.response.data);
      throw new Error(error.response.data.message || JSON.stringify(error.response.data));
    }
    throw error;
  }
};

/**
 * Chuỗi ký của IPN / redirect do MoMo gửi về.
 * Thứ tự field KHÁC với lúc tạo link — phải đúng a→z như dưới.
 */
const buildResultRawSignature = (data) =>
  `accessKey=${momo.accessKey}&amount=${data.amount}&extraData=${data.extraData ?? ''}` +
  `&message=${data.message}&orderId=${data.orderId}&orderInfo=${data.orderInfo}` +
  `&orderType=${data.orderType}&partnerCode=${data.partnerCode}&payType=${data.payType}` +
  `&requestId=${data.requestId}&responseTime=${data.responseTime}` +
  `&resultCode=${data.resultCode}&transId=${data.transId}`;

/** Ký kết quả thanh toán (chỉ cổng giả lập dùng — ngoài thực tế MoMo ký) */
const signMomoResult = (data) => sign(buildResultRawSignature(data));

const verifyMomoSignature = (data) => {
  if (!data || !data.signature) return false;
  return safeEqual(sign(buildResultRawSignature(data)), data.signature);
};

/**
 * Hỏi MoMo trạng thái thật của đơn (dùng khi IPN không về được, ví dụ chạy localhost)
 * resultCode = 0 nghĩa là đã thanh toán thành công.
 */
const queryMomoTransaction = async (orderId) => {
  checkConfig();
  const { partnerCode, accessKey, queryEndpoint } = momo;
  if (momo.mock) return require('./momoMock').queryPayment(orderId);
  const requestId = `${orderId}_q${Date.now()}`;
  const rawSignature =
    `accessKey=${accessKey}&orderId=${orderId}&partnerCode=${partnerCode}&requestId=${requestId}`;

  const response = await axios.post(
    queryEndpoint,
    { partnerCode, requestId, orderId, signature: sign(rawSignature), lang: 'vi' },
    { timeout: 30000 }
  );
  return response.data;
};

/** extraData: object <-> base64 */
const encodeExtraData = (obj) => Buffer.from(JSON.stringify(obj), 'utf8').toString('base64');
const decodeExtraData = (str) => {
  try {
    return str ? JSON.parse(Buffer.from(str, 'base64').toString('utf8')) : {};
  } catch {
    return {};
  }
};

module.exports = {
  createMomoPayment,
  verifyMomoSignature,
  signMomoResult,
  queryMomoTransaction,
  encodeExtraData,
  decodeExtraData,
};
