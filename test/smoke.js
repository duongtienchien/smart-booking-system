/**
 * Test toàn luồng KHÔNG gọi MoMo/Gmail thật (giả lập axios + nodemailer).
 * Chạy: npm test
 */
const { seedVenues, makeClient } = require('./helpers');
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
  const db = seedVenues();
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const { call, book, login } = makeClient(base);
  const ok = (name) => console.log('✅', name);
  const bookingStatus = (code) =>
    [...new Set(db.prepare('SELECT status FROM bookings WHERE booking_code = ?').all(code).map((r) => r.status))].join(',');

  try {
    // 1. Tạo link thanh toán — số tiền lấy từ DB
    let r = await call('POST', '/api/payment/create-momo', { email: 'a@b.com', amount: 80000 });
    assert.equal(r.status, 400); ok('create-momo thiếu bookingId bị từ chối');
    r = await call('POST', '/api/payment/create-momo', { bookingId: 'SB-KHONG-TON-TAI' });
    assert.equal(r.status, 404); ok('create-momo với mã đặt sân không tồn tại → 404');

    const orderId = await book({ hours: ['08:00', '09:00'], name: '<b>Hiếu</b>' }); // 2 slot × 80.000
    r = await call('POST', '/api/payment/create-momo', { bookingId: orderId, amount: 1000 });
    assert.equal(r.status, 200); assert.ok(r.body.payUrl);
    assert.equal(r.body.amount, 160000); assert.equal(lastCreateBody.amount, 160000);
    ok('create-momo tính tiền từ DB (160.000đ), bỏ qua số tiền giả 1.000đ client gửi');
    r = await call('POST', '/api/payment/create-momo', { bookingId: orderId });
    assert.equal(r.status, 409); ok('Không tạo thanh toán 2 lần cho cùng một đơn');

    r = await call('POST', '/api/bookings', {
      venue: { id: 'san-cau-long' }, date: require('./helpers').tomorrow(),
      slots: [{ start: '09:00', end: '10:00' }], customer: { name: 'B', phone: '0912345678' },
    });
    assert.equal(r.status, 409); ok('Slot đang chờ thanh toán không đặt trùng được');

    // 2. IPN sai chữ ký
    const ipn = {
      partnerCode: lastCreateBody.partnerCode, orderId, requestId: lastCreateBody.requestId,
      amount: 160000, orderInfo: lastCreateBody.orderInfo, orderType: 'momo_wallet', transId: 123456,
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

    // 4. IPN hợp lệ, gửi 2 lần → chỉ 1 mail; booking chuyển PAID
    const signed = { ...ipn, signature: signIpn(ipn) };
    await Promise.all([call('POST', '/api/payment/momo-ipn', signed), call('POST', '/api/payment/momo-ipn', signed)]);
    r = await call('GET', `/api/payment/status/${orderId}`);
    assert.equal(r.body.status, 'PAID'); assert.equal(r.body.emailSent, true);
    assert.equal(sentMails.length, 1); ok('IPN hợp lệ → PAID, gửi đúng 1 mail dù IPN về 2 lần');
    assert.equal(bookingStatus(orderId), 'PAID'); ok('Bảng bookings: cả 2 slot chuyển PAID');
    assert.ok(!sentMails[0].html.includes('<b>Hiếu</b>')); ok('Tên khách được escape trong mail');

    // 5. Trang return
    r = await call('GET', `/api/payment/momo-return?${new URLSearchParams({ ...signed })}`);
    assert.ok(String(r.body).includes('thành công')); ok('momo-return hiển thị thành công');
    r = await call('GET', `/api/payment/momo-return?${new URLSearchParams({ ...ipn, signature: 'x' })}`);
    assert.ok(String(r.body).includes('không hợp lệ')); ok('momo-return giả mạo (resultCode=0, sai chữ ký) bị chặn');

    // 6. Đăng nhập admin
    const token = signTicket(orderId);
    r = await call('POST', '/api/checkin', { token });
    assert.equal(r.status, 401); ok('Check-in khi chưa đăng nhập → 401');
    r = await call('POST', '/api/checkin', { token }, { token });
    assert.equal(r.status, 401); ok('Dùng token vé QR làm token admin → bị chặn');
    r = await call('GET', '/api/admin/stats');
    assert.equal(r.status, 401); ok('Thống kê admin khi chưa đăng nhập → 401');
    r = await login('admin', 'sai-mat-khau');
    assert.equal(r.status, 401); ok('Đăng nhập sai mật khẩu → 401');
    r = await login();
    assert.equal(r.status, 200); assert.ok(r.body.token); ok('Đăng nhập đúng → nhận token');
    r = await call('GET', '/api/admin/me', null, { auth: true });
    assert.equal(r.body.username, 'admin'); ok('GET /api/admin/me nhận ra admin');

    // 7. QR + check-in (đã đăng nhập)
    r = await call('GET', `/api/qr/${orderId}`);
    assert.ok(r.body.qrCode.startsWith('data:image/png;base64,')); ok('GET /api/qr trả ảnh QR');
    r = await call('POST', '/api/checkin', { token: JSON.stringify({ bookingId: orderId, status: 'PAID' }) }, { auth: true });
    assert.equal(r.body.result, 'INVALID'); ok('QR tự chế kiểu cũ bị từ chối');
    r = await call('POST', '/api/checkin', { token: token.slice(0, -2) + 'xx' }, { auth: true });
    assert.equal(r.body.result, 'INVALID'); ok('QR bị sửa chữ ký bị từ chối');
    r = await call('POST', '/api/checkin', { token }, { auth: true });
    assert.equal(r.body.result, 'OK'); ok('Check-in lần 1 thành công');
    assert.equal(bookingStatus(orderId), 'CHECKED_IN'); ok('Bảng bookings: chuyển CHECKED_IN');
    r = await call('POST', '/api/checkin', { token }, { auth: true });
    assert.equal(r.body.result, 'ALREADY_USED'); ok('Check-in lần 2 báo vé đã dùng');

    // 8. Đơn chưa trả tiền không check-in được; thanh toán thất bại thì nhả slot
    const order2 = await book({ venueId: 'san-bong-da', hours: ['18:00'] });
    await call('POST', '/api/payment/create-momo', { bookingId: order2 });
    r = await call('POST', '/api/checkin', { token: signTicket(order2) }, { auth: true });
    assert.equal(r.body.result, 'NOT_PAID'); ok('Đơn chưa thanh toán không check-in được');
    const fail = { ...ipn, orderId: order2, amount: 200000, resultCode: 1006, message: 'Tu choi' };
    await call('POST', '/api/payment/momo-ipn', { ...fail, signature: signIpn(fail) });
    assert.equal(bookingStatus(order2), 'FAILED'); ok('Thanh toán thất bại → booking FAILED');
    await book({ venueId: 'san-bong-da', hours: ['18:00'] });
    ok('Slot vừa thất bại được nhả, người khác đặt lại được');

    // 9. Resend + debug chỉ cho admin
    r = await call('POST', `/api/ticket/resend/${orderId}`);
    assert.equal(r.status, 401); ok('Gửi lại vé khi chưa đăng nhập → 401');
    r = await call('POST', `/api/ticket/resend/${orderId}`, null, { auth: true });
    assert.equal(r.status, 200); assert.equal(sentMails.length, 2); ok('Admin gửi lại vé được');
    r = await call('GET', `/api/payment/momo-query/${orderId}`);
    assert.equal(r.status, 401); ok('API debug momo-query chỉ cho admin');

    // 10. Khoá đăng nhập sau 5 lần sai (để cuối vì khoá luôn IP của test)
    for (let i = 0; i < 5; i++) await login('admin', 'sai');
    r = await login();
    assert.equal(r.status, 429); ok('Sai 5 lần → khoá đăng nhập, kể cả mật khẩu đúng');

    console.log('\n🎉 Tất cả test đều qua');
  } catch (e) {
    console.error('❌ FAIL:', e);
    process.exitCode = 1;
  } finally {
    server.close();
  }
})();
