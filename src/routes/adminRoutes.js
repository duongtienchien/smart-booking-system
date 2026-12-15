/**
 * API cho trang Admin / Thống kê.
 * POST /api/admin/login là route duy nhất không cần token; mọi route bên dưới đều qua requireAdmin.
 */
const crypto = require('crypto');
const express = require('express');
const router = express.Router();
const { listOrders, createOrder, deleteDemoOrders } = require('../store/orderStore');
const { buildStats } = require('../services/statsService');
const { NODE_ENV, admin } = require('../config/env');
const { signAdminToken, requireAdmin } = require('../middleware/requireAdmin');

// So sánh chuỗi không lộ thời gian (băm về cùng độ dài rồi timingSafeEqual)
const safeEqual = (a, b) => {
  const h = (x) => crypto.createHash('sha256').update(String(x)).digest();
  return crypto.timingSafeEqual(h(a), h(b));
};

// Chống dò mật khẩu: sai 5 lần thì khoá IP đó 15 phút (lưu RAM, đủ cho đồ án)
const MAX_FAILS = 5;
const LOCK_MS = 15 * 60 * 1000;
const fails = new Map(); // ip -> { count, lockedUntil }

/** POST /api/admin/login   Body: { username, password } → { token } */
router.post('/login', (req, res) => {
  const ip = req.ip;
  const rec = fails.get(ip);
  if (rec && rec.lockedUntil > Date.now()) {
    const min = Math.ceil((rec.lockedUntil - Date.now()) / 60000);
    return res.status(429).json({ success: false, message: `Sai quá nhiều lần, thử lại sau ${min} phút` });
  }

  const { username, password } = req.body || {};
  if (!admin.password) {
    return res.status(500).json({ success: false, message: 'Chưa cấu hình ADMIN_PASSWORD trong .env' });
  }
  // so cả hai rồi mới kết luận, để sai tên hay sai mật khẩu đều tốn thời gian như nhau
  const userOk = safeEqual(username || '', admin.username);
  const passOk = safeEqual(password || '', admin.password);
  const ok = userOk && passOk;
  if (!ok) {
    // hết thời gian khoá thì đếm lại từ đầu
    const expiredLock = rec && rec.lockedUntil && rec.lockedUntil <= Date.now();
    const count = (expiredLock ? 0 : rec?.count || 0) + 1;
    fails.set(ip, { count, lockedUntil: count >= MAX_FAILS ? Date.now() + LOCK_MS : 0 });
    return res.status(401).json({ success: false, message: 'Tên đăng nhập hoặc mật khẩu không đúng' });
  }

  fails.delete(ip);
  res.json({ success: true, token: signAdminToken(admin.username), role: 'admin', expiresIn: admin.tokenTtl });
});

// Từ đây trở xuống: bắt buộc đăng nhập
router.use(requireAdmin);

/** GET /api/admin/me — kiểm tra token còn hạn */
router.get('/me', (req, res) => res.json({ success: true, username: req.admin.username }));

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
 * Chỉ chạy ở dev. Đơn mẫu có `demo: true`, bấm lại thì xoá bộ mẫu cũ rồi tạo lại (không đụng đơn thật).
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
  deleteDemoOrders();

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
