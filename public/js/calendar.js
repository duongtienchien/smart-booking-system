'use strict';

const VENUES = [
  {
    id: 'san-cau-long',
    name: 'Cầu lông',
    icon: '🏸',
    unit: 'sân',
    price: 80000,
    location: 'Nhà thi đấu A · Q.3',
    amenities: ['Thảm PVC chuẩn', 'Đèn chống chói', 'Gửi xe'],
    image: '/images/badminton.jpg'
  },
  {
    id: 'san-bong-da',
    name: 'Bóng đá',
    icon: '⚽',
    unit: 'sân',
    price: 200000,
    location: 'Sân cỏ nhân tạo · Q.3',
    amenities: ['Cỏ 7 người', 'Đèn pha đêm', 'Nước miễn phí'],
    image: '/images/football.jpg'
  },
  {
    id: 'san-bong-ro',
    name: 'Bóng rổ',
    icon: '🏀',
    unit: 'sân',
    price: 120000,
    location: 'Nhà thi đấu B · Q.3',
    amenities: ['Sàn gỗ trong nhà', 'Bảng kính', 'Phòng thay đồ'],
    image: '/images/basketball.jpg'
  },
  {
    id: 'phong-hop',
    name: 'Phòng họp',
    icon: '💼',
    unit: 'phòng',
    price: 150000,
    location: 'Tầng 2 Khu văn phòng · Q.3',
    amenities: ['Màn hình 4K', 'Wi-Fi tốc độ cao', 'Máy lạnh'],
    image: '/images/meeting.jpg'
  }
];

const HOLD_DURATION_MS = 5 * 60 * 1000;

let state = {
  selectedVenue: VENUES[0],
  selectedDate: new Date(),
  selectedSlots: [],
  calViewDate: new Date(),
  apiSlots: [],
  loadError: null,
  activeFilter: 'all',
  searchQuery: '',
  venueAvailability: {}
};

let latestFetchSeq = 0;
let latestSummarySeq = 0;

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

function filterVenues(filterId, btnEl) {
  state.activeFilter = filterId;
  document.querySelectorAll('#sportFilterBar .pill-btn').forEach((b) => b.classList.remove('active'));
  if (btnEl) btnEl.classList.add('active');
  renderVenues();

  if (filterId !== 'all') {
    const found = VENUES.find((v) => v.id === filterId);
    if (found && state.selectedVenue.id !== found.id) {
      selectVenue(found.id, false);
    }
  }
}

function onSearchVenue(value) {
  state.searchQuery = String(value || '').trim().toLowerCase();
  renderVenues();
}

