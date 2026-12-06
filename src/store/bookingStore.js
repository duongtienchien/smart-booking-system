const db = require('../config/database');

function getVenue(venueId) {
    return db.prepare(`
        SELECT * FROM venues
        WHERE id = ?
    `).get(venueId);
}

// Kiem tra trung khung gio
function findConflict(venueId, date, start, end) {
    return db.prepare(`
        SELECT * FROM bookings
        WHERE venue_id = ?
        AND date = ?
        AND start_time < ?
        AND end_time > ?
        AND status IN (
            'PENDING',
            'PAID',
            'CHECKED_IN'
        )
        LIMIT 1
    `).get(venueId, date, end, start);
}

// Them lich dat san
function insertBooking(booking) {
    return db.prepare(`
        INSERT INTO bookings (
            id,
            booking_code,
            venue_id,
            date,
            start_time,
            end_time,
            customer,
            status
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
        booking.id,
        booking.bookingCode,
        booking.venueId,
        booking.date,
        booking.start,
        booking.end,
        JSON.stringify(booking.customer),
        'PENDING'
    );
}

// Lay cac slot thuoc cung mot don
function getBooking(bookingCode) {
    return db.prepare(`
        SELECT * FROM bookings
        WHERE booking_code = ?
        ORDER BY start_time
    `).all(bookingCode);
}

module.exports = {
    getVenue,
    findConflict,
    insertBooking,
    getBooking
};