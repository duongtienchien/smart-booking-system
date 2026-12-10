const path = require('path');
// Luôn đọc .env ở thư mục gốc dự án, dù file được require từ đâu
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });

const PORT = Number(process.env.PORT) || 3000;
const BASE_URL = process.env.BASE_URL || `http://localhost:${PORT}`;

const momo = {
  // true = không gọi MoMo thật, dùng cổng thanh toán giả lập (để demo khi sandbox MoMo bị chặn)
  mock: String(process.env.MOMO_MOCK).toLowerCase() === 'true',
  partnerCode: process.env.MOMO_PARTNER_CODE,
  accessKey: process.env.MOMO_ACCESS_KEY,
  secretKey: process.env.MOMO_SECRET_KEY,
  endpoint: process.env.MOMO_ENDPOINT || 'https://test-payment.momo.vn/v2/gateway/api/create',
  queryEndpoint: process.env.MOMO_QUERY_ENDPOINT || 'https://test-payment.momo.vn/v2/gateway/api/query',
  redirectUrl: process.env.MOMO_REDIRECT_URL || `${BASE_URL}/api/payment/momo-return`,
  // MoMo phải gọi được URL này từ Internet → khi test local dùng ngrok
  ipnUrl: process.env.MOMO_IPN_URL || `${BASE_URL}/api/payment/momo-ipn`,
};

/** Báo lỗi rõ ràng nếu thiếu biến môi trường bắt buộc */
function requireEnv(names) {
  const missing = names.filter((n) => !process.env[n]);
  if (missing.length) {
    throw new Error(`Thiếu biến môi trường trong .env: ${missing.join(', ')}`);
  }
}

const NODE_ENV = process.env.NODE_ENV || 'development';

// Tài khoản admin (một tài khoản, đặt trong .env)
const admin = {
  username: process.env.ADMIN_USERNAME || 'admin',
  password: process.env.ADMIN_PASSWORD || (NODE_ENV === 'production' ? '' : 'admin123'),
  // Bí mật riêng để ký token đăng nhập — KHÁC TICKET_SECRET để vé QR không dùng làm token admin được
  jwtSecret: process.env.ADMIN_JWT_SECRET || (NODE_ENV === 'production' ? '' : 'dev-admin-secret-doi-trong-env'),
  tokenTtl: process.env.ADMIN_TOKEN_TTL || '8h',
};

module.exports = {
  PORT,
  BASE_URL,
  NODE_ENV,
  momo,
  admin,
  requireEnv,
};
