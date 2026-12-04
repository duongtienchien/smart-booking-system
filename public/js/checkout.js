/* =====================================================
   checkout.js — Smart Booking System
   Handles: Order summary load, payment method switch,
            VietQR generation, countdown timer,
            POST /api/bookings → POST /api/payment/create-momo → redirect payUrl
   ===================================================== */

'use strict';

// ---- Utility ----
function formatMoney(n) { return n.toLocaleString('vi-VN'); }
function formatDateVi(d) {
  const days = ['Chủ nhật','Thứ hai','Thứ ba','Thứ tư','Thứ năm','Thứ sáu','Thứ bảy'];
  return `${days[d.getDay()]}, ${d.getDate().toString().padStart(2,'0')}/${(d.getMonth()+1).toString().padStart(2,'0')}/${d.getFullYear()}`;
}
function showToast(type, title, msg) {
  const icons = { success:'✅', error:'❌', warning:'⚠️', info:'ℹ️' };
  const tc = document.getElementById('toastContainer');
  const t = document.createElement('div');
  t.className = `toast toast-${type}`;
  t.innerHTML = `<div class="toast-icon">${icons[type]||'📢'}</div>
    <div class="toast-body"><div class="toast-title">${title}</div><div class="toast-msg">${msg}</div></div>`;
  tc.appendChild(t);
  setTimeout(() => { t.classList.add('removing'); setTimeout(()=>t.remove(), 350); }, 3500);
}

function setButtonLoading(btn, loading, label = '✅ Xác nhận đặt lịch') {
  btn.disabled = loading;
  btn.innerHTML = loading ? '<div class="spinner"></div> Đang xử lý...' : label;
}

// ---- State ----
let booking = null;
let selectedMethod = 'momo'; // default MoMo vì đó là luồng thật của Chiến
let countdownInterval = null;
let countdownSeconds = 600; // 10 min

// ---- Load booking from localStorage ----
function loadBooking() {
  try {
    const raw = localStorage.getItem('smartbook_pending');
    if(!raw) {
      showToast('warning','Không có đơn hàng','Vui lòng quay lại chọn sân và khung giờ');
      document.getElementById('confirmBtn').disabled = true;
      // Demo data if no booking
      booking = {
        venue: { id: 'san-cau-long', name: 'Cầu lông', icon: '🏸', price: 80000 },
        date: new Date().toISOString(),
        slots: [
          { start: '08:00', end: '09:00', price: 80000 },
          { start: '10:00', end: '11:00', price: 80000 }
        ],
        total: 160000
      };
    } else {
      booking = JSON.parse(raw);
    }
    renderOrderSummary();
    startCountdown();
    generateTransferContent();
    generatePaymentQR();
  } catch(e) {
    showToast('error','Lỗi tải đơn hàng', e.message);
  }
}

// ---- Render Order Summary ----
function renderOrderSummary() {
  const d = new Date(booking.date);
  document.getElementById('orderIcon').textContent = booking.venue.icon;
  document.getElementById('orderVenueName').textContent = booking.venue.name;
  document.getElementById('orderDate').textContent = formatDateVi(d);

  const slotList = document.getElementById('orderSlots');
  slotList.innerHTML = booking.slots.map(s => `
    <div class="order-slot-item">
      <span class="order-slot-time">🕐 ${s.start} – ${s.end}</span>
      <span class="order-slot-price">${formatMoney(s.price)}đ</span>
    </div>
  `).join('');

  document.getElementById('orderTotal').textContent = formatMoney(booking.total) + 'đ';
}

// ---- Payment Method Switch ----
function selectPayMethod(el, method) {
  selectedMethod = method;
  document.querySelectorAll('.pay-card').forEach(c => c.classList.remove('selected'));
  el.classList.add('selected');

  document.getElementById('vietqrSection').style.display = method === 'vietqr' ? '' : 'none';
  document.getElementById('momoSection').style.display   = method === 'momo'    ? '' : 'none';
  document.getElementById('cashSection').style.display   = method === 'cash'    ? '' : 'none';

  if(method === 'momo') generateMomoQR();
}

