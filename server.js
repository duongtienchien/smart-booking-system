const express = require('express');
const path = require('path');
const app = express();

// ---- Middleware ----
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// ---- CORS (dev convenience) ----
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  if(req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

// ---- Serve static files from public/ ----
app.use(express.static(path.join(__dirname, 'public')));

// ---- API Routes ----
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString(), service: 'Smart Booking System' });
});

// GET /api/slots?venueId&date
// TODO(Core Booking – Hiếu): thay bằng query MongoDB thật
// Hiện tại trả mock để frontend không bị lỗi khi Hiếu chưa push
app.get('/api/slots', (req, res) => {
  const { venueId, date } = req.query;
  if(!venueId || !date) {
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
    ]
  });
});

// POST /api/bookings  — TODO(Core Booking – Hiếu): implement thật
// POST /api/payment/* — handled by feature/payment (Chiến)
// POST /api/checkin   — handled by feature/payment (Chiến)
// GET  /api/admin/*   — handled by feature/payment (Chiến)

// ---- Serve admin-login.html at /admin-login ----
app.get('/admin-login', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'admin-login.html'));
});

// ---- Fallback: serve index.html for all non-API routes ----
app.use((req, res) => {
  if(req.path.startsWith('/api/')) {
    return res.status(404).json({ error: 'API endpoint không tồn tại' });
  }
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// ---- Start server ----
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`\n🚀 Smart Booking System đang chạy tại: http://localhost:${PORT}`);
  console.log(`📅 Calendar:     http://localhost:${PORT}/index.html`);
  console.log(`💳 Checkout:     http://localhost:${PORT}/checkout.html`);
  console.log(`🔐 Admin Login:  http://localhost:${PORT}/admin-login.html`);
  console.log(`📊 Admin Stats:  http://localhost:${PORT}/admin-stats.html`);
  console.log(`🛡️  Admin Scan:   http://localhost:${PORT}/admin-scan.html`);
  console.log(`❤️  Health API:   http://localhost:${PORT}/api/health\n`);
});
