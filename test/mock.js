/**
 * Test chế độ MOMO_MOCK=true: tạo đơn → mở trang giả → bấm thanh toán → IPN → PAID → mail → check-in.
 * Không gọi MoMo/Gmail thật.
 */
const PORT = 3999;
Object.assign(process.env, {
  MOMO_MOCK: 'true', PORT: String(PORT), BASE_URL: `http://127.0.0.1:${PORT}`,
  MOMO_REDIRECT_URL: '', MOMO_IPN_URL: '',
  TICKET_SECRET: 'test-secret', EMAIL_USER: 'test@example.com', EMAIL_PASS: 'x', NODE_ENV: 'test',
  MOMO_PARTNER_CODE: 'MOMO5RGX20191128', MOMO_ACCESS_KEY: 'M8brj9K6E22vXoDB',
  MOMO_SECRET_KEY: 'nqQiVSgDMy809JoPF6OzP5OdPdBPsoGQ',
});

const assert = require('assert');
const nodemailer = require('nodemailer');
const axios = require('axios');
const sentMails = [];
nodemailer.createTransport = () => ({ sendMail: async (m) => { sentMails.push(m); return {}; } });
axios.post = async () => { throw new Error('Chế độ giả lập không được gọi MoMo thật!'); };

const app = require('../server');
const { getOrder } = require('../src/store/orderStore');

(async () => {
  const server = app.listen(PORT);
  const base = `http://127.0.0.1:${PORT}`;
  const ok = (n) => console.log('✅', n);
  const createOrder = async () => {
    const r = await fetch(`${base}/api/payment/create-momo`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'khach@gmail.com', customerName: 'Hiếu', itemName: 'Sân cầu lông 1', amount: 80000 }),
    });
    return r.json();
  };
  const press = (orderId, action) => fetch(`${base}/api/payment/mock-momo/complete`, {
    method: 'POST', redirect: 'follow',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ orderId, action }),
  });

  try {
    // Thanh toán thành công
    let j = await createOrder();
    assert.ok(j.success && j.payUrl.includes('/mock-momo/pay')); ok('create-momo trả link trang giả lập');
    let page = await (await fetch(j.payUrl)).text();
    assert.ok(page.includes('80.000') && page.includes('GIẢ LẬP')); ok('Trang thanh toán giả hiển thị đúng số tiền');
    let ret = await (await press(j.orderId, 'pay')).text();
    assert.ok(ret.includes('thành công'), ret); ok('Bấm "Xác nhận thanh toán" → về trang thành công');
    let o = getOrder(j.orderId);
    assert.equal(o.status, 'PAID'); assert.equal(o.emailSent, true); assert.equal(sentMails.length, 1);
    ok('Đơn PAID + đã gửi mail vé (qua IPN có chữ ký)');

    const ci = await (await fetch(`${base}/api/checkin`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: o.ticketToken }),
    })).json();
    assert.equal(ci.result, 'OK'); ok('Check-in bằng vé vừa nhận thành công');

    // Huỷ
    j = await createOrder();
    ret = await (await press(j.orderId, 'cancel')).text();
    assert.ok(ret.includes('thất bại') || ret.includes('hủy'), ret);
    assert.equal(getOrder(j.orderId).status, 'FAILED'); assert.equal(sentMails.length, 1);
    ok('Bấm "Huỷ" → đơn FAILED, không gửi mail');

    // Thống kê admin phản ánh đúng 2 đơn vừa tạo
    const st = await (await fetch(`${base}/api/admin/stats?days=7`)).json();
    assert.equal(st.summary.totalOrders, 2); assert.equal(st.summary.revenue, 80000);
    assert.equal(st.byStatus.CHECKED_IN, 1); assert.equal(st.byStatus.FAILED, 1);
    const od = await (await fetch(`${base}/api/admin/orders?status=FAILED`)).json();
    assert.equal(od.total, 1); assert.ok(!('ticketToken' in od.orders[0]));
    ok('Thống kê admin: đúng doanh thu, trạng thái, không lộ token vé');
    const html = await (await fetch(`${base}/admin-stats.html`)).text();
    assert.ok(html.includes('Thống kê doanh thu')); ok('Trang /admin-stats.html phục vụ được');

    console.log('\n🎉 Chế độ giả lập hoạt động');
  } catch (e) {
    console.error('❌ FAIL:', e); process.exitCode = 1;
  } finally {
    server.close();
  }
})();
