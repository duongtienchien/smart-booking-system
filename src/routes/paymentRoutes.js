const express = require('express');
const router = express.Router();

const {
    createMomoPayment,
    verifyMomoSignature,
    queryMomoTransaction,
    encodeExtraData
} = require('../services/momoService');

const {
    onPaymentSuccess,
    onPaymentFailed
} = require('../services/paymentFlow');

const {
    createOrder,
    getOrder,
    removeOrder
} = require('../store/orderStore');

const {
    getBooking,
    getVenue
} = require('../store/bookingStore');

const { requireAdmin } = require('../middleware/requireAdmin');
const escapeHtml = require('../utils/escapeHtml');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// ================================================
// 1. TAO LINK THANH TOAN MOMO
// POST /api/payment/create-momo
// ================================================

router.post('/create-momo', async (req, res) => {

    let createdId = null;

    try {

        const { bookingId } = req.body || {};

        if (!bookingId || typeof bookingId !== 'string') {
            return res.status(400).json({
                success: false,
                message: 'Thiếu mã đặt sân (bookingId)'
            });
        }

        // Lay danh sach slot tu SQLite
        const slots = getBooking(bookingId);

        if (!slots.length) {
            return res.status(404).json({
                success: false,
                message: 'Không tìm thấy đơn đặt sân'
            });
        }

        // Kiem tra trang thai va thoi han giu cho
        const now = Date.now();

        if (slots.some(s =>
            s.status !== 'PENDING' ||
            !Number.isFinite(s.expires_at) ||
            s.expires_at <= now
        )) {
            return res.status(409).json({
                success: false,
                message: 'Đơn đặt sân đã hết hạn hoặc không còn chờ thanh toán'
            });
        }

        // Kiem tra don da tao thanh toan chua
        if (getOrder(bookingId)) {
            return res.status(409).json({
                success: false,
                message: 'Đơn này đã tạo thanh toán rồi'
            });
        }

        // Lay thong tin san
        const venue = getVenue(slots[0].venue_id);

        if (!venue) {
            return res.status(404).json({
                success: false,
                message: 'Không tìm thấy sân'
            });
        }

        // Lay thong tin khach hang tu database
        let customer = {};

        try {
            customer = JSON.parse(slots[0].customer) || {};
        } catch {
            customer = {};
        }

        const email = String(
            customer.email || req.body.email || ''
        ).trim();

        if (!EMAIL_RE.test(email)) {
            return res.status(400).json({
                success: false,
                message: 'Email không hợp lệ'
            });
        }

        // Kiem tra gia da luu trong SQLite
        if (slots.some(s =>
            !Number.isInteger(s.price) ||
            s.price < 0
        )) {
            return res.status(409).json({
                success: false,
                message: 'Giá đặt sân không hợp lệ'
            });
        }

        // Tinh tien tu database
        // Khong tin so tien frontend gui len
        const amountNum = slots.reduce(
            (sum, s) => sum + s.price,
            0
        );

        if (
            !Number.isInteger(amountNum) ||
            amountNum < 1000 ||
            amountNum > 50000000
        ) {
            return res.status(400).json({
                success: false,
                message: 'Số tiền phải là số nguyên từ 1.000 đến 50.000.000'
            });
        }

        // Tao noi dung don hang
        const [y, m, d] = slots[0].date.split('-');

        const hours = slots.map(s =>
            `${s.start_time}-${s.end_time}`
        ).join(', ');

        const orderId = bookingId;

        // Luu don thanh toan vao SQLite
        const order = createOrder({
            orderId,
            bookingCode: bookingId,
            email,
            customerName: customer.name || 'Khách hàng',
            itemName: `${venue.name} · ${d}/${m}/${y} · ${hours}`,
            amount: amountNum
        });

        createdId = orderId;

        const orderInfo = `Thanh toan dat lich ${orderId}`;

        // Tao link thanh toan MoMo
        const momoRes = await createMomoPayment(
            orderId,
            amountNum,
            orderInfo,
            encodeExtraData({ orderId })
        );

        if (momoRes && momoRes.payUrl) {

            return res.json({
                success: true,
                orderId: order.orderId,
                amount: order.amount,
                payUrl: momoRes.payUrl,
                qrCodeUrl: momoRes.qrCodeUrl,
                deeplink: momoRes.deeplink
            });
        }

        // Khong tao duoc link thi cho phep thu lai
        removeOrder(orderId);

        return res.status(400).json({
            success: false,
            message: 'Không tạo được link MoMo',
            details: momoRes
        });

    } catch (err) {

        if (createdId) {
            removeOrder(createdId);
        }

        console.error('[Payment]', err.message);

        return res.status(500).json({
            success: false,
            error: err.message
        });
    }
});

// ================================================
// 2. NHAN KET QUA THANH TOAN TU MOMO
// POST /api/payment/momo-ipn
// ================================================

