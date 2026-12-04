const path = require('path');
const express = require('express');
const cors = require('cors');
const { PORT, momo } = require('./src/config/env');

const app = express();

// ---- Middleware ----
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// ---- API Routes của Chiến (feature/payment) ----
if (momo.mock) {
  app.use('/api/payment/mock-momo', require('./src/routes/mockMomoRoutes'));
}
app.use('/api/payment', require('./src/routes/paymentRoutes'));
app.use('/api/ticket',  require('./src/routes/ticketRoutes'));
app.use('/api/qr',      require('./src/routes/qrRoutes'));
app.use('/api/checkin', require('./src/routes/checkinRoutes'));
app.use('/api/admin',   require('./src/routes/adminRoutes'));

// ---- GET /api/slots?venueId&date ----
// TODO(Core Booking – Hiếu): thay bằng query MongoDB thật
// Hiện trả mock để frontend chạy được khi Hiếu chưa push
app.get('/api/slots', (req, res) => {
  const { venueId, date } = req.query;
  if (!venueId || !date) {
    return res.status(400).json({ error: 'Thiếu venueId hoặc date' });
  }
  res.json({
    venueId,
    date,
    slots: [
      { start: '06:00', end: '07:00', status: 'available' },
      { start: '07:00', end: '08:00', status: 'available' },
      { start: '08:00', end: '09:00', status: 'booked' },
      { start: '09:00', end: '10:00', status: 'booked' },
      { start: '10:00', end: '11:00', status: 'available' },
      { start: '11:00', end: '12:00', status: 'available' },
      { start: '13:00', end: '14:00', status: 'available' },
      { start: '14:00', end: '15:00', status: 'booked' },
      { start: '15:00', end: '16:00', status: 'available' },
      { start: '16:00', end: '17:00', status: 'available' },
      { start: '17:00', end: '18:00', status: 'booked' },
      { start: '18:00', end: '19:00', status: 'available' },
      { start: '19:00', end: '20:00', status: 'available' },
      { start: '20:00', end: '21:00', status: 'maintenance' },
      { start: '21:00', end: '22:00', status: 'maintenance' },
    ],
  });
});

// ---- POST /api/bookings ----
// TODO(Core Booking – Hiếu): implement thật với model Booking + kiểm tra trùng lịch + Redis
// Stub tạm để frontend không văng lỗi khi Hiếu chưa xong
app.post('/api/bookings', (req, res) => {
  const { venue, date, slots, customer } = req.body || {};
  if (!venue || !date || !slots || !customer) {
    return res.status(400).json({ error: 'Thiếu thông tin đặt lịch' });
  }
  const bookingId = 'BK-' + Date.now().toString(36).toUpperCase();
  const bookingCode = 'SB-' + Math.random().toString(36).toUpperCase().slice(2, 8);
  res.status(201).json({
    success: true,
    bookingId,
    bookingCode,
    message: 'Đặt lịch thành công! (stub — chờ Core Booking)',
    data: { bookingId, bookingCode, venue, date, slots, customer, createdAt: new Date().toISOString() },
  });
});

// ---- Health check ----
app.get('/api/health', (req, res) =>
  res.json({ status: 'ok', time: new Date().toISOString(), service: 'Smart Booking System' })
);

// ---- Serve static files (Sơn's HTML pages + admin-stats.html của Chiến) ----
app.use(express.static(path.join(__dirname, 'public')));

// ---- 404 cho API không tồn tại ----
app.use('/api', (req, res) => res.status(404).json({ error: 'API endpoint không tồn tại' }));

// ---- Fallback: SPA – trả index.html cho tất cả non-API routes ----
app.use((req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// ---- Start server ----
if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`\n🚀 Smart Booking System đang chạy tại: http://localhost:${PORT}`);
    console.log(`📅 Calendar:     http://localhost:${PORT}/index.html`);
    console.log(`💳 Checkout:     http://localhost:${PORT}/checkout.html`);
    console.log(`🔐 Admin Login:  http://localhost:${PORT}/admin-login.html`);
    console.log(`📊 Admin Stats:  http://localhost:${PORT}/admin-stats.html`);
    console.log(`🛡️  Admin Scan:   http://localhost:${PORT}/admin-scan.html`);
    console.log(`❤️  Health API:   http://localhost:${PORT}/api/health`);
    console.log(momo.mock
      ? '⚠️  MoMo: chế độ GIẢ LẬP (MOMO_MOCK=true)\n'
      : `💜 MoMo IPN URL: ${momo.ipnUrl}\n`);
  });
}

module.exports = app;