// ---- Generate transfer content ----
function generateTransferContent() {
  const code = 'SBOOKING' + Date.now().toString().slice(-6);
  const el = document.getElementById('transferContent');
  if(el) el.innerHTML = `📝 Nội dung: <strong style="color:var(--color-primary-light);">${code}</strong>`;
  return code;
}

// ---- QR Code Generation (VietQR) ----
function generatePaymentQR() {
  const qrWrap = document.getElementById('qrCodeImg');
  if(!qrWrap || typeof QRious === 'undefined') return;

  // VietQR standard URL format
  const bank = 'MB'; // MBBank BIN
  const account = '0901234567890';
  const amount = booking ? booking.total : 0;
  const content = 'SBOOKING' + Date.now().toString().slice(-6);
  // Standard VietQR deeplink
  const vietQRData = `https://img.vietqr.io/image/${bank}-${account}-compact2.png?amount=${amount}&addInfo=${content}&accountName=SMARTBOOK+JSC`;

  // Generate QR from the VietQR URL
  const canvas = document.createElement('canvas');
  canvas.width = 180;
  canvas.height = 180;
  qrWrap.innerHTML = '';
  qrWrap.appendChild(canvas);

  new QRious({
    element: canvas,
    value: vietQRData,
    size: 180,
    backgroundAlpha: 1,
    foreground: '#000000',
    background: '#ffffff',
    level: 'H'
  });
}

// ---- MoMo QR ----
function generateMomoQR() {
  const wrap = document.getElementById('momoQr');
  if(!wrap || typeof QRious === 'undefined') return;
  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 160;
  wrap.innerHTML = '';
  wrap.appendChild(canvas);
  new QRious({ element: canvas, value: `momo://pay?phone=0901234567&amount=${booking.total}&note=SmartBook`, size: 160, background: '#ffffff', foreground: '#9B4DCA', level: 'H' });
}

// ---- Countdown Timer ----
function startCountdown() {
  countdownSeconds = 600;
  updateCountdownDisplay();
  if(countdownInterval) clearInterval(countdownInterval);
  countdownInterval = setInterval(() => {
    countdownSeconds--;
    updateCountdownDisplay();
    if(countdownSeconds <= 0) {
      clearInterval(countdownInterval);
      showToast('error','Hết thời gian giữ slot','Phiên đặt lịch đã hết hạn. Vui lòng chọn lại.');
      document.getElementById('confirmBtn').disabled = true;
    }
  }, 1000);
}

function updateCountdownDisplay() {
  const m = Math.floor(countdownSeconds / 60);
  const s = countdownSeconds % 60;
  const el = document.getElementById('countdownTimer');
  const bar = document.getElementById('countdownBar');
  const pct = (countdownSeconds / 600) * 100;

  el.textContent = `${m.toString().padStart(2,'0')}:${s.toString().padStart(2,'0')}`;
  el.className = `countdown-timer${countdownSeconds < 60 ? ' urgent' : ''}`;
  if(bar) bar.style.width = pct + '%';
}

