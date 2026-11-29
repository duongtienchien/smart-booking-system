/**
 * Test toàn luồng KHÔNG gọi MoMo/Gmail thật (giả lập axios + nodemailer).
 * Chạy: npm test
 */
process.env.TICKET_SECRET = 'test-secret';
process.env.EMAIL_USER = 'test@example.com';
process.env.EMAIL_PASS = 'x';
process.env.MOMO_PARTNER_CODE = 'MOMO5RGX20191128';
process.env.MOMO_ACCESS_KEY = 'M8brj9K6E22vXoDB';
process.env.MOMO_SECRET_KEY = 'nqQiVSgDMy809JoPF6OzP5OdPdBPsoGQ';
process.env.NODE_ENV = 'test';
process.env.MOMO_MOCK = 'false';

const assert = require('assert');
const crypto = require('crypto');
const axios = require('axios');
const nodemailer = require('nodemailer');

// ---- Giả lập ----
const sentMails = [];
nodemailer.createTransport = () => ({ sendMail: async (m) => { sentMails.push(m); return { messageId: 'x' }; } });
let lastCreateBody = null;
axios.post = async (url, body) => {
  if (url.endsWith('/create')) {
    lastCreateBody = body;
    return { data: { resultCode: 0, payUrl: 'https://test-payment.momo.vn/pay/x', qrCodeUrl: 'momo://x' } };
  }
  if (url.endsWith('/query')) return { data: { resultCode: 1000, orderId: body.orderId } };
  throw new Error('unexpected url ' + url);
};

const app = require('../server');
const { verifyTicket, signTicket } = require('../src/services/qrService');

const signIpn = (d) => {
  const raw = `accessKey=${process.env.MOMO_ACCESS_KEY}&amount=${d.amount}&extraData=${d.extraData}&message=${d.message}&orderId=${d.orderId}&orderInfo=${d.orderInfo}&orderType=${d.orderType}&partnerCode=${d.partnerCode}&payType=${d.payType}&requestId=${d.requestId}&responseTime=${d.responseTime}&resultCode=${d.resultCode}&transId=${d.transId}`;
  return crypto.createHmac('sha256', process.env.MOMO_SECRET_KEY).update(raw).digest('hex');
};

(async () => {
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, body) => {
    const r = await fetch(base + path, {
      method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body),
    });
    const text = await r.text();
    let json; try { json = JSON.parse(text); } catch { json = text; }
    return { status: r.status, body: json };
  };
  const ok = (name) => console.log('✅', name);

  try {
    // 1. Tạo link
    let r = await call('POST', '/api/payment/create-momo', { email: 'bad', amount: 80000 });
    assert.equal(r.status, 400); ok('create-momo từ chối email sai');
    r = await call('POST', '/api/payment/create-momo', { email: 'a@b.com', amount: 50 });
    assert.equal(r.status, 400); ok('create-momo từ chối số tiền < 1000');
    r = await call('POST', '/api/payment/create-momo', {
      email: 'khach@gmail.com', customerName: '<b>Hiếu</b>', itemName: 'Sân cầu lông 1', amount: 80000,
    });
    assert.equal(r.status, 200); assert.ok(r.body.payUrl);
    const orderId = r.body.orderId;
    ok(`create-momo tạo đơn ${orderId}`);

    // 2. IPN sai chữ ký
    const ipn = {
      partnerCode: lastCreateBody.partnerCode, orderId, requestId: lastCreateBody.requestId,
      amount: 80000, orderInfo: lastCreateBody.orderInfo, orderType: 'momo_wallet', transId: 123456,
      resultCode: 0, message: 'Thành công.', payType: 'qr', responseTime: Date.now(),
      extraData: lastCreateBody.extraData,
    };
    r = await call('POST', '/api/payment/momo-ipn', { ...ipn, signature: 'deadbeef' });
    assert.equal(r.status, 400); ok('IPN sai chữ ký bị từ chối');

    // 3. IPN sai số tiền (chữ ký đúng) → không PAID
    const wrongAmt = { ...ipn, amount: 1000 };
    r = await call('POST', '/api/payment/momo-ipn', { ...wrongAmt, signature: signIpn(wrongAmt) });
    assert.equal(r.status, 204);
    r = await call('GET', `/api/payment/status/${orderId}`);
    assert.equal(r.body.status, 'PENDING'); ok('IPN sai số tiền không được tính là đã trả');

    // 4. IPN hợp lệ, gửi 2 lần → chỉ 1 mail
    const signed = { ...ipn, signature: signIpn(ipn) };
    await Promise.all([call('POST', '/api/payment/momo-ipn', signed), call('POST', '/api/payment/momo-ipn', signed)]);
    r = await call('GET', `/api/payment/status/${orderId}`);
    assert.equal(r.body.status, 'PAID'); assert.equal(r.body.emailSent, true);
    assert.equal(sentMails.length, 1); ok('IPN hợp lệ → PAID, gửi đúng 1 mail dù IPN về 2 lần');
    assert.ok(!sentMails[0].html.includes('<b>Hiếu</b>')); ok('Tên khách được escape trong mail');

    // 5. Trang return
    const ret = new URLSearchParams({ ...signed }).toString();
    r = await call('GET', `/api/payment/momo-return?${ret}`);
    assert.ok(String(r.body).includes('thành công')); ok('momo-return hiển thị thành công');
    r = await call('GET', `/api/payment/momo-return?${new URLSearchParams({ ...ipn, signature: 'x' })}`);
    assert.ok(String(r.body).includes('không hợp lệ')); ok('momo-return giả mạo (resultCode=0, sai chữ ký) bị chặn');

    // 6. QR + check-in
    r = await call('GET', `/api/qr/${orderId}`);
    assert.ok(r.body.qrCode.startsWith('data:image/png;base64,')); ok('GET /api/qr trả ảnh QR');
    const token = signTicket(orderId);
    assert.equal(verifyTicket(token).code, orderId);

    r = await call('POST', '/api/checkin', { token: JSON.stringify({ bookingId: orderId, status: 'PAID' }) });
    assert.equal(r.body.result, 'INVALID'); ok('QR tự chế kiểu cũ bị từ chối');
    r = await call('POST', '/api/checkin', { token: token.slice(0, -2) + 'xx' });
    assert.equal(r.body.result, 'INVALID'); ok('QR bị sửa chữ ký bị từ chối');
    r = await call('POST', '/api/checkin', { token });
    assert.equal(r.body.result, 'OK'); ok('Check-in lần 1 thành công');
    r = await call('POST', '/api/checkin', { token });
    assert.equal(r.body.result, 'ALREADY_USED'); ok('Check-in lần 2 báo vé đã dùng');

    // 7. Đơn chưa trả tiền không check-in được
    r = await call('POST', '/api/payment/create-momo', { email: 'k2@gmail.com', amount: 120000 });
    r = await call('POST', '/api/checkin', { token: signTicket(r.body.orderId) });
    assert.equal(r.body.result, 'NOT_PAID'); ok('Đơn chưa thanh toán không check-in được');

    // 8. Resend
    r = await call('POST', `/api/ticket/resend/${orderId}`);
    assert.equal(r.status, 200); assert.equal(sentMails.length, 2); ok('Gửi lại vé hoạt động');

    console.log('\n🎉 Tất cả test đều qua');
  } catch (e) {
    console.error('❌ FAIL:', e);
    process.exitCode = 1;
  } finally {
    server.close();
  }
})();
