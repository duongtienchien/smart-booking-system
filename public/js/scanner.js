/* =====================================================
   scanner.js — Smart Booking System
   Handles: Camera access, QR scan via html5-qrcode (camera & image file),
            Check-in via POST /api/checkin { token } (JWT thô, không JSON.parse),
            History tracking & stats
   ===================================================== */

'use strict';

// ---- State ----
let html5QrCode = null;
let isScanning = false;
let flashOn = false;
let currentCameraIndex = 0;
let availableCameras = [];
let scanHistory = [];
let stats = { total: 0, success: 0, fail: 0 };

try {
  scanHistory = JSON.parse(localStorage.getItem('smartbook_scan_history') || '[]');
  if (!Array.isArray(scanHistory)) scanHistory = [];
} catch {
  scanHistory = [];
}

// ---- Utility ----
function escapeHtml(str) {
  return String(str ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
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
  setTimeout(() => { t.classList.add('removing'); setTimeout(() => t.remove(), 350); }, 4000);
}

function formatTime(d) {
  return d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function formatDateTimeVi(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString('vi-VN', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', second: '2-digit'
  });
}

function shortenToken(t) {
  const s = String(t || '');
  return s.length > 26 ? `${s.slice(0, 14)}…${s.slice(-8)}` : s;
}

/**
 * Tách chuỗi itemName từ paymentRoutes: "Cầu lông · 13/12/2026 · 08:00-09:00"
 */
function parseItemName(itemName) {
  const raw = String(itemName || '').trim();
  if (!raw) return { venue: '—', date: '—', slots: '—' };
  const parts = raw.split(' · ').map((p) => p.trim()).filter(Boolean);
  if (parts.length >= 3) {
    return { venue: parts[0], date: parts[1], slots: parts.slice(2).join(', ') };
  }
  return { venue: raw, date: '—', slots: '—' };
}

function updateStats() {
  document.getElementById('statTotal').textContent   = stats.total;
  document.getElementById('statSuccess').textContent = stats.success;
  document.getElementById('statFail').textContent    = stats.fail;
}

// ---- Camera Init ----
async function initCameras() {
  const sel = document.getElementById('cameraSelect');
  if (typeof Html5Qrcode === 'undefined') {
    sel.innerHTML = '<option value="">Không tải được thư viện quét QR</option>';
    return;
  }
  try {
    const devices = await Html5Qrcode.getCameras();
    availableCameras = devices;
    sel.innerHTML = '';
    if (devices.length === 0) {
      sel.innerHTML = '<option value="">Không tìm thấy camera</option>';
      return;
    }
    devices.forEach((d, i) => {
      const opt = document.createElement('option');
      opt.value = d.id;
      opt.textContent = d.label || `Camera ${i + 1}`;
      sel.appendChild(opt);
    });
    // Ưu tiên camera sau trên điện thoại
    const backIdx = devices.findIndex((d) => /back|rear|environment/i.test(d.label));
    if (backIdx >= 0) {
      sel.selectedIndex = backIdx;
      currentCameraIndex = backIdx;
    }
    document.getElementById('switchBtn').style.display = devices.length > 1 ? '' : 'none';
  } catch (e) {
    sel.innerHTML = '<option value="">Chưa cấp quyền camera</option>';
    showToast('warning', 'Camera chưa sẵn sàng', 'Bạn vẫn có thể quét từ ảnh QR hoặc dán chuỗi JWT thủ công.');
  }
}

// ---- Start Scanner ----
async function startScanner() {
  if (isScanning) return;
  const sel = document.getElementById('cameraSelect');
  const cameraId = sel.value;
  if (!cameraId) {
    showToast('warning', 'Chưa có camera', 'Không tìm thấy camera. Hãy dùng nút "Quét từ ảnh" hoặc nhập mã thủ công.');
    return;
  }

  html5QrCode = new Html5Qrcode('qrScanner', { verbose: false });
  const config = { fps: 15, qrbox: { width: 200, height: 200 }, aspectRatio: 4 / 3, disableFlip: false };

  try {
    await html5QrCode.start(cameraId, config, onScanSuccess, onScanFailure);
    isScanning = true;

    document.getElementById('startBtn').style.display = 'none';
    document.getElementById('stopBtn').style.display = '';
    document.getElementById('flashBtn').style.display = '';
    document.getElementById('switchBtn').style.display = availableCameras.length > 1 ? '' : 'none';
    document.getElementById('scanOverlay').style.display = '';
    document.getElementById('scannerBox').classList.add('active-scanning');
    showToast('success', 'Camera đã bật', 'Đang quét mã QR vé...');
  } catch (e) {
    showToast('error', 'Không thể bật camera', e.message || 'Kiểm tra quyền truy cập camera trên trình duyệt');
  }
}

// ---- Stop Scanner ----
async function stopScanner() {
  if (!html5QrCode || !isScanning) return;
  try {
    await html5QrCode.stop();
    html5QrCode.clear();
  } catch { /* ignore */ }
  isScanning = false;
  flashOn = false;

  document.getElementById('startBtn').style.display = '';
  document.getElementById('stopBtn').style.display = 'none';
  document.getElementById('flashBtn').style.display = 'none';
  document.getElementById('switchBtn').style.display = 'none';
  document.getElementById('scannerBox').classList.remove('active-scanning');
  document.getElementById('qrScanner').innerHTML = '';
  showToast('info', 'Camera đã tắt', 'Scanner đã dừng');
}

// ---- Switch Camera ----
async function switchCamera() {
  if (availableCameras.length < 2) return;
  currentCameraIndex = (currentCameraIndex + 1) % availableCameras.length;
  const newCam = availableCameras[currentCameraIndex];
  document.getElementById('cameraSelect').value = newCam.id;
  await stopScanner();
  setTimeout(startScanner, 300);
}

// ---- Flash Toggle ----
async function toggleFlash() {
  if (!html5QrCode || !isScanning) return;
  try {
    flashOn = !flashOn;
    await html5QrCode.applyVideoConstraints({ advanced: [{ torch: flashOn }] });
    document.getElementById('flashBtn').textContent = flashOn ? '💡' : '🔦';
    showToast('info', flashOn ? 'Đèn flash đã bật' : 'Đèn flash đã tắt', '');
  } catch {
    flashOn = !flashOn;
    showToast('warning', 'Flash không hỗ trợ', 'Thiết bị không hỗ trợ điều khiển đèn flash');
  }
}

// ---- Scan from uploaded QR image file (rất tiện khi test/demo không có webcam) ----
function triggerImageScan() {
  const input = document.getElementById('qrImageInput');
  if (input) input.click();
}

async function handleImageScan(event) {
  const file = event.target.files && event.target.files[0];
  event.target.value = '';
  if (!file) return;

  if (typeof Html5Qrcode === 'undefined') {
    showToast('error', 'Thiếu thư viện', 'Không tải được html5-qrcode để đọc ảnh.');
    return;
  }

  try {
    if (isScanning) await stopScanner();
    const fileScanner = new Html5Qrcode('qrFileTemp', { verbose: false });
    const decodedText = await fileScanner.scanFile(file, false);
    fileScanner.clear();
    playBeep(440, 100);
    processQRCode(decodedText);
  } catch (e) {
    showToast('error', 'Không đọc được mã QR', 'Không tìm thấy mã QR hợp lệ trong ảnh đã chọn.');
  }
}

// ---- On Scan Success ----
let lastScanned = '';
let lastScannedTime = 0;

function onScanSuccess(decodedText) {
  const now = Date.now();
  // Chống quét lặp cùng 1 mã trong 3 giây
  if (decodedText === lastScanned && now - lastScannedTime < 3000) return;
  lastScanned = decodedText;
  lastScannedTime = now;

  playBeep(440, 100);
  processQRCode(decodedText);
}

function onScanFailure() {
  // Bỏ qua lỗi từng khung hình camera khi chưa thấy QR
}

// ---- Process QR — gửi nguyên chuỗi JWT lên POST /api/checkin { token } ----
async function processQRCode(raw) {
  const token = String(raw || '').trim();
  if (!token) return;

  stats.total++;
  updateStats();

  showScanResult('info', shortenToken(token), null, 'Đang xác minh vé với máy chủ...');

  try {
    const res = await AdminAuth.fetch('/api/checkin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token })
    });

    const data = await res.json().catch(() => ({}));

    // Nếu 401 do hết phiên đăng nhập admin (không có data.result) -> AdminAuth đã logout
    if (res.status === 401 && !data.result) {
      showScanResult('error', 'Phiên đăng nhập hết hạn', null, data.message || 'Vui lòng đăng nhập lại');
      return;
    }

    // Backend trả về: result ∈ OK | ALREADY_USED | NOT_PAID | EXPIRED | INVALID | NOT_FOUND
    const result = data.result || (res.ok ? 'OK' : 'INVALID');
    const displayCode = data.code || shortenToken(token);

    if (result === 'OK') {
      const parsed = parseItemName(data.itemName);
      showScanResult('success', displayCode, {
        venue:       parsed.venue,
        date:        parsed.date,
        slots:       parsed.slots,
        customer:    data.customerName || 'Khách hàng',
        checkedInAt: formatDateTimeVi(data.checkedInAt)
      }, data.message || 'Check-in thành công!');
      stats.success++;
      addHistory(displayCode, true, `${data.customerName || 'Khách'} · ${parsed.venue}`);
      showToast('success', 'Check-in thành công!', `${displayCode} – ${data.customerName || parsed.venue}`);
      playBeep(880, 200);
    } else if (result === 'ALREADY_USED') {
      showScanResult('warning', displayCode, {
        noteLabel: 'Đã check-in lúc',
        noteValue: formatDateTimeVi(data.checkedInAt)
      }, data.message || 'Vé đã được sử dụng!');
      stats.fail++;
      addHistory(displayCode, false, 'Vé đã sử dụng trước đó');
      showToast('warning', 'Vé đã được dùng!', `Mã ${displayCode} đã check-in lúc ${formatDateTimeVi(data.checkedInAt)}`);
      playBeep(300, 180);
    } else if (result === 'NOT_PAID') {
      showScanResult('error', displayCode, null, data.message || 'Đơn hàng chưa thanh toán!');
      stats.fail++;
      addHistory(displayCode, false, 'Chưa thanh toán');
      showToast('error', 'Chưa thanh toán', data.message || 'Đơn hàng chưa hoàn tất thanh toán');
      playBeep(240, 200);
    } else if (result === 'EXPIRED') {
      showScanResult('error', shortenToken(token), null, data.message || 'Vé đã hết hạn!');
      stats.fail++;
      addHistory(shortenToken(token), false, 'Vé hết hạn');
      showToast('error', 'Vé đã hết hạn', data.message || 'Mã QR vé đã quá hạn sử dụng');
      playBeep(240, 200);
    } else if (result === 'NOT_FOUND') {
      showScanResult('error', displayCode, null, data.message || 'Không tìm thấy đơn đặt sân!');
      stats.fail++;
      addHistory(displayCode, false, 'Không tìm thấy đơn');
      showToast('error', 'Không tìm thấy đơn', data.message || `Mã ${displayCode} không tồn tại trong hệ thống`);
      playBeep(240, 200);
    } else {
      showScanResult('error', shortenToken(token), null, data.message || 'Mã QR không hợp lệ!');
      stats.fail++;
      addHistory(shortenToken(token), false, 'QR không hợp lệ');
      showToast('error', 'Mã QR không hợp lệ', data.message || 'Chữ ký vé sai hoặc mã không đúng định dạng JWT');
      playBeep(240, 200);
    }
  } catch (err) {
    console.error('[scanner] checkin error:', err);
    showScanResult('error', shortenToken(token), null, 'Lỗi kết nối máy chủ');
    stats.fail++;
    addHistory(shortenToken(token), false, 'Lỗi kết nối server');
    showToast('error', 'Lỗi kết nối', 'Không thể gửi yêu cầu check-in. Kiểm tra server đang chạy.');
  }

  updateStats();
  saveScanHistory();
}

