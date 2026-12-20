const express = require('express');
const store = require('../store/bookingStore');

const router = express.Router();

const TIME_SLOTS = [];

for (let hour = 6; hour < 22; hour++) {

    if (hour === 12) {
        continue;
    }

    TIME_SLOTS.push({
        start: String(hour).padStart(2, '0') + ':00',
        end: String(hour + 1).padStart(2, '0') + ':00'
    });
}

router.get('/', (req, res) => {

    try {

        const { venueId, date } = req.query;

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

        // Giai phong cac don het han
        store.expireBookings();

        const venue = store.getVenue(venueId);

        if (!venue) {
            return res.status(404).json({
                error: 'Khong tim thay san'
            });
        }

        const bookings = store.getActiveBookings(
            venueId,
            date
        );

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
                status,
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