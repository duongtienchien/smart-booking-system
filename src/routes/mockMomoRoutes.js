/**
 * Trang thanh toán MoMo GIẢ LẬP — chỉ được đăng ký khi MOMO_MOCK=true.
 * GET  /api/payment/mock-momo/pay?orderId=...   → trang có nút Thanh toán / Huỷ
 * POST /api/payment/mock-momo/complete           → gửi IPN có chữ ký, rồi redirect về momo-return
 */
const express = require('express');
const router = express.Router();
const momoMock = require('../services/momoMock');
const { signMomoResult } = require('../services/momoService');
const { momo } = require('../config/env');
const escapeHtml = require('../utils/escapeHtml');

router.get('/pay', (req, res) => {
  const txn = momoMock.getTxn(req.query.orderId);
  if (!txn) return res.status(404).send('Không tìm thấy giao dịch');
  const { orderId, amount, orderInfo } = txn.request;
  const id = escapeHtml(orderId);

  res.send(`<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>MoMo (giả lập)</title>
<style>
  body{margin:0;font-family:Arial,sans-serif;background:#f4f4f6;display:flex;justify-content:center;padding:40px 16px}
  .card{background:#fff;max-width:380px;width:100%;border-radius:16px;box-shadow:0 4px 20px rgba(0,0,0,.08);overflow:hidden}
  .head{background:#a50064;color:#fff;padding:20px;text-align:center}
  .head h1{margin:0;font-size:22px}.tag{font-size:12px;opacity:.85;margin-top:4px}
  .body{padding:20px}.row{display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid #eee;font-size:14px}
  .amount{font-size:28px;font-weight:bold;text-align:center;margin:18px 0;color:#a50064}
  button{width:100%;padding:14px;border:0;border-radius:10px;font-size:16px;cursor:pointer;margin-top:10px}
  .pay{background:#a50064;color:#fff}.cancel{background:#eee;color:#333}
</style></head><body><div class="card">
  <div class="head"><h1>MoMo</h1><div class="tag">CỔNG THANH TOÁN GIẢ LẬP · KHÔNG TRỪ TIỀN THẬT</div></div>
  <div class="body">
    <div class="amount">${Number(amount).toLocaleString('vi-VN')} đ</div>
    <div class="row"><span>Mã đơn</span><b>${id}</b></div>
    <div class="row"><span>Nội dung</span><span>${escapeHtml(orderInfo)}</span></div>
    <form method="POST" action="complete">
      <input type="hidden" name="orderId" value="${id}">
      <button class="pay" name="action" value="pay">Xác nhận thanh toán</button>
      <button class="cancel" name="action" value="cancel">Huỷ giao dịch</button>
    </form>
  </div></div></body></html>`);
});

router.post('/complete', async (req, res) => {
  const { orderId, action } = req.body || {};
  const result = momoMock.complete(orderId, action === 'pay');
  if (!result) return res.status(404).send('Không tìm thấy giao dịch');
  const signed = { ...result, signature: signMomoResult(result) };

  // 1. "MoMo" gửi IPN về server (đi qua đúng route IPN thật, có kiểm tra chữ ký)
  try {
    await fetch(momo.ipnUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(signed),
    });
  } catch (err) {
    console.warn('[mock-momo] Không gửi được IPN, trang return sẽ tự hỏi lại:', err.message);
  }

  // 2. Đưa khách về trang return, kèm tham số có chữ ký như MoMo thật
  const qs = new URLSearchParams(Object.entries(signed).map(([k, v]) => [k, String(v)]));
  res.redirect(`${momo.redirectUrl}?${qs}`);
});

module.exports = router;
