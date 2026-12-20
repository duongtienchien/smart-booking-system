const db = require('../config/database');

// Tim san
function getVenue(venueId) {
    return db.prepare(`
        SELECT * FROM venues
        WHERE id = ?
    `).get(venueId);
}

// Cap nhat cac don da het han
function expireBookings() {
    return db.prepare(`
        UPDATE bookings
        SET status = 'EXPIRED'
        WHERE status = 'PENDING'
        AND expires_at IS NOT NULL
        AND expires_at <= ?
    `).run(Date.now());
}

// Kiem tra trung khung gio
function findConflict(venueId, date, start, end) {
    return db.prepare(`
        SELECT * FROM bookings
        WHERE venue_id = ?
        AND date = ?
        AND start_time < ?
        AND end_time > ?
        AND (
            status IN ('PAID', 'CHECKED_IN')
            OR (
                status = 'PENDING'
                AND (
                    expires_at IS NULL
                    OR expires_at > ?
                )
            )
        )
        LIMIT 1
    `).get(
        venueId,
        date,
        end,
        start,
        Date.now()
    );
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
            status,
            expires_at,
            price
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
        booking.id,
        booking.bookingCode,
        booking.venueId,
        booking.date,
        booking.start,
        booking.end,
        JSON.stringify(booking.customer),
        'PENDING',
        booking.expiresAt,
        booking.price
    );
}

// Lay cac slot cua mot don
function getBooking(bookingCode) {
    return db.prepare(`
        SELECT * FROM bookings
        WHERE booking_code = ?
        ORDER BY start_time
    `).all(bookingCode);
}

// Lay lich dat con hieu luc
function getActiveBookings(venueId, date) {
    return db.prepare(`
        SELECT start_time, end_time, status
        FROM bookings
        WHERE venue_id = ?
        AND date = ?
        AND (
            status IN ('PAID', 'CHECKED_IN')
            OR (
                status = 'PENDING'
                AND (
                    expires_at IS NULL
                    OR expires_at > ?
                )
            )
        )
    `).all(venueId, date, Date.now());
}

module.exports = {
    getVenue,
    findConflict,
    insertBooking,
    getBooking,
    expireBookings,
    getActiveBookings
};