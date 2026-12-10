/**
 * Xác thực admin bằng JWT.
 *  - signAdminToken(): gọi khi đăng nhập đúng
 *  - requireAdmin:     middleware chặn route admin, đọc header "Authorization: Bearer <token>"
 */
const jwt = require('jsonwebtoken');
const { admin } = require('../config/env');

const getSecret = () => {
  if (!admin.jwtSecret) throw new Error('Thiếu ADMIN_JWT_SECRET trong .env');
  return admin.jwtSecret;
};

const signAdminToken = (username) =>
  jwt.sign({ sub: username, role: 'admin', typ: 'admin' }, getSecret(), { expiresIn: admin.tokenTtl });

const requireAdmin = (req, res, next) => {
  const [scheme, token] = String(req.headers.authorization || '').split(' ');
  if (scheme !== 'Bearer' || !token) {
    return res.status(401).json({ success: false, message: 'Cần đăng nhập admin' });
  }
  try {
    const payload = jwt.verify(token, getSecret());
    // typ = 'admin' để chặn dùng nhầm loại token khác (vd. token vé QR)
    if (payload.typ !== 'admin') throw new Error('wrong type');
    req.admin = { username: payload.sub };
    next();
  } catch (err) {
    const expired = err.name === 'TokenExpiredError';
    res.status(401).json({
      success: false,
      message: expired ? 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại' : 'Token không hợp lệ',
    });
  }
};

module.exports = { signAdminToken, requireAdmin };