function renderVenues() {
  const grid = document.getElementById('venueGrid');
  const filtered = VENUES.filter((v) => {
    const matchFilter = state.activeFilter === 'all' || v.id === state.activeFilter;
    const hay = `${v.name} ${v.location} ${v.amenities.join(' ')}`.toLowerCase();
    const matchSearch = !state.searchQuery || hay.includes(state.searchQuery);
    return matchFilter && matchSearch;
  });

  if (filtered.length === 0) {
    grid.innerHTML = '<div class="glass-card" style="grid-column:1/-1;padding:28px;text-align:center;color:var(--text-muted);">Không tìm thấy sân phù hợp với từ khoá tìm kiếm.</div>';
    return;
  }

  grid.innerHTML = filtered.map((v) => {
    const isSel = state.selectedVenue.id === v.id;
    const avail = state.venueAvailability[v.id];
    let badgeClass = '';
    let badgeText = 'Available';
    let pillClass = '';
    let pillText = 'Đang tải...';

    if (avail) {
      if (avail.maintenance) {
        badgeClass = ' maintenance';
        badgeText = 'Bảo trì';
        pillClass = ' maintenance';
        pillText = 'Tạm đóng';
      } else if (avail.available === 0) {
        badgeClass = ' full';
        badgeText = 'Hết chỗ';
        pillClass = ' full';
        pillText = `0/${avail.total} trống`;
      } else {
        badgeText = 'Available';
        pillText = `${avail.available}/${avail.total} trống`;
      }
    }

    return `
      <article class="venue-card ${isSel ? 'selected' : ''}" onclick="selectVenue('${v.id}', true)" id="venue-${v.id}">
        <div class="venue-cover">
          <img src="${v.image}" alt="${escapeHtml(v.name)}" loading="lazy" onerror="this.style.display='none'"/>
          ${isSel ? '<span class="venue-selected-pill">Đang chọn</span>' : ''}
          <span class="venue-status-badge${badgeClass}">${badgeText}</span>
        </div>
        <div class="venue-body">
          <div class="venue-title-row">
            <div class="venue-name">${v.icon} ${escapeHtml(v.name)}</div>
            <span class="venue-rating${pillClass}">${pillText}</span>
          </div>
          <div class="venue-meta">${escapeHtml(v.location)} · Theo giờ / ${escapeHtml(v.unit)}</div>
          <div class="venue-amenities">
            ${v.amenities.map((a) => `<span class="amenity-chip">${escapeHtml(a)}</span>`).join('')}
          </div>
          <div class="venue-footer">
            <div class="venue-price">${formatMoney(v.price)}đ<span>/giờ</span></div>
            <span class="venue-cta-link">${isSel ? 'Đang xem lịch' : 'Chọn lịch →'}</span>
          </div>
        </div>
      </article>`;
  }).join('');
}

function summarizeSlots(slots) {
  const total = slots.length;
  const available = slots.filter((s) => normalizeSlotStatus(s.status) === 'available').length;
  const maintenance = total > 0 && slots.every((s) => normalizeSlotStatus(s.status) === 'maintenance');
  return { total, available, maintenance };
}

async function syncOtherVenues() {
  const seq = ++latestSummarySeq;
  const dateStr = formatDateISO(state.selectedDate);
  const others = VENUES.filter((v) => v.id !== state.selectedVenue.id);

  await Promise.allSettled(others.map(async (v) => {
    const res = await fetch(`/api/slots?venueId=${encodeURIComponent(v.id)}&date=${encodeURIComponent(dateStr)}`, {
      cache: 'no-store'
    });
    if (!res.ok) return;
    const data = await res.json().catch(() => ({}));
    if (seq !== latestSummarySeq || !Array.isArray(data.slots)) return;
    if (data.slots.length > 0 && typeof data.slots[0].price === 'number') {
      v.price = data.slots[0].price;
    }
    state.venueAvailability[v.id] = summarizeSlots(data.slots);
  }));

  if (seq === latestSummarySeq) {
    renderVenues();
  }
}

