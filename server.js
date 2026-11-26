const path = require('path');
const express = require('express');
const cors = require('cors');
const { PORT, momo } = require('./src/config/env');

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Routes
if (momo.mock) {
  app.use('/api/payment/mock-momo', require('./src/routes/mockMomoRoutes'));
}
app.use('/api/payment', require('./src/routes/paymentRoutes'));
app.use('/api/ticket', require('./src/routes/ticketRoutes'));
app.use('/api/qr', require('./src/routes/qrRoutes'));
app.use('/api/checkin', require('./src/routes/checkinRoutes'));
app.use('/api/admin', require('./src/routes/adminRoutes'));

// Trang giao diện tĩnh (trang Admin thống kê: /admin-stats.html)
app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/health', (req, res) => res.json({ status: 'ok', time: new Date().toISOString() }));

app.use('/api', (req, res) => res.status(404).json({ error: 'API endpoint không tồn tại' }));

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Server đang chạy tại http://localhost:${PORT}`);
    console.log(momo.mock
      ? '⚠️  MoMo: chế độ GIẢ LẬP (MOMO_MOCK=true) — không gọi MoMo thật'
      : `MoMo IPN URL: ${momo.ipnUrl}`);
  });
}

module.exports = app;
