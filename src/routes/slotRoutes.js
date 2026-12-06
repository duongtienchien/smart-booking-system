const express = require('express');
const db = require('../config/database');

const router = express.Router();

// Danh sach khung gio giong Frontend
const TIME_SLOTS = [];

for (let hour = 6; hour < 22; hour++) {

    // Nghi trua
    if (hour === 12) {
        continue;
    }

    const start = String(hour).padStart(2, '0') + ':00';
    const end = String(hour + 1).padStart(2, '0') + ':00';

    TIME_SLOTS.push({ start, end });
}

// GET /api/slots?venueId=...&date=...
router.get('/', (req, res) => {

    try {

        const { venueId, date } = req.query;

        // Kiem tra du lieu dau vao
        if (
            typeof venueId !== 'string' ||
            typeof date !== 'string' ||
            !/^\d{4}-\d{2}-\d{2}$/.test(date)
        ) {
            return res.status(400).json({
                error: 'venueId hoac date khong hop le'
            });
        }

        const parsed = new Date(date + 'T00:00:00Z');

        if (
            Number.isNaN(parsed.getTime()) ||
            parsed.toISOString().slice(0, 10) !== date
        ) {
            return res.status(400).json({
                error: 'Ngay khong hop le'
            });
        }

        // Tim san trong SQLite
        const venue = db.prepare(`
            SELECT * FROM venues
            WHERE id = ?
        `).get(venueId);

        if (!venue) {
            return res.status(404).json({
                error: 'Khong tim thay san'
            });
        }

        // Lay cac lich dang co hieu luc
        const bookings = db.prepare(`
            SELECT start_time, end_time
            FROM bookings
            WHERE venue_id = ?
            AND date = ?
            AND status IN (
                'PENDING',
                'PAID',
                'CHECKED_IN'
            )
        `).all(venueId, date);

        // Kiem tra tung khung gio
        const slots = TIME_SLOTS.map(slot => {

            const isBooked = bookings.some(booking => {
                return booking.start_time < slot.end
                    && booking.end_time > slot.start;
            });

            let status = 'available';

            if (venue.status !== 'active') {
                status = 'maintenance';
            } else if (isBooked) {
                status = 'booked';
            }

            return {
                start: slot.start,
                end: slot.end,
                status: status,
                price: venue.price
            };
        });

        return res.json({
            venueId,
            date,
            slots
        });

    } catch (error) {

        console.error('[Slots]', error);

        return res.status(500).json({
            error: 'Loi truy van lich dat san'
        });
    }
});

module.exports = router;