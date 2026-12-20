const db = require('../config/database');

const {
    getOrder,
    updateOrder,
    syncBookingStatus
} = require('../store/orderStore');

const bookingStore = require('../store/bookingStore');
const holdService = require('./holdService');

const { generateTicketQR } = require('./qrService');
const { sendTicketEmail } = require('./mailService');

// Xoa Redis key sau khi xu ly thanh toan
async function clearHold(bookingCode) {
    if (!bookingCode) return;

    try {
        await holdService.releaseHold(bookingCode);

        console.log(
            `[Redis] Da xoa giu cho ${bookingCode}`
        );

    } catch (error) {
        console.error('[Redis]', error.message);
    }
}

// Transaction SQLite
function transaction(callback) {
    db.exec('BEGIN IMMEDIATE');

    try {
        const result = callback();

        db.exec('COMMIT');

        return result;

    } catch (error) {
        db.exec('ROLLBACK');
        throw error;
    }
}

// =============================================
// THANH TOAN THANH CONG
// =============================================

const onPaymentSuccess = async ({
    orderId,
    amount,
    transId
}) => {

    const result = transaction(() => {

        const order = getOrder(orderId);

        if (!order) {
            return {
                ok: false,
                reason: 'ORDER_NOT_FOUND'
            };
        }

        // Kiem tra so tien
        if (Number(amount) !== Number(order.amount)) {
            return {
                ok: false,
                reason: 'AMOUNT_MISMATCH'
            };
        }

        // Don da thanh toan thi khong xu ly lai
        if (
            order.status === 'PAID' ||
            order.status === 'CHECKED_IN'
        ) {
            return {
                ok: true,
                alreadyProcessed: true,
                order
            };
        }

        // Giai phong cac don het han
        bookingStore.expireBookings();

        let accepted = order.status === 'PENDING';

        // Kiem tra booking con hieu luc
        if (order.bookingCode) {

            const slots = bookingStore.getBooking(
                order.bookingCode
            );

            const now = Date.now();

            accepted = accepted &&
                slots.length > 0 &&
                slots.every(slot =>
                    slot.status === 'PENDING' &&
                    slot.expires_at !== null &&
                    slot.expires_at > now
                );

            // Chot tat ca slot cua don
            if (accepted) {

                const changes = syncBookingStatus(
                    order.bookingCode,
                    'PAID'
                );

                if (Number(changes) !== slots.length) {
                    throw new Error(
                        'Khong the xac nhan tat ca slot'
                    );
                }
            }
        }

        // Thanh toan qua han hoac don da bi huy
        if (!accepted) {

            updateOrder(orderId, {
                status: 'FAILED',
                transId,
                paidAt: new Date().toISOString(),
                failReason: 'LATE_PAYMENT_REQUIRES_REFUND'
            });

            // Chi nha cac slot con PENDING cua don nay
            syncBookingStatus(
                order.bookingCode,
                'FAILED'
            );

            return {
                ok: false,
                reason: 'LATE_PAYMENT_REQUIRES_REFUND',
                order
            };
        }

        // Cap nhat don thanh toan
        updateOrder(orderId, {
            status: 'PAID',
            transId,
            paidAt: new Date().toISOString()
        });

        return {
            ok: true,
            order
        };
    });

    // Khong tao lai QR cho don da xu ly
    if (result.alreadyProcessed) {
        return result;
    }

    if (!result.ok) {

        if (result.reason === 'LATE_PAYMENT_REQUIRES_REFUND') {

            await clearHold(result.order.bookingCode);

            console.warn(
                `[Payment] Don ${orderId} can kiem tra hoan tien`
            );
        }

        return result;
    }

    const order = result.order;

    // Da thanh toan thi khong can giu cho Redis nua
    await clearHold(order.bookingCode);

    // Tao QR ve
    const { token, qrDataUrl } =
        await generateTicketQR(orderId);

    updateOrder(orderId, {
        ticketToken: token
    });

    // Gui email
    try {

        await sendTicketEmail(order.email, {
            bookingId: orderId,
            customerName: order.customerName,
            itemName: order.itemName,
            amount: order.amount
        }, qrDataUrl);

        updateOrder(orderId, {
            emailSent: true
        });

    } catch (mailErr) {

        console.error(
            '[Payment] Loi gui email:',
            mailErr.message
        );

        updateOrder(orderId, {
            emailSent: false,
            emailError: mailErr.message
        });
    }

    console.log(
        `[Payment] Thanh toan thanh cong ${orderId}`
    );

    return {
        ok: true,
        order: getOrder(orderId)
    };
};

// =============================================
// THANH TOAN THAT BAI
// =============================================

const onPaymentFailed = ({
    orderId,
    resultCode,
    message
}) => {

    // 1000: Van dang cho khach xac nhan
    if (Number(resultCode) === 1000) {
        return;
    }

    const order = transaction(() => {

        const current = getOrder(orderId);

        if (!current || current.status !== 'PENDING') {
            return null;
        }

        bookingStore.expireBookings();

        updateOrder(orderId, {
            status: 'FAILED',
            failReason: `${resultCode}: ${message}`
        });

        syncBookingStatus(
            current.bookingCode,
            'FAILED'
        );

        return current;
    });

    if (order) {

        // Xoa Redis key, khong doi het 5 phut
        void clearHold(order.bookingCode);

        console.log(
            `[Payment] Thanh toan that bai ${orderId}`
        );
    }
};

module.exports = {
    onPaymentSuccess,
    onPaymentFailed
};