function selectVenue(id, scrollToSlots = false) {
  const found = VENUES.find((v) => v.id === id);
  if (!found) return;
  state.selectedVenue = found;
  state.selectedSlots = [];
  renderVenues();
  updateSummary();
  updateVenueLabel();
  fetchSlots();
  showToast('info', 'Đã chọn địa điểm', `${state.selectedVenue.icon} ${state.selectedVenue.name} – ${formatMoney(state.selectedVenue.price)}đ/giờ`);
  if (scrollToSlots) {
    const sec = document.getElementById('bookingSection');
    if (sec && window.innerWidth < 960) {
      sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }
}

function updateVenueLabel() {
  const el = document.getElementById('venueLabel');
  if (el) {
    el.textContent = `${state.selectedVenue.icon} ${state.selectedVenue.name} • ${state.selectedVenue.location} • ${formatMoney(state.selectedVenue.price)}đ/giờ`;
  }
}

function toggleMonthCalendar() {
  const drawer = document.getElementById('monthCalendarDrawer');
  const btn = document.getElementById('toggleCalendarBtn');
  if (!drawer) return;
  const isOpen = drawer.classList.toggle('open');
  if (btn) btn.textContent = isOpen ? '✕ Đóng lịch tháng' : '📅 Lịch tháng';
}

function renderDateStrip() {
  const strip = document.getElementById('dateStrip');
  if (!strip) return;
  const today = new Date();
  const base = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const dows = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
  strip.innerHTML = '';

  for (let i = 0; i < 10; i++) {
    const d = new Date(base);
    d.setDate(base.getDate() + i);
    const isSel = isSameDay(d, state.selectedDate);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `date-pill${isSel ? ' selected' : ''}`;
    btn.innerHTML = `
      <div class="date-pill-dow">${i === 0 ? 'Hôm nay' : i === 1 ? 'Ngày mai' : dows[d.getDay()]}</div>
      <div class="date-pill-day">${String(d.getDate()).padStart(2, '0')}</div>
      <div class="date-pill-month">Th${d.getMonth() + 1}</div>`;
    btn.addEventListener('click', () => selectDate(d));
    strip.appendChild(btn);
  }
}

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
  state.calViewDate = new Date(date.getFullYear(), date.getMonth(), 1);
  state.selectedSlots = [];
  state.venueAvailability = {};
  renderVenues();
  renderDateStrip();
  renderCalendar();
  updateSummary();
  document.getElementById('displayDate').textContent = formatDateVi(date);
  fetchSlots();
  syncOtherVenues();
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

async function fetchSlots(showFeedback = false) {
  const seq = ++latestFetchSeq;
  const venueId = state.selectedVenue.id;
  const dateStr = formatDateISO(state.selectedDate);
  const timeGrid = document.getElementById('timeGrid');
  const refreshBtn = document.getElementById('refreshSlotsBtn');

  if (refreshBtn) refreshBtn.disabled = true;

  timeGrid.innerHTML = Array(10).fill(
    '<div class="time-slot" style="min-height:80px;cursor:default;background:#FFFFFF;"><div class="skeleton" style="height:14px;width:72%;margin:6px auto 8px;"></div><div class="skeleton" style="height:10px;width:48%;margin:0 auto;"></div></div>'
  ).join('');

  try {
    const res = await fetch(`/api/slots?venueId=${encodeURIComponent(venueId)}&date=${encodeURIComponent(dateStr)}`, {
      cache: 'no-store'
    });
    const data = await res.json().catch(() => ({}));
    if (seq !== latestFetchSeq) return;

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

    if (state.apiSlots.length > 0 && typeof state.apiSlots[0].price === 'number') {
      state.selectedVenue.price = state.apiSlots[0].price;
    }
    state.venueAvailability[venueId] = summarizeSlots(state.apiSlots);
    renderVenues();
    updateVenueLabel();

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

function renderTimeGrid() {
  const grid = document.getElementById('timeGrid');
  grid.innerHTML = '';

  if (state.loadError) {
    grid.innerHTML = `
      <div class="slots-error">
        <div style="font-size:1.8rem;margin-bottom:8px;">⚠️</div>
        <div style="font-weight:700;color:var(--text-primary);margin-bottom:4px;">Không tải được lịch đặt sân</div>
        <div style="font-size:0.85rem;margin-bottom:14px;">${escapeHtml(state.loadError)}</div>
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

    if (isSelected) {
      badge = '<span class="slot-badge selected">✓ Đã chọn</span>';
    } else if (status === 'holding') {
      badge = '<span class="slot-badge holding">Đang giữ</span>';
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
    showToast('success', 'Đã chọn khung giờ', `${start} – ${end} đã được thêm vào đơn`);
  }
  renderTimeGrid();
  updateSummary();
}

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
      <div style="display:flex;align-items:center;gap:8px;">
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
  setTimeout(() => { window.location.href = '/checkout.html'; }, 400);
}

window.addEventListener('pageshow', (e) => {
  if (e.persisted) fetchSlots();
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') fetchSlots();
});

function init() {
  renderVenues();
  renderDateStrip();
  renderCalendar();
  updateSummary();
  updateVenueLabel();
  document.getElementById('displayDate').textContent = formatDateVi(state.selectedDate);
  fetchSlots();
  syncOtherVenues();
}

init();
