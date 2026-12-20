const redis = require('../config/redis');

// Thoi gian giu cho: 5 phut
const HOLD_SECONDS = 300;

// Tao Redis key
function getHoldKey(bookingId) {
    return `smartbook:hold:${bookingId}`;
}

// Giu cho
async function createHold(bookingId, data) {
    const key = getHoldKey(bookingId);

    const result = await redis.set(
        key,
        JSON.stringify(data),
        'EX',
        HOLD_SECONDS,
        'NX'
    );

    return result === 'OK';
}

// Lay thong tin giu cho
async function getHold(bookingId) {
    const data = await redis.get(
        getHoldKey(bookingId)
    );

    return data ? JSON.parse(data) : null;
}

// Kiem tra thoi gian con lai
async function getRemainingTime(bookingId) {
    return await redis.ttl(
        getHoldKey(bookingId)
    );
}

// Xoa giu cho
async function releaseHold(bookingId) {
    return await redis.del(
        getHoldKey(bookingId)
    );
}

// Kiem tra con giu cho hay khong
async function isHolding(bookingId) {
    const result = await redis.exists(
        getHoldKey(bookingId)
    );

    return result === 1;
}

module.exports = {
    HOLD_SECONDS,
    createHold,
    getHold,
    getRemainingTime,
    releaseHold,
    isHolding
};