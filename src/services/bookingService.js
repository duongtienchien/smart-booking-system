const { randomUUID } = require('crypto');
const db = require('../config/database');
const store = require('../store/bookingStore');
const holdService = require('./holdService');

// Tao loi nghiep vu
function createError(message, statusCode) {
    const error = new Error(message);
    error.statusCode = statusCode;
    return error;
}

// Chuan hoa ngay theo mui gio Viet Nam
function normalizeDate(value) {
    if (typeof value !== 'string') {
        throw createError('Ngay khong hop le', 400);
    }

    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        const parsed = new Date(value + 'T00:00:00Z');

        if (
            Number.isNaN(parsed.getTime()) ||
            parsed.toISOString().slice(0, 10) !== value
        ) {
            throw createError('Ngay khong hop le', 400);
        }

        return value;
    }

    const parsed = new Date(value);

    if (Number.isNaN(parsed.getTime())) {
        throw createError('Ngay khong hop le', 400);
    }

    const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Ho_Chi_Minh',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).formatToParts(parsed);

    const get = type =>
        parts.find(p => p.type === type).value;

    return `${get('year')}-${get('month')}-${get('day')}`;
}

// Kiem tra khung gio
function isValidSlot(slot) {
    if (
        !slot ||
        typeof slot.start !== 'string' ||
        typeof slot.end !== 'string'
    ) {
        return false;
    }

    if (
        !/^\d{2}:00$/.test(slot.start) ||
        !/^\d{2}:00$/.test(slot.end)
    ) {
        return false;
    }

    const start = Number(slot.start.split(':')[0]);
    const end = Number(slot.end.split(':')[0]);

    return start >= 6 &&
        end <= 22 &&
        start !== 12 &&
        end === start + 1;
}

// Tao don dat san va giu cho Redis
async function createBooking(body) {

    const { venue, date, slots, customer } = body || {};

    if (
        !venue ||
        typeof venue.id !== 'string' ||
        !date ||
        !Array.isArray(slots) ||
        !customer
    ) {
        throw createError('Thieu thong tin dat san', 400);
    }

    if (
        typeof customer.name !== 'string' ||
        !customer.name.trim() ||
        typeof customer.phone !== 'string' ||
        !/^(0|\+84)[0-9]{8,10}$/.test(
            customer.phone.replace(/\s/g, '')
        )
    ) {
        throw createError(
            'Thong tin khach hang khong hop le',
            400
        );
    }

    if (slots.length < 1 || slots.length > 4) {
        throw createError(
            'Chi duoc dat tu 1 den 4 slot',
            400
        );
    }

    const bookingDate = normalizeDate(date);
    const today = normalizeDate(new Date().toISOString());

    if (bookingDate < today) {
        throw createError(
            'Khong the dat ngay trong qua khu',
            400
        );
    }

    const selected = new Set();

    for (const slot of slots) {
        if (!isValidSlot(slot)) {
            throw createError(
                'Khung gio khong hop le',
                400
            );
        }

        if (selected.has(slot.start)) {
            throw createError(
                'Danh sach co slot bi lap',
                400
            );
        }

        selected.add(slot.start);
    }

    const bookingId =
        'SB-' + randomUUID().toUpperCase();

    const bookingCode = bookingId;

    const expiresAt =
        Date.now() + holdService.HOLD_SECONDS * 1000;

    // Tao Redis key truoc khi ghi SQLite
    let holdCreated;

    try {
        holdCreated = await holdService.createHold(
            bookingId,
            {
                venueId: venue.id,
                date: bookingDate,
                slots: slots.map(slot => ({
                    start: slot.start,
                    end: slot.end
                })),
                expiresAt
            }
        );
    } catch (error) {
        console.error('[Redis]', error.message);

        throw createError(
            'He thong giu cho tam thoi khong kha dung',
            503
        );
    }

    if (!holdCreated) {
        throw createError('Khong the tao giu cho', 503);
    }

    let transactionStarted = false;

    try {

        // Bat dau transaction SQLite
        db.exec('BEGIN IMMEDIATE');
        transactionStarted = true;

        store.expireBookings();

        const venueData = store.getVenue(venue.id);

        if (!venueData) {
            throw createError('Khong tim thay san', 404);
        }

        if (venueData.status !== 'active') {
            throw createError('San dang bao tri', 409);
        }

        if (Date.now() >= expiresAt) {
            throw createError('Phien giu cho da het han', 409);
        }

        // Kiem tra trung lich
        for (const slot of slots) {

            const conflict = store.findConflict(
                venue.id,
                bookingDate,
                slot.start,
                slot.end
            );

            if (conflict) {
                throw createError(
                    `Khung gio ${slot.start} - ${slot.end} da duoc dat`,
                    409
                );
            }
        }

        // Luu tat ca slot
        for (const slot of slots) {

            store.insertBooking({
                id: randomUUID(),
                bookingCode,
                venueId: venue.id,
                date: bookingDate,
                start: slot.start,
                end: slot.end,
                customer,
                expiresAt,
                price: venueData.price
            });
        }

        const total = venueData.price * slots.length;

        const result = {
            bookingId,
            bookingCode,
            venue: venueData,
            date: bookingDate,

            slots: slots.map(slot => ({
                start: slot.start,
                end: slot.end,
                price: venueData.price
            })),

            customer,
            total,
            status: 'PENDING',

            holdSeconds: holdService.HOLD_SECONDS,

            expiresAt: new Date(expiresAt).toISOString(),

            createdAt: new Date().toISOString()
        };

        db.exec('COMMIT');
        transactionStarted = false;

        console.log(`[Booking] Da giu cho ${bookingId}`);

        return result;

    } catch (error) {

        if (transactionStarted) {
            try {
                db.exec('ROLLBACK');
            } catch (rollbackError) {
                console.error(
                    '[Rollback]',
                    rollbackError.message
                );
            }
        }

        // Dat san that bai thi xoa Redis key
        try {
            await holdService.releaseHold(bookingId);
        } catch (redisError) {
            console.error('[Redis]', redisError.message);
        }

        throw error;
    }
}

module.exports = {
    createBooking
};