router.post('/momo-ipn', async (req, res) => {

    const data = req.body || {};

    // Xac minh chu ky MoMo
    if (!verifyMomoSignature(data)) {

        console.warn(
            '[IPN] Sai chu ky:',
            data.orderId
        );

        return res.status(400).json({
            message: 'Invalid signature'
        });
    }

    try {

        if (Number(data.resultCode) === 0) {

            // Thanh toan thanh cong
            const result = await onPaymentSuccess(data);

            console.log(
                `[IPN] ${data.orderId}:`,
                result.ok
                    ? (
                        result.alreadyProcessed
                            ? 'Da xu ly truoc do'
                            : 'PAID'
                    )
                    : result.reason
            );

        } else if (Number(data.resultCode) !== 1000) {

            // Thanh toan that bai
            await onPaymentFailed(data);

            console.log(
                `[IPN] ${data.orderId}: That bai`,
                data.resultCode,
                data.message
            );
        }

    } catch (err) {

        console.error(
            '[IPN] Loi xu ly:',
            err.message
        );
    }

    return res.status(204).end();
});

// ================================================
// 3. TRANG QUAY VE SAU THANH TOAN
// GET /api/payment/momo-return
// ================================================

router.get('/momo-return', async (req, res) => {

    const data = req.query;

    const page = (color, title, body) => res.send(`
        <div style="
            text-align:center;
            margin-top:50px;
            font-family:Arial;
        ">
            <h1 style="color:${color};">
                ${title}
            </h1>

            ${body}

            <br><br>

            <a href="/index.html">
                Quay lại trang đặt sân
            </a>
        </div>
    `);

    // Xac minh chu ky
    if (!verifyMomoSignature(data)) {

        return page(
            '#e74c3c',
            '❌ Liên kết không hợp lệ',
            '<p>Chữ ký không đúng.</p>'
        );
    }

    try {

        let order = getOrder(data.orderId);

        // Kiem tra lai giao dich voi MoMo
        if (order && order.status === 'PENDING') {

            const q = await queryMomoTransaction(
                data.orderId
            );

            if (Number(q.resultCode) === 0) {

                await onPaymentSuccess({
                    orderId: q.orderId,
                    amount: q.amount,
                    transId: q.transId
                });

            } else if (Number(q.resultCode) !== 1000) {

                await onPaymentFailed(q);
            }

            order = getOrder(data.orderId);
        }

        const code = escapeHtml(data.orderId);

        // Khong tim thay don
        if (!order) {

            return page(
                '#e67e22',
                '⚠️ Không tìm thấy đơn',
                `<p>Mã: ${code}</p>`
            );
        }

        // Thanh toan thanh cong
        if (
            order.status === 'PAID' ||
            order.status === 'CHECKED_IN'
        ) {

            return page(
                '#27ae60',
                '🎉 Thanh toán MoMo thành công!',
                `
                    <p>
                        Mã đặt lịch:
                        <strong>${code}</strong>
                    </p>

                    <p>
                        Số tiền:
                        <strong>
                            ${Number(order.amount)
                                .toLocaleString('vi-VN')} VNĐ
                        </strong>
                    </p>

                    <p>
                        ${
                            order.emailSent
                                ? 'Vé điện tử kèm mã QR đã được gửi về email của bạn!'
                                : 'Vui lòng kiểm tra lại việc nhận vé qua email.'
                        }
                    </p>
                `
            );
        }

        // Thanh toan sau khi het han giu cho
        if (
            order.failReason ===
            'LATE_PAYMENT_REQUIRES_REFUND'
        ) {

            return page(
                '#e67e22',
                '⚠️ Thanh toán sau khi hết hạn giữ chỗ',
                `
                    <p>Mã đơn: <strong>${code}</strong></p>

                    <p>
                        Đơn đặt sân không còn hiệu lực.
                    </p>

                    <p>
                        Vui lòng liên hệ quản trị viên
                        để kiểm tra và xử lý hoàn tiền.
                    </p>
                `
            );
        }

        // Giao dich van dang cho xu ly
        if (order.status === 'PENDING') {

            return page(
                '#e67e22',
                '⏳ Đang chờ xác nhận thanh toán',
                '<p>Vui lòng tải lại trang để kiểm tra kết quả.</p>'
            );
        }

        // Thanh toan that bai
        return page(
            '#e74c3c',
            '❌ Thanh toán thất bại hoặc đã bị hủy!',
            `
                <p>
                    Mã lỗi:
                    ${escapeHtml(data.resultCode)}
                </p>
            `
        );

    } catch (err) {

        console.error(
            '[Return] Loi:',
            err.message
        );

        return page(
            '#e67e22',
            '⚠️ Chưa xác nhận được thanh toán',
            '<p>Vui lòng tải lại trang sau ít phút.</p>'
        );
    }
});

// ================================================
// 4. KIEM TRA TRANG THAI DON HANG
// GET /api/payment/status/:orderId
// ================================================

router.get('/status/:orderId', (req, res) => {

    const order = getOrder(req.params.orderId);

    if (!order) {

        return res.status(404).json({
            success: false,
            message: 'Không tìm thấy đơn'
        });
    }

    const {
        orderId,
        status,
        amount,
        emailSent,
        createdAt,
        paidAt
    } = order;

    return res.json({
        success: true,
        orderId,
        status,
        amount,
        emailSent,
        createdAt,
        paidAt
    });
});

// ================================================
// 5. KIEM TRA GIAO DICH MOMO - ADMIN
// GET /api/payment/momo-query/:orderId
// ================================================

router.get(
    '/momo-query/:orderId',
    requireAdmin,
    async (req, res) => {

        try {

            const momo = await queryMomoTransaction(
                req.params.orderId
            );

            return res.json({
                success: true,
                momo
            });

        } catch (err) {

            return res.status(500).json({
                success: false,
                error: err.message
            });
        }
    }
);

module.exports = router;