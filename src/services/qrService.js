const QRCode = require('qrcode');
const jwt = require('jsonwebtoken');
const { requireEnv } = require('../config/env');

const getSecret = () => {
  requireEnv(['TICKET_SECRET']);
  return process.env.TICKET_SECRET;
};

/**
 * Tạo mã QR dạng Base64 Data URL
 * @param {string|object} data - Dữ liệu cần mã hóa vào QR
 */
const generateQRCode = async (data) => {
  try {
    const textData = typeof data === 'object' ? JSON.stringify(data) : data;
    return await QRCode.toDataURL(textData, { errorCorrectionLevel: 'M', width: 300 });
  } catch (err) {
    console.error('Lỗi khi tạo mã QR:', err);
    throw err;
  }
};

/**
 * Ký vé: trả về chuỗi JWT chứa mã vé. Ai sửa nội dung QR → verify sẽ fail.
 * @param {string} code - mã vé / mã booking
 */
const signTicket = (code, expiresIn = '30d') =>
  jwt.sign({ code, typ: 'ticket' }, getSecret(), { expiresIn });

/** Giải mã + kiểm tra chữ ký vé. Sai/hết hạn → throw lỗi. Trả về { code } */
const verifyTicket = (token) => {
  const payload = jwt.verify(String(token).trim(), getSecret());
  if (payload.typ !== 'ticket' || !payload.code) throw new Error('QR không phải vé hợp lệ');
  return { code: payload.code };
};

/** Tạo luôn ảnh QR vé đã ký */
const generateTicketQR = async (code) => {
  const token = signTicket(code);
  const qrDataUrl = await generateQRCode(token);
  return { token, qrDataUrl };
};

module.exports = { generateQRCode, signTicket, verifyTicket, generateTicketQR };
