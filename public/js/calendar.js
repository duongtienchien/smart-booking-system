/* =====================================================
   calendar.js — Smart Booking System
   Handles: Venue selection, mini-calendar, real-time slot grid
            from GET /api/slots, booking summary, 5-min hold handoff
   ===================================================== */

'use strict';

// ---- Data (metadata hiển thị; giá & trạng thái khung giờ lấy thật từ GET /api/slots) ----
const VENUES = [
  { id: 'san-cau-long', name: 'Cầu lông',  icon: '🏸', unit: 'sân',   price: 80000,  color: '#22C55E' },
  { id: 'san-bong-da',  name: 'Bóng đá',   icon: '⚽', unit: 'sân',   price: 200000, color: '#F59E0B' },
  { id: 'san-bong-ro',  name: 'Bóng rổ',   icon: '🏀', unit: 'sân',   price: 120000, color: '#EF4444' },
  { id: 'phong-hop',    name: 'Phòng họp', icon: '💼', unit: 'phòng', price: 150000, color: '#38BDF8' }
];

const HOLD_DURATION_MS = 5 * 60 * 1000; // 5 phút giữ chỗ

// ---- State ----
let state = {
  selectedVenue: VENUES[0],
  selectedDate: new Date(),
  selectedSlots: [],        // [{ start, end, price }]
  calViewDate: new Date(),  // tháng đang xem trên mini-calendar
  apiSlots: [],             // danh sách slot thật từ GET /api/slots
  loadError: null
};

let latestFetchSeq = 0;

// ---- Utility ----
function formatMoney(n) {
  return Number(n || 0).toLocaleString('vi-VN');
}

function formatDateISO(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatDateVi(d) {
  const days = ['Chủ nhật', 'Thứ hai', 'Thứ ba', 'Thứ tư', 'Thứ năm', 'Thứ sáu', 'Thứ bảy'];
  return `${days[d.getDay()]}, ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
}

function isSameDay(a, b) {
  return a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();
}

function escapeHtml(str) {
  return String(str ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

function normalizeSlotStatus(raw) {
  const s = String(raw || 'available').toLowerCase();
  if (['holding', 'held', 'locked', 'pending', 'reserved'].includes(s)) return 'holding';
  if (['booked', 'paid', 'checked_in'].includes(s)) return 'booked';
  if (['maintenance', 'closed', 'inactive'].includes(s)) return 'maintenance';
  return 'available';
}

function showToast(type, title, msg) {
  const icons = { success: '✅', error: '❌', warning: '⚠️', info: 'ℹ️' };
  const tc = document.getElementById('toastContainer');
  if (!tc) return;
  const t = document.createElement('div');
  t.className = `toast toast-${type}`;
  t.innerHTML = `<div class="toast-icon">${icons[type] || '📢'}</div>
    <div class="toast-body"><div class="toast-title">${escapeHtml(title)}</div><div class="toast-msg">${escapeHtml(msg)}</div></div>`;
  tc.appendChild(t);
  setTimeout(() => { t.classList.add('removing'); setTimeout(() => t.remove(), 350); }, 3500);
}

// ---- Venue Render ----
function renderVenues() {
  const grid = document.getElementById('venueGrid');
  grid.innerHTML = VENUES.map((v) => `
    <div class="glass-card venue-card ${state.selectedVenue.id === v.id ? 'selected' : ''}"
         onclick="selectVenue('${v.id}')" id="venue-${v.id}">
      <div class="venue-icon">${v.icon}</div>
      <div class="venue-name">${escapeHtml(v.name)}</div>
      <div class="venue-meta">Theo giờ / ${escapeHtml(v.unit)}</div>
      <div class="venue-price">${formatMoney(v.price)}đ/h</div>
    </div>
  `).join('');
}

function selectVenue(id) {
  const found = VENUES.find((v) => v.id === id);
  if (!found) return;
  state.selectedVenue = found;
  state.selectedSlots = [];
  renderVenues();
  updateSummary();
  updateVenueLabel();
  fetchSlots();
  showToast('info', 'Đã chọn sân', `${state.selectedVenue.icon} ${state.selectedVenue.name} – ${formatMoney(state.selectedVenue.price)}đ/giờ`);
}

function updateVenueLabel() {
  const el = document.getElementById('venueLabel');
  if (el) {
    el.textContent = `${state.selectedVenue.icon} ${state.selectedVenue.name} • ${formatMoney(state.selectedVenue.price)}đ/giờ`;
  }
}

// ---- Mini Calendar ----
function renderCalendar() {
  const d = state.calViewDate;
  const title = document.getElementById('calMonthTitle');
  title.textContent = `Tháng ${d.getMonth() + 1}/${d.getFullYear()}`;

  const grid = document.getElementById('calDayGrid');
  grid.innerHTML = '';
  const today = new Date();
  const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const firstDay = new Date(d.getFullYear(), d.getMonth(), 1);
  const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0);
  const startDow = firstDay.getDay();

  for (let i = 0; i < startDow; i++) {
    const el = document.createElement('div');
    el.className = 'cal-day empty';
    grid.appendChild(el);
  }

  for (let day = 1; day <= lastDay.getDate(); day++) {
    const date = new Date(d.getFullYear(), d.getMonth(), day);
    const el = document.createElement('div');
    el.textContent = day;
    const isToday = isSameDay(date, today);
    const isSel = isSameDay(date, state.selectedDate);
    const isPast = date < todayStart;
    el.className = `cal-day${isToday ? ' today' : ''}${isSel ? ' selected' : ''}${isPast ? ' past' : ''}`;
    if (!isPast) {
      el.addEventListener('click', () => selectDate(date));
    }
    grid.appendChild(el);
  }
}

function selectDate(date) {
  state.selectedDate = date;
  state.selectedSlots = [];
  renderCalendar();
  updateSummary();
  document.getElementById('displayDate').textContent = formatDateVi(date);
  fetchSlots();
}

document.getElementById('prevMonth').addEventListener('click', () => {
  const d = state.calViewDate;
  state.calViewDate = new Date(d.getFullYear(), d.getMonth() - 1, 1);
  renderCalendar();
});

document.getElementById('nextMonth').addEventListener('click', () => {
  const d = state.calViewDate;
  state.calViewDate = new Date(d.getFullYear(), d.getMonth() + 1, 1);
  renderCalendar();
});

// ---- Fetch real slot status from GET /api/slots ----
async function fetchSlots(showFeedback = false) {
  const seq = ++latestFetchSeq;
  const venueId = state.selectedVenue.id;
  const dateStr = formatDateISO(state.selectedDate);
  const timeGrid = document.getElementById('timeGrid');
  const refreshBtn = document.getElementById('refreshSlotsBtn');

  if (refreshBtn) refreshBtn.disabled = true;

  // Loading skeleton
  timeGrid.innerHTML = Array(10).fill(
    '<div class="time-slot available" style="min-height:78px;cursor:default;"><div class="skeleton" style="height:14px;width:72%;margin:6px auto 8px;border-radius:4px;"></div><div class="skeleton" style="height:10px;width:48%;margin:0 auto;border-radius:4px;"></div></div>'
  ).join('');

  try {
    const res = await fetch(`/api/slots?venueId=${encodeURIComponent(venueId)}&date=${encodeURIComponent(dateStr)}`, {
      cache: 'no-store'
    });
    const data = await res.json().catch(() => ({}));
    if (seq !== latestFetchSeq) return; // bỏ kết quả cũ nếu user vừa đổi sân/ngày

    if (!res.ok) {
      throw new Error(data.error || data.message || `Không thể tải lịch (HTTP ${res.status})`);
    }

    state.loadError = null;
    state.apiSlots = (data.slots || []).map((s) => ({
      start: s.start,
      end: s.end,
      status: normalizeSlotStatus(s.status),
      price: typeof s.price === 'number' ? s.price : state.selectedVenue.price
    }));

    // Đồng bộ giá thật từ DB về card sân
    if (state.apiSlots.length > 0 && typeof state.apiSlots[0].price === 'number') {
      if (state.selectedVenue.price !== state.apiSlots[0].price) {
        state.selectedVenue.price = state.apiSlots[0].price;
        renderVenues();
        updateVenueLabel();
      }
    }

    // Nếu slot user đang chọn vừa bị người khác đặt hoặc giữ chỗ -> bỏ chọn và báo ngay
    const statusMap = new Map(state.apiSlots.map((s) => [s.start, s.status]));
    const conflictSlots = state.selectedSlots.filter((s) => statusMap.get(s.start) !== 'available');
    if (conflictSlots.length > 0) {
      state.selectedSlots = state.selectedSlots.filter((s) => statusMap.get(s.start) === 'available');
      const labels = conflictSlots.map((s) => `${s.start}–${s.end}`).join(', ');
      showToast('warning', 'Slot vừa thay đổi trạng thái', `Khung giờ ${labels} vừa có người khác đặt hoặc giữ chỗ.`);
      updateSummary();
    }

    if (showFeedback) {
      showToast('info', 'Đã cập nhật lịch', `Lịch ${state.selectedVenue.name} ngày ${formatDateVi(state.selectedDate)} là mới nhất.`);
    }
  } catch (err) {
    if (seq !== latestFetchSeq) return;
    console.error('[calendar] fetchSlots error:', err);
    state.apiSlots = [];
    state.loadError = err.message || 'Không kết nối được server';
    showToast('error', 'Lỗi tải lịch sân', state.loadError);
  } finally {
    if (seq === latestFetchSeq) {
      if (refreshBtn) refreshBtn.disabled = false;
      renderTimeGrid();
    }
  }
}

// ---- Time Grid ----
function renderTimeGrid() {
  const grid = document.getElementById('timeGrid');
  grid.innerHTML = '';

  if (state.loadError) {
    grid.innerHTML = `
      <div class="slots-error">
        <div style="font-size:2rem;margin-bottom:8px;">⚠️</div>
        <div style="font-weight:700;color:var(--text-primary);margin-bottom:4px;">Không tải được lịch đặt sân</div>
        <div style="font-size:0.85rem;margin-bottom:16px;">${escapeHtml(state.loadError)}</div>
        <button class="btn btn-primary btn-sm" type="button" onclick="fetchSlots(true)">↻ Thử tải lại</button>
      </div>`;
    return;
  }

  if (state.apiSlots.length === 0) {
    grid.innerHTML = '<div class="slots-error">Không có khung giờ nào cho ngày này.</div>';
    return;
  }

  state.apiSlots.forEach((slot) => {
    const status = slot.status;
    const isSelected = status === 'available' && state.selectedSlots.some((s) => s.start === slot.start);
    const el = document.createElement('div');
    el.className = `time-slot ${isSelected ? 'selected' : status}`;

    let badge = '';
    let subText = `${formatMoney(slot.price)}đ`;
    let priceClass = 'available';

    if (status === 'holding') {
      badge = '<span class="slot-badge holding">⏳ Đang giữ</span>';
      subText = 'Người khác giữ';
      priceClass = 'holding';
    } else if (status === 'booked') {
      badge = '<span class="slot-badge booked">Đã đặt</span>';
      subText = 'Hết chỗ';
      priceClass = '';
    } else if (status === 'maintenance') {
      badge = '<span class="slot-badge maintenance">Bảo trì</span>';
      subText = 'Tạm đóng';
      priceClass = '';
    }

    el.innerHTML = `${badge}
      <span class="slot-time">${slot.start} – ${slot.end}</span>
      <span class="slot-duration">1 giờ</span>
      <span class="slot-price ${priceClass}">${subText}</span>`;

    if (status === 'available') {
      el.addEventListener('click', () => toggleSlot(slot.start, slot.end, slot.price));
    } else if (status === 'holding') {
      el.addEventListener('click', () => {
        showToast('warning', 'Slot đang được giữ chỗ', `Khung giờ ${slot.start} – ${slot.end} hiện đang có người khác giữ (tối đa 5 phút). Vui lòng chọn giờ khác hoặc thử lại sau.`);
      });
    } else if (status === 'booked') {
      el.addEventListener('click', () => {
        showToast('error', 'Khung giờ đã được đặt', `Khung giờ ${slot.start} – ${slot.end} đã có khách đặt. Vui lòng chọn khung giờ trống.`);
      });
    } else if (status === 'maintenance') {
      el.addEventListener('click', () => {
        showToast('warning', 'Sân đang bảo trì', `Khung giờ ${slot.start} – ${slot.end} tạm ngừng phục vụ.`);
      });
    }

    grid.appendChild(el);
  });
}

function toggleSlot(start, end, price) {
  const idx = state.selectedSlots.findIndex((s) => s.start === start);
  if (idx >= 0) {
    state.selectedSlots.splice(idx, 1);
    showToast('warning', 'Bỏ chọn', `Khung giờ ${start} – ${end} đã được bỏ chọn`);
  } else {
    if (state.selectedSlots.length >= 4) {
      showToast('error', 'Giới hạn đặt', 'Bạn chỉ có thể chọn tối đa 4 khung giờ mỗi lần');
      return;
    }
    state.selectedSlots.push({ start, end, price: price || state.selectedVenue.price });
    state.selectedSlots.sort((a, b) => a.start.localeCompare(b.start));
    showToast('success', 'Đã chọn', `Khung giờ ${start} – ${end} đã được thêm`);
  }
  renderTimeGrid();
  updateSummary();
}

// ---- Summary ----
function updateSummary() {
  const empty = document.getElementById('summaryEmpty');
  const items = document.getElementById('summaryItems');
  const total = document.getElementById('summaryTotal');
  const bookBtn = document.getElementById('bookBtn');
  const totalEl = document.getElementById('totalAmount');

  if (state.selectedSlots.length === 0) {
    empty.style.display = '';
    items.style.display = 'none';
    total.style.display = 'none';
    bookBtn.style.display = 'none';
    return;
  }
  empty.style.display = 'none';
  items.style.display = '';
  total.style.display = '';
  bookBtn.style.display = '';

  items.innerHTML = state.selectedSlots.map((s) => `
    <div class="summary-item">
      <div>
        <div class="si-label">${state.selectedVenue.icon} ${escapeHtml(state.selectedVenue.name)}</div>
        <div style="font-size:0.78rem;color:var(--text-muted);">${escapeHtml(formatDateVi(state.selectedDate))} • ${s.start}–${s.end}</div>
      </div>
      <div style="display:flex;align-items:center;gap:10px;">
        <div class="si-value">${formatMoney(s.price)}đ</div>
        <button class="si-remove" type="button" onclick="removeSlot('${s.start}')" title="Xóa">✕</button>
      </div>
    </div>
  `).join('');

  const totalVal = state.selectedSlots.reduce((acc, s) => acc + s.price, 0);
  totalEl.innerHTML = `${formatMoney(totalVal)} <span>đ</span>`;
}

function removeSlot(start) {
  state.selectedSlots = state.selectedSlots.filter((s) => s.start !== start);
  renderTimeGrid();
  updateSummary();
}

// ---- Checkout navigation ----
function proceedToCheckout() {
  if (state.selectedSlots.length === 0) {
    showToast('warning', 'Chưa chọn giờ', 'Vui lòng chọn ít nhất 1 khung giờ');
    return;
  }
  const now = Date.now();
  const booking = {
    venue: {
      id: state.selectedVenue.id,
      name: state.selectedVenue.name,
      icon: state.selectedVenue.icon,
      unit: state.selectedVenue.unit,
      price: state.selectedVenue.price
    },
    date: formatDateISO(state.selectedDate),
    slots: state.selectedSlots.map((s) => ({ start: s.start, end: s.end, price: s.price })),
    total: state.selectedSlots.reduce((a, s) => a + s.price, 0),
    createdAt: new Date(now).toISOString(),
    expiresAt: now + HOLD_DURATION_MS
  };
  localStorage.setItem('smartbook_pending', JSON.stringify(booking));
  showToast('success', 'Chuyển hướng...', 'Đang đến trang thanh toán (giữ chỗ 5 phút)');
  setTimeout(() => { window.location.href = '/checkout.html'; }, 450);
}

// Tự động cập nhật lại lịch thật khi quay lại từ trang thanh toán / tab khác
window.addEventListener('pageshow', (e) => {
  if (e.persisted) fetchSlots();
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') fetchSlots();
});

// ---- Init ----
function init() {
  renderVenues();
  renderCalendar();
  updateSummary();
  updateVenueLabel();
  document.getElementById('displayDate').textContent = formatDateVi(state.selectedDate);
  fetchSlots();
}

init();