// ---- Show Result ----
function resetScanResult() {
  document.getElementById('scanResultArea').innerHTML =
    '<div class="scanner-placeholder"><div class="ph-icon">🔍</div><div style="font-weight:600;">Sẵn sàng quét mã tiếp theo</div><div style="font-size:0.82rem;margin-top:6px;">Đưa mã QR vé vào camera hoặc tải ảnh QR</div></div>';
}

function showScanResult(type, code, data, statusText) {
  const area = document.getElementById('scanResultArea');
  const icons  = { success: '✅', error: '❌', warning: '⚠️', info: '⏳' };
  const titles = {
    success: 'Check-in thành công!',
    error:   'Không hợp lệ!',
    warning: 'Vé đã sử dụng!',
    info:    'Đang xử lý...'
  };

  let details = '';
  if (data && data.noteLabel) {
    details = `
      <div class="scan-detail-grid" style="margin-top:16px;">
        <div class="scan-detail-item">
          <div class="scan-detail-label">Mã đơn</div>
          <div class="scan-detail-value" style="word-break:break-all;">${escapeHtml(code)}</div>
        </div>
        <div class="scan-detail-item">
          <div class="scan-detail-label">${escapeHtml(data.noteLabel)}</div>
          <div class="scan-detail-value">${escapeHtml(data.noteValue)}</div>
        </div>
      </div>`;
  } else if (data) {
    details = `
      <div class="scan-detail-grid" style="margin-top:16px;">
        <div class="scan-detail-item">
          <div class="scan-detail-label">Mã đặt lịch</div>
          <div class="scan-detail-value" style="font-variant-numeric:tabular-nums;word-break:break-all;">${escapeHtml(code)}</div>
        </div>
        <div class="scan-detail-item">
          <div class="scan-detail-label">Sân / Phòng</div>
          <div class="scan-detail-value">${escapeHtml(data.venue)}</div>
        </div>
        <div class="scan-detail-item">
          <div class="scan-detail-label">Ngày</div>
          <div class="scan-detail-value">${escapeHtml(data.date)}</div>
        </div>
        <div class="scan-detail-item">
          <div class="scan-detail-label">Khung giờ</div>
          <div class="scan-detail-value">${escapeHtml(data.slots)}</div>
        </div>
        <div class="scan-detail-item">
          <div class="scan-detail-label">Khách hàng</div>
          <div class="scan-detail-value">${escapeHtml(data.customer)}</div>
        </div>
        <div class="scan-detail-item">
          <div class="scan-detail-label">Giờ check-in</div>
          <div class="scan-detail-value">${escapeHtml(data.checkedInAt || formatTime(new Date()))}</div>
        </div>
      </div>`;
  } else {
    details = `<div style="text-align:center;margin-top:12px;font-size:0.84rem;color:var(--text-muted);">Dữ liệu quét: <strong style="color:var(--text-primary);word-break:break-all;">${escapeHtml(code)}</strong></div>`;
  }

  const confirmBtn = type === 'success'
    ? '<button class="btn btn-success w-full btn-sm" type="button" style="margin-top:16px;" onclick="resetScanResult()">✅ Xác nhận &amp; Quét tiếp</button>'
    : '';

  area.innerHTML = `
    <div class="scan-result ${type}">
      <div class="scan-status-icon">${icons[type] || '📢'}</div>
      <div class="scan-status-title">${escapeHtml(statusText || titles[type])}</div>
      <div style="text-align:center;margin-top:6px;font-size:0.8rem;color:var(--text-muted);">${formatTime(new Date())}</div>
      ${details}
      ${confirmBtn}
    </div>`;
}

