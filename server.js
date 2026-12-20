const path = require('path');
const express = require('express');
const cors = require('cors');
const { PORT, momo } = require('./src/config/env');
const bookingStore = require('./src/store/bookingStore');
const app = express();

// ---- Middleware ----
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// ================================================
// PAYMENT - CHIEN
// ================================================

if (momo.mock) {
    app.use(
        '/api/payment/mock-momo',
        require('./src/routes/mockMomoRoutes')
    );
}

app.use('/api/payment', require('./src/routes/paymentRoutes'));
app.use('/api/ticket', require('./src/routes/ticketRoutes'));
app.use('/api/qr', require('./src/routes/qrRoutes'));
app.use('/api/checkin', require('./src/routes/checkinRoutes'));
app.use('/api/admin', require('./src/routes/adminRoutes'));

// ================================================
// CORE BOOKING - HIEU
// ================================================

// GET /api/slots
app.use('/api/slots', require('./src/routes/slotRoutes'));

// POST /api/bookings
app.use('/api/bookings', require('./src/routes/bookingRoutes'));

// ================================================
// HEALTH CHECK
// ================================================

app.get('/api/health', (req, res) => {
    res.json({
        status: 'ok',
        time: new Date().toISOString(),
        service: 'Smart Booking System'
    });
});

// ================================================
// FRONTEND - SON
// ================================================

app.use(express.static(path.join(__dirname, 'public')));

// API khong ton tai
app.use('/api', (req, res) => {
    res.status(404).json({
        error: 'API endpoint không tồn tại'
    });
});

// Fallback SPA
app.use((req, res) => {
    res.sendFile(
        path.join(__dirname, 'public', 'index.html')
    );
});

// ================================================
// START SERVER
// ================================================

if (require.main === module) {
        // Don cac lich da het han khi khoi dong
    bookingStore.expireBookings();

    // Tu dong kiem tra het han moi 5 giay
    setInterval(() => {
        try {

            const result = bookingStore.expireBookings();

            if (result.changes > 0) {
                console.log(
                    `[Booking] Da giai phong ${result.changes} slot het han`
                );
            }

        } catch (error) {
            console.error('[Expiry]', error.message);
        }
    }, 5000).unref();

    app.listen(PORT, () => {

        console.log('\n==========================================');
        console.log('     SMART BOOKING SYSTEM');
        console.log('==========================================');

        console.log(`🚀 Server:       http://localhost:${PORT}`);
        console.log(`📅 Calendar:     http://localhost:${PORT}/index.html`);
        console.log(`💳 Checkout:     http://localhost:${PORT}/checkout.html`);
        console.log(`🔐 Admin Login:  http://localhost:${PORT}/admin-login.html`);
        console.log(`📊 Admin Stats:  http://localhost:${PORT}/admin-stats.html`);
        console.log(`🛡️ Admin Scan:   http://localhost:${PORT}/admin-scan.html`);
        console.log(`❤️ Health API:   http://localhost:${PORT}/api/health`);

        console.log('\n--- Core Booking - Hieu ---');

        console.log('✅ SQLite Database');
        console.log('✅ GET /api/slots');
        console.log('✅ POST /api/bookings');

        console.log('\n--- Payment ---');

        console.log(
            momo.mock
                ? '⚠️ MoMo: chế độ GIẢ LẬP (MOMO_MOCK=true)'
                : `💜 MoMo IPN URL: ${momo.ipnUrl}`
        );

        console.log('==========================================\n');
    });
}

module.exports = app;