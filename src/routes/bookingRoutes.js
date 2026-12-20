const express = require('express');
const bookingService = require('../services/bookingService');

const router = express.Router();

router.post('/', async (req, res) => {

    try {

        const booking =
            await bookingService.createBooking(req.body);

        return res.status(201).json({
            success: true,
            bookingId: booking.bookingId,
            bookingCode: booking.bookingCode,
            message: 'Giu cho thanh cong trong 5 phut',
            holdSeconds: booking.holdSeconds,
            expiresAt: booking.expiresAt,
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