// ---- History ----
function addHistory(code, success, desc) {
  const entry = { code, success, desc, time: new Date().toISOString() };
  scanHistory.unshift(entry);
  if (scanHistory.length > 50) scanHistory = scanHistory.slice(0, 50);
  renderHistory();
  saveScanHistory();
}

function renderHistory() {
  const list = document.getElementById('historyList');
  if (scanHistory.length === 0) {
    list.innerHTML = '<div style="text-align:center;color:var(--text-muted);padding:20px;font-size:0.85rem;">Chưa có lịch sử quét</div>';
    return;
  }
  list.innerHTML = '<div class="history-list">' + scanHistory.slice(0, 15).map((h) => {
    const t = new Date(h.time);
    return `<div class="history-item">
      <div class="history-icon ${h.success ? 'success' : 'error'}">${h.success ? '✅' : '❌'}</div>
      <div style="min-width:0;flex:1;">
        <div class="history-code" style="word-break:break-all;">${escapeHtml(h.code)}</div>
        <div class="history-meta">${escapeHtml(h.desc)}</div>
      </div>
      <div class="history-time">${formatTime(t)}</div>
    </div>`;
  }).join('') + '</div>';
}

function clearHistory() {
  scanHistory = [];
  stats = { total: 0, success: 0, fail: 0 };
  localStorage.removeItem('smartbook_scan_history');
  renderHistory();
  updateStats();
  showToast('info', 'Đã xóa lịch sử', 'Lịch sử check-in đã được làm sạch');
}

function saveScanHistory() {
  localStorage.setItem('smartbook_scan_history', JSON.stringify(scanHistory));
}

// ---- Manual Check (giữ nguyên hoa/thường vì JWT là case-sensitive) ----
function manualCheck() {
  const input = document.getElementById('manualCode');
  const token = input.value.trim();
  if (!token) {
    showToast('warning', 'Chưa nhập mã', 'Vui lòng dán chuỗi JWT từ mã QR vé');
    return;
  }
  input.value = '';
  processQRCode(token);
}

// ---- Audio Beep ----
function playBeep(freq, dur) {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.25, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + dur / 1000);
    osc.start(ctx.currentTime);
    osc.stop(ctx.currentTime + dur / 1000);
  } catch { /* AudioContext not supported */ }
}

// ---- Init ----
document.addEventListener('DOMContentLoaded', () => {
  initCameras();
  renderHistory();
  stats.total   = scanHistory.length;
  stats.success = scanHistory.filter((h) => h.success).length;
  stats.fail    = scanHistory.filter((h) => !h.success).length;
  updateStats();
});
