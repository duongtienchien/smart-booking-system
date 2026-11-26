const nodemailer = require('nodemailer');
const { requireEnv } = require('../config/env');
const escapeHtml = require('../utils/escapeHtml');

/**
 * Gửi vé điện tử qua Email
 * @param {string} toEmail - Email người nhận
 * @param {object} ticketInfo - { bookingId, customerName, itemName, amount }
 * @param {string} qrCodeBase64 - Data URL Base64 của mã QR
 */
const sendTicketEmail = async (toEmail, ticketInfo, qrCodeBase64) => {
  requireEnv(['EMAIL_USER', 'EMAIL_PASS']);

  const transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS },
  });

  // Chuyển Base64 thành attachment CID để hiển thị được trên mọi client mail
  const base64Data = qrCodeBase64.replace(/^data:image\/png;base64,/, '');
  const name = escapeHtml(ticketInfo.customerName);
  const code = escapeHtml(ticketInfo.bookingId);
  const item = escapeHtml(ticketInfo.itemName);
  const amount = Number(ticketInfo.amount || 0).toLocaleString('vi-VN');

  const mailOptions = {
    from: `"Smart Booking" <${process.env.EMAIL_USER}>`,
    to: toEmail,
    subject: `[XÁC NHẬN] Vé đặt sân/phòng #${ticketInfo.bookingId}`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 500px; margin: 0 auto; border: 1px solid #ddd; padding: 20px; border-radius: 8px;">
        <h2 style="color: #2c3e50; text-align: center;">VÉ ĐIỆN TỬ CỦA BẠN</h2>
        <hr/>
        <p>Xin chào <strong>${name}</strong>,</p>
        <p>Cảm ơn bạn đã đặt lịch. Dưới đây là thông tin chi tiết:</p>
        <ul>
          <li><strong>Mã đặt lịch:</strong> ${code}</li>
          <li><strong>Sân/Phòng:</strong> ${item}</li>
          <li><strong>Tổng tiền:</strong> ${amount} VNĐ</li>
        </ul>
        <div style="text-align: center; margin: 20px 0;">
          <p style="margin-bottom: 5px;"><strong>Mã QR Check-in:</strong></p>
          <img src="cid:qrcode_img" alt="QR Code Vé" style="width: 200px; height: 200px;" />
          <p style="font-size: 12px; color: #7f8c8d;">Vui lòng đưa mã này cho nhân viên khi check-in</p>
        </div>
        <p style="color: #27ae60; text-align: center;"><strong>Trạng thái: Đã thanh toán</strong></p>
      </div>
    `,
    attachments: [
      { filename: 'qrcode.png', content: base64Data, encoding: 'base64', cid: 'qrcode_img' },
    ],
  };

  return transporter.sendMail(mailOptions);
};

module.exports = { sendTicketEmail };
