'use strict';

const HOLD_SECONDS = 5 * 60;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^(0|\+84)[0-9]{8,10}$/;

function formatMoney(n) {
  return Number(n || 0).toLocaleString('vi-VN');
}

function parseLocalDate(val) {
  if (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val)) {
    const [y, m, d] = val.split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  return new Date(val);
}

function formatDateISO(val) {
  if (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val)) return val;
  const d = new Date(val);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatDateVi(val) {
  const d = parseLocalDate(val);
  const days = ['Chủ nhật', 'Thứ hai', 'Thứ ba', 'Thứ tư', 'Thứ năm', 'Thứ sáu', 'Thứ bảy'];
  return `${days[d.getDay()]}, ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
}

function escapeHtml(str) {
  return String(str ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

function showToast(type, title, msg) {
  const icons = { success: '✓', error: '✕', warning: '!', info: 'i' };
  const tc = document.getElementById('toastContainer');
  if (!tc) return;
  const t = document.createElement('div');
  t.className = `toast toast-${type}`;
  t.innerHTML = `<div class="toast-icon">${icons[type] || 'i'}</div>
    <div class="toast-body"><div class="toast-title">${escapeHtml(title)}</div><div class="toast-msg">${escapeHtml(msg)}</div></div>`;
  tc.appendChild(t);
  setTimeout(() => { t.classList.add('removing'); setTimeout(() => t.remove(), 350); }, 4000);
}

function defaultSubmitLabel() {
  return selectedMethod === 'momo' ? 'Thanh toán qua MoMo →' : 'Xác nhận giữ lịch tại sân';
}

function setButtonLoading(btn, loading, loadingText = 'Đang xử lý...') {
  btn.disabled = loading;
  btn.innerHTML = loading
    ? `<div class="spinner"></div> ${escapeHtml(loadingText)}`
    : defaultSubmitLabel();
}

function showSlotAlert(title, msg) {
  const banner = document.getElementById('slotAlertBanner');
  document.getElementById('slotAlertTitle').textContent = title;
  document.getElementById('slotAlertMsg').textContent = msg;
  banner.classList.add('show');
  banner.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function hideSlotAlert() {
  const banner = document.getElementById('slotAlertBanner');
  if (banner) banner.classList.remove('show');
}

let booking = null;
let selectedMethod = 'momo';
let countdownInterval = null;
let expiresAtMs = 0;
let warnedOneMinute = false;
let isExpired = false;
let hasSlotConflict = false;
let createdBookingId = null;
let conflictStarts = new Set();

function loadBooking() {
  try {
    const raw = localStorage.getItem('smartbook_pending');
    if (!raw) {
      showEmptyState();
      return;
    }

    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.venue || !parsed.venue.id || !Array.isArray(parsed.slots) || parsed.slots.length === 0) {
      localStorage.removeItem('smartbook_pending');
      showEmptyState();
      return;
    }

    booking = parsed;
    booking.date = formatDateISO(booking.date);

    if (!booking.expiresAt || Number.isNaN(Number(booking.expiresAt))) {
      booking.expiresAt = Date.now() + HOLD_SECONDS * 1000;
      localStorage.setItem('smartbook_pending', JSON.stringify(booking));
    }
    expiresAtMs = Number(booking.expiresAt);

    renderOrderSummary();
    startCountdown();
    verifySlotsStillAvailable();
  } catch {
    localStorage.removeItem('smartbook_pending');
    showEmptyState();
  }
}

function showEmptyState() {
  document.getElementById('checkoutGrid').style.display = 'none';
  document.getElementById('emptyOrderCard').style.display = '';
}

function renderOrderSummary() {
  document.getElementById('orderIcon').textContent = (booking.venue.name || '').split(' ').map((w) => w[0] || '').join('').slice(0, 2).toUpperCase();
  document.getElementById('orderVenueName').textContent = booking.venue.name;
  document.getElementById('orderDate').textContent = formatDateVi(booking.date);

  const slotList = document.getElementById('orderSlots');
  slotList.innerHTML = booking.slots.map((s) => {
    const isConflict = conflictStarts.has(s.start);
    return `
      <div class="order-slot-item${isConflict ? ' conflict' : ''}">
        <span class="order-slot-time">${escapeHtml(s.start)} – ${escapeHtml(s.end)}${isConflict ? ' (đã bị giữ/đặt)' : ''}</span>
        <span class="order-slot-price">${formatMoney(s.price)}đ</span>
      </div>`;
  }).join('');

  booking.total = booking.slots.reduce((sum, s) => sum + Number(s.price || 0), 0);
  document.getElementById('orderTotal').textContent = formatMoney(booking.total) + 'đ';
}

async function verifySlotsStillAvailable() {
  if (!booking) return;
  try {
    const res = await fetch(
      `/api/slots?venueId=${encodeURIComponent(booking.venue.id)}&date=${encodeURIComponent(booking.date)}`,
      { cache: 'no-store' }
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 400 || res.status === 404) {
        hasSlotConflict = true;
        document.getElementById('confirmBtn').disabled = true;
        const msg = data.error || data.message || 'Thông tin sân hoặc ngày đặt không còn hợp lệ.';
        showSlotAlert('Đơn đặt sân không hợp lệ', msg);
      }
      return;
    }
    const apiMap = new Map((data.slots || []).map((s) => [s.start, s]));

    const blocked = [];
    conflictStarts = new Set();

    booking.slots.forEach((s) => {
      const real = apiMap.get(s.start);
      if (!real) return;
      if (typeof real.price === 'number') s.price = real.price;

      const st = String(real.status || 'available').toLowerCase();
      if (st !== 'available') {
        conflictStarts.add(s.start);
        const label = ['holding', 'held', 'locked', 'pending', 'reserved'].includes(st)
          ? 'đang được người khác giữ chỗ'
          : st === 'maintenance'
            ? 'đang bảo trì'
            : 'đã có người đặt';
        blocked.push(`${s.start}–${s.end} (${label})`);
      }
    });

    renderOrderSummary();

    if (blocked.length > 0) {
      hasSlotConflict = true;
      document.getElementById('confirmBtn').disabled = true;
      const msg = `Rất tiếc, khung giờ ${blocked.join(', ')} không còn trống. Vui lòng quay lại chọn khung giờ khác.`;
      showSlotAlert('Slot đã bị người khác giữ hoặc đặt', msg);
      showToast('error', 'Slot không còn trống', msg);
    }
  } catch { /* ignore */ }
}

function selectPayMethod(el, method) {
  selectedMethod = method;
  document.querySelectorAll('.pay-card').forEach((c) => c.classList.remove('selected'));
  el.classList.add('selected');

  document.getElementById('momoSection').style.display = method === 'momo' ? '' : 'none';
  document.getElementById('cashSection').style.display = method === 'cash' ? '' : 'none';

  const emailReq = document.getElementById('emailRequiredMark');
  const emailInput = document.getElementById('email');
  const emailHint = document.getElementById('emailHint');

  if (method === 'momo') {
    if (emailReq) emailReq.style.display = '';
    if (emailInput) emailInput.required = true;
    if (emailHint) emailHint.textContent = 'Bắt buộc để nhận vé điện tử kèm mã QR check-in sau khi thanh toán MoMo.';
  } else {
    if (emailReq) emailReq.style.display = 'none';
    if (emailInput) emailInput.required = false;
    if (emailHint) emailHint.textContent = 'Tuỳ chọn — điền email nếu bạn muốn lưu thông tin liên hệ.';
  }

  const btn = document.getElementById('confirmBtn');
  if (!btn.disabled) btn.innerHTML = defaultSubmitLabel();
}

function getRemainingSeconds() {
  return Math.max(0, Math.ceil((expiresAtMs - Date.now()) / 1000));
}

function startCountdown() {
  if (countdownInterval) clearInterval(countdownInterval);
  updateCountdownDisplay();

  if (getRemainingSeconds() <= 0) {
    handleHoldExpired();
    return;
  }

  countdownInterval = setInterval(() => {
    const remaining = getRemainingSeconds();
    updateCountdownDisplay();

    if (remaining <= 60 && remaining > 0 && !warnedOneMinute) {
      warnedOneMinute = true;
      showToast('warning', 'Sắp hết thời gian giữ chỗ', 'Còn dưới 1 phút! Vui lòng hoàn tất xác nhận ngay.');
    }

    if (remaining <= 0) {
      clearInterval(countdownInterval);
      handleHoldExpired();
    }
  }, 1000);
}

function updateCountdownDisplay() {
  const remaining = getRemainingSeconds();
  const m = Math.floor(remaining / 60);
  const s = remaining % 60;
  const el = document.getElementById('countdownTimer');
  const bar = document.getElementById('countdownBar');
  const pct = Math.min(100, (remaining / HOLD_SECONDS) * 100);

  el.textContent = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  el.className = `countdown-timer${remaining <= 60 ? ' urgent' : ''}`;
  if (bar) {
    bar.style.width = pct + '%';
    bar.classList.toggle('urgent', remaining <= 60);
  }
}

function handleHoldExpired() {
  isExpired = true;
  document.getElementById('confirmBtn').disabled = true;
  localStorage.removeItem('smartbook_pending');
  const hint = document.getElementById('countdownHint');
  if (hint) {
    hint.textContent = 'Phiên giữ chỗ 5 phút đã kết thúc.';
    hint.style.color = 'var(--color-danger-text)';
  }
  showSlotAlert(
    'Hết thời gian giữ chỗ 5 phút',
    'Phiên đặt lịch của bạn đã hết hạn và khung giờ đã được nhả lại. Vui lòng quay lại trang lịch để chọn lại.'
  );
  showToast('error', 'Hết thời gian giữ chỗ', 'Phiên 5 phút đã hết hạn. Vui lòng chọn lại khung giờ.');
}

async function confirmBooking() {
  if (!booking) return;
  if (isExpired || getRemainingSeconds() <= 0) {
    handleHoldExpired();
    return;
  }
  if (hasSlotConflict) {
    showToast('error', 'Slot không còn trống', 'Vui lòng quay lại chọn khung giờ khác.');
    return;
  }

  const name = document.getElementById('fullName').value.trim();
  const phone = document.getElementById('phone').value.trim().replace(/\s+/g, '');
  const email = document.getElementById('email').value.trim();
  const note = document.getElementById('note').value.trim();

  if (!name) {
    showToast('error', 'Thiếu thông tin', 'Vui lòng nhập họ và tên');
    document.getElementById('fullName').focus();
    return;
  }
  if (!phone || !PHONE_RE.test(phone)) {
    showToast('error', 'SĐT không hợp lệ', 'Vui lòng nhập số điện thoại Việt Nam hợp lệ (VD: 0901234567)');
    document.getElementById('phone').focus();
    return;
  }
  if (selectedMethod === 'momo' && !EMAIL_RE.test(email)) {
    showToast('error', 'Email không hợp lệ', 'Vui lòng nhập đúng địa chỉ email để nhận vé QR sau khi thanh toán MoMo');
    document.getElementById('email').focus();
    return;
  }
  if (email && !EMAIL_RE.test(email)) {
    showToast('error', 'Email không hợp lệ', 'Địa chỉ email không đúng định dạng');
    document.getElementById('email').focus();
    return;
  }

  hideSlotAlert();
  const btn = document.getElementById('confirmBtn');
  setButtonLoading(btn, true, 'Đang giữ chỗ & tạo đơn...');

  try {
    let bookingData = null;

    if (!createdBookingId) {
      const bookingRes = await fetch('/api/bookings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          venue: { id: booking.venue.id },
          date: booking.date,
          slots: booking.slots.map((s) => ({ start: s.start, end: s.end })),
          customer: { name, phone, email, note },
          paymentMethod: selectedMethod
        })
      });

      const body = await bookingRes.json().catch(() => ({}));

      if (!bookingRes.ok) {
        const msg = body.error || body.message || `Lỗi tạo đơn đặt sân (HTTP ${bookingRes.status})`;

        if (bookingRes.status === 409) {
          hasSlotConflict = true;
          localStorage.removeItem('smartbook_pending');
          showSlotAlert(
            'Khung giờ vừa bị người khác giữ hoặc đặt',
            `${msg}. Hệ thống đã chặn đặt trùng — vui lòng quay lại chọn khung giờ trống khác.`
          );
          showToast('error', 'Slot bị người khác giữ!', msg);
          btn.innerHTML = 'Khung giờ không còn trống';
          btn.disabled = true;
          return;
        }
        if (bookingRes.status === 503) {
          showToast('warning', 'Dịch vụ giữ chỗ tạm bận', msg || 'Hệ thống giữ chỗ (Redis) tạm thời chưa sẵn sàng. Vui lòng thử lại sau ít giây.');
          setButtonLoading(btn, false);
          return;
        }
        throw new Error(msg);
      }

      bookingData = body;
      createdBookingId = body.bookingId || body.bookingCode || body.data?.bookingId;

      if (body.data && typeof body.data.total === 'number') {
        booking.total = body.data.total;
        document.getElementById('orderTotal').textContent = formatMoney(booking.total) + 'đ';
      }
      if (body.expiresAt || body.data?.expiresAt) {
        expiresAtMs = new Date(body.expiresAt || body.data.expiresAt).getTime();
        updateCountdownDisplay();
      } else if (body.holdSeconds || body.data?.holdSeconds) {
        expiresAtMs = Date.now() + Number(body.holdSeconds || body.data.holdSeconds) * 1000;
        updateCountdownDisplay();
      }
    }

    if (selectedMethod === 'momo') {
      setButtonLoading(btn, true, 'Đang tạo liên kết MoMo...');

      const momoRes = await fetch('/api/payment/create-momo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bookingId: createdBookingId,
          email
        })
      });

      const momoData = await momoRes.json().catch(() => ({}));

      if (!momoRes.ok) {
        const msg = momoData.message || momoData.error || `Lỗi tạo thanh toán MoMo (HTTP ${momoRes.status})`;
        if (momoRes.status === 409) {
          createdBookingId = null;
          if (/hết hạn|het han|chờ thanh toán/i.test(msg)) {
            clearInterval(countdownInterval);
            handleHoldExpired();
            return;
          }
          showSlotAlert('Không thể khởi tạo thanh toán MoMo', msg);
          showToast('error', 'Xung đột đơn thanh toán', msg);
          btn.disabled = true;
          btn.innerHTML = 'Vui lòng chọn lại khung giờ';
          return;
        }
        throw new Error(msg);
      }

      if (!momoData.payUrl) {
        throw new Error('Không nhận được đường dẫn thanh toán (payUrl) từ MoMo');
      }

      clearInterval(countdownInterval);
      localStorage.removeItem('smartbook_pending');
      localStorage.setItem('smartbook_momo_order', JSON.stringify({
        orderId: momoData.orderId,
        bookingId: createdBookingId,
        venue: booking.venue,
        date: booking.date,
        slots: booking.slots,
        total: momoData.amount || booking.total,
        customer: { name, phone, email }
      }));

      showToast('success', 'Đã giữ chỗ thành công!', 'Đang chuyển sang cổng thanh toán MoMo...');
      btn.innerHTML = 'Đang chuyển sang cổng MoMo...';
      setTimeout(() => { window.location.href = momoData.payUrl; }, 400);
    } else {
      clearInterval(countdownInterval);
      localStorage.removeItem('smartbook_pending');
      showConfirmModal(bookingData || { bookingCode: createdBookingId });
      setButtonLoading(btn, false);
      btn.disabled = true;
    }
  } catch (err) {
    showToast('error', 'Không thể hoàn tất đặt sân', err.message || 'Vui lòng thử lại');
    setButtonLoading(btn, false);
  }
}

function showConfirmModal(bookingData) {
  const code = bookingData?.bookingCode || bookingData?.bookingId || createdBookingId || '—';
  document.getElementById('ticketCode').textContent = code;
  document.getElementById('ticketMeta').innerHTML =
    `<div style="font-weight:700;color:var(--text-primary);font-size:0.95rem;margin-bottom:4px;">${escapeHtml(booking.venue.name)}</div>` +
    `<div>Ngày: <strong>${escapeHtml(formatDateVi(booking.date))}</strong></div>` +
    `<div>Khung giờ: <strong>${booking.slots.map((s) => `${escapeHtml(s.start)} – ${escapeHtml(s.end)}`).join(', ')}</strong></div>` +
    `<div>Tổng tiền: <strong style="color:var(--color-primary-dark);">${formatMoney(booking.total)}đ</strong></div>`;

  document.getElementById('confirmModal').classList.remove('hidden');
  showToast('success', 'Giữ lịch thành công!', `Mã đặt lịch: ${code}`);
}

function closeModal() {
  document.getElementById('confirmModal').classList.add('hidden');
}

function copyBookingCode() {
  const code = document.getElementById('ticketCode').textContent;
  if (!code || code === '—') return;
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(code)
      .then(() => showToast('success', 'Đã sao chép', `Đã copy mã ${code}`))
      .catch(() => showToast('info', 'Mã đặt lịch', code));
  } else {
    showToast('info', 'Mã đặt lịch', code);
  }
}

document.addEventListener('DOMContentLoaded', loadBooking);