// ---- Confirm Booking: POST /api/bookings → POST /api/payment/create-momo → redirect ----
async function confirmBooking() {
  const name  = document.getElementById('fullName').value.trim();
  const phone = document.getElementById('phone').value.trim();
  const email = document.getElementById('email').value.trim();

  if(!name) {
    showToast('error','Thiếu thông tin','Vui lòng nhập họ và tên');
    document.getElementById('fullName').focus(); return;
  }
  if(!phone || !/^(0|\+84)[0-9]{8,10}$/.test(phone.replace(/\s/g,''))) {
    showToast('error','SĐT không hợp lệ','Vui lòng nhập số điện thoại đúng định dạng');
    document.getElementById('phone').focus(); return;
  }

  const btn = document.getElementById('confirmBtn');
  setButtonLoading(btn, true);

  try {
    // ── Bước 1: Tạo đơn PENDING ──────────────────────────────────────
    const bookingRes = await fetch('/api/bookings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        venue:         booking.venue,
        date:          booking.date,
        slots:         booking.slots,
        customer:      { name, phone, email },
        paymentMethod: selectedMethod,
        total:         booking.total
      })
    });

    if(!bookingRes.ok) {
      const err = await bookingRes.json().catch(()=>({}));
      throw new Error(err.error || `Lỗi tạo đơn (HTTP ${bookingRes.status})`);
    }
    const bookingData = await bookingRes.json();
    const bookingId = bookingData.bookingId || bookingData._id || bookingData.data?.code;

    // ── Bước 2: Tạo link thanh toán MoMo ──────────────────────────────
    if(selectedMethod === 'momo') {
      const momoRes = await fetch('/api/payment/create-momo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email:        email || `${phone}@smartbook.vn`,
          customerName: name,
          itemName:     `Đặt sân ${booking.venue.name} – ${new Date(booking.date).toLocaleDateString('vi-VN')}`,
          amount:       booking.total,
          bookingId:    bookingId
        })
      });

      if(!momoRes.ok) {
        const err = await momoRes.json().catch(()=>({}));
        throw new Error(err.error || `Lỗi tạo thanh toán MoMo (HTTP ${momoRes.status})`);
      }
      const momoData = await momoRes.json();

      clearInterval(countdownInterval);
      localStorage.removeItem('smartbook_pending');

      showToast('success','Chuyển sang MoMo...','Đang mở trang thanh toán');

      if(momoData.payUrl) {
        // Lưu orderId để sau có thể polling trạng thái
        localStorage.setItem('smartbook_momo_order', JSON.stringify({
          orderId: momoData.orderId,
          bookingId,
          venue: booking.venue,
          date: booking.date,
          slots: booking.slots,
          total: booking.total,
          customer: { name, phone, email }
        }));
        setTimeout(() => { window.location.href = momoData.payUrl; }, 500);
      } else {
        throw new Error('Không nhận được payUrl từ MoMo');
      }

    } else {
      // VietQR / Cash: đơn đã tạo xong, hiển thị modal xác nhận
      clearInterval(countdownInterval);
      localStorage.removeItem('smartbook_pending');
      showConfirmModal(bookingData);
    }

  } catch(err) {
    console.error('[checkout] confirmBooking error:', err);
    showToast('error','Có lỗi xảy ra', err.message || 'Vui lòng thử lại');
    setButtonLoading(btn, false);
  }
}

// ---- Confirm Modal (dùng cho VietQR / Cash — MoMo tự redirect) ----
function showConfirmModal(bookingData) {
  const code = bookingData?.bookingCode || bookingData?.data?.code || '—';
  document.getElementById('ticketCode').textContent = code;
  const d = new Date(booking.date);
  document.getElementById('ticketMeta').innerHTML = `${booking.venue.icon} ${booking.venue.name} &bull; ${formatDateVi(d)}<br>${booking.slots.map(s=>s.start+' – '+s.end).join(', ')} &bull; <strong>${formatMoney(booking.total)}đ</strong>`;

  // Generate check-in QR — hiển thị code (khi có API thật sẽ là JWT từ /api/qr/:orderId)
  const canvas = document.getElementById('ticketQrCanvas');
  if(canvas && typeof QRious !== 'undefined') {
    new QRious({ element: canvas, value: code, size: 180, background: '#ffffff', foreground: '#1C1F35', level: 'H' });
  }

  document.getElementById('confirmModal').classList.remove('hidden');
  showToast('success','Đặt lịch thành công!', `Mã: ${code}`);
}

function closeModal() {
  document.getElementById('confirmModal').classList.add('hidden');
}

// ---- Download Ticket ----
function downloadTicket() {
  const canvas = document.getElementById('ticketQrCanvas');
  if(!canvas) return;
  const code = document.getElementById('ticketCode').textContent || 'ticket';
  const link = document.createElement('a');
  link.download = `SmartBook-${code}.png`;
  link.href = canvas.toDataURL();
  link.click();
  showToast('info','Đã tải vé','Mã QR của bạn đã được lưu về máy');
}

// ---- Init ----
document.addEventListener('DOMContentLoaded', loadBooking);
