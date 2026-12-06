const express = require('express');
const bookingService = require('../services/bookingService');

const router = express.Router();

// POST /api/bookings
router.post('/', (req, res) => {

    try {

        const booking = bookingService.createBooking(req.body);

        return res.status(201).json({
            success: true,
            bookingId: booking.bookingId,
            bookingCode: booking.bookingCode,
            message: 'Dat san thanh cong, cho thanh toan',
            data: booking
        });

    } catch (error) {

        console.error('[Booking]', error.message);

        return res.status(error.statusCode || 500).json({
            success: false,
            error: error.statusCode
                ? error.message
                : 'Loi xu ly dat san'
        });
    }
});

module.exports = router;