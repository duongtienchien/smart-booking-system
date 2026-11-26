/**
 * API cho trang Admin / Thống kê.
 * TODO: thêm middleware xác thực admin (JWT) trước khi deploy — hiện ai cũng gọi được.
 */
const express = require('express');
const router = express.Router();
const { listOrders, createOrder } = require('../store/orderStore');
const { buildStats } = require('../services/statsService');
const { NODE_ENV } = require('../config/env');

/** GET /api/admin/stats?days=7   (7 | 14 | 30) */
router.get('/stats', (req, res) => {
  const days = [7, 14, 30].includes(Number(req.query.days)) ? Number(req.query.days) : 7;
  res.json({ success: true, ...buildStats(listOrders(), days) });
});

/** GET /api/admin/orders?status=PAID&q=sb123&limit=50 — mới nhất trước */
router.get('/orders', (req, res) => {
  const { status, q } = req.query;
  const limit = Math.min(Number(req.query.limit) || 50, 200);
  const keyword = String(q || '').trim().toLowerCase();

  let list = listOrders();
  if (status) list = list.filter((o) => o.status === status);
  if (keyword) {
    list = list.filter((o) =>
      [o.orderId, o.email, o.customerName, o.itemName].some((v) => String(v || '').toLowerCase().includes(keyword)));
  }
  list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

  res.json({
    success: true,
    total: list.length,
    orders: list.slice(0, limit).map(({ ticketToken, emailError, ...o }) => o), // không lộ token vé
  });
});

/**
 * POST /api/admin/demo-data — tạo ~80 đơn mẫu trong 30 ngày qua để trang thống kê có số liệu.
 * Chỉ chạy ở dev. Đơn mẫu có `demo: true`. Restart server là mất (kho đơn đang lưu RAM).
 */
router.post('/demo-data', (req, res) => {
  if (NODE_ENV === 'production') return res.status(404).end();
  const venues = [
    { name: 'Sân cầu lông 1', price: 80000 },
    { name: 'Sân cầu lông 2', price: 80000 },
    { name: 'Sân bóng đá mini', price: 200000 },
    { name: 'Sân bóng rổ', price: 120000 },
    { name: 'Phòng họp A', price: 150000 },
  ];
  const names = ['Nguyễn Văn An', 'Trần Thị Bình', 'Lê Minh Châu', 'Phạm Quốc Dũng', 'Hoàng Gia Hân', 'Vũ Đức Huy'];
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const now = Date.now();
  const count = 80;

  for (let i = 0; i < count; i++) {
    const v = pick(venues);
    const hours = 1 + Math.floor(Math.random() * 3);
    const created = new Date(now - Math.random() * 30 * 86400000);
    const r = Math.random();
    const status = r < 0.5 ? 'CHECKED_IN' : r < 0.78 ? 'PAID' : r < 0.9 ? 'FAILED' : 'PENDING';
    const paidAt = ['PAID', 'CHECKED_IN'].includes(status)
      ? new Date(created.getTime() + 2 * 60000).toISOString() : undefined;
    createOrder({
      orderId: `DEMO${created.getTime().toString().slice(-7)}${i}`,
      email: `khach${i}@example.com`,
      customerName: pick(names),
      itemName: v.name,
      amount: v.price * hours,
      createdAt: created.toISOString(),
      status,
      paidAt,
      checkedInAt: status === 'CHECKED_IN' ? new Date(created.getTime() + 3600000).toISOString() : undefined,
      emailSent: Boolean(paidAt),
      demo: true,
    });
  }
  res.json({ success: true, message: `Đã tạo ${count} đơn mẫu` });
});

module.exports = router;
