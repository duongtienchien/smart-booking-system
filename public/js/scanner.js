/* =====================================================
   scanner.js � Smart Booking System
   Handles: Camera access, QR scan via html5-qrcode,
            Check-in validation, history tracking, stats
   ===================================================== */

'use strict';

// ---- State ----
let html5QrCode = null;
let isScanning = false;
let flashOn = false;
let currentCameraIndex = 0;
let availableCameras = [];
let scanHistory = JSON.parse(localStorage.getItem('smartbook_scan_history') || '[]');
let stats = { total: 0, success: 0, fail: 0 };


// ---- Utility ----
function showToast(type, title, msg) {
  const icons = { success: '?', error: '?', warning: '??', info: '??' };
  const tc = document.getElementById('toastContainer');
  const t = document.createElement('div');
  t.className = `toast toast-${type}`;
  t.innerHTML = `<div class="toast-icon">${icons[type] || '??'}</div>
    <div class="toast-body"><div class="toast-title">${title}</div><div class="toast-msg">${msg}</div></div>`;
  tc.appendChild(t);
  setTimeout(() => { t.classList.add('removing'); setTimeout(() => t.remove(), 350); }, 4000);
}

function formatTime(d) {
  return d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function updateStats() {
  document.getElementById('statTotal').textContent   = stats.total;
  document.getElementById('statSuccess').textContent = stats.success;
  document.getElementById('statFail').textContent    = stats.fail;
}

// ---- Camera Init ----
async function initCameras() {
  try {
    const devices = await Html5Qrcode.getCameras();
    availableCameras = devices;
    const sel = document.getElementById('cameraSelect');
    sel.innerHTML = '';
    if(devices.length === 0) {
      sel.innerHTML = '<option>Kh�ng t�m th?y camera</option>';
      return;
    }
    devices.forEach((d, i) => {
      const opt = document.createElement('option');
      opt.value = d.id;
      opt.textContent = d.label || `Camera ${i + 1}`;
      sel.appendChild(opt);
    });
    // Prefer back camera
    const backIdx = devices.findIndex(d => /back|rear|environment/i.test(d.label));
    if(backIdx >= 0) { sel.selectedIndex = backIdx; currentCameraIndex = backIdx; }
    document.getElementById('switchBtn').style.display = devices.length > 1 ? '' : 'none';
  } catch(e) {
    showToast('error', 'L?i camera', 'Kh�ng th? truy c?p camera: ' + e.message);
  }
}

// ---- Start Scanner ----
async function startScanner() {
  if(isScanning) return;
  const sel = document.getElementById('cameraSelect');
  const cameraId = sel.value;
  if(!cameraId) { showToast('warning', 'Chua ch?n camera', 'Vui l�ng ch?n camera d? b?t d?u'); return; }

  html5QrCode = new Html5Qrcode('qrScanner', { verbose: false });
  const config = { fps: 15, qrbox: { width: 200, height: 200 }, aspectRatio: 4/3, disableFlip: false };

  try {
    await html5QrCode.start(cameraId, config, onScanSuccess, onScanFailure);
    isScanning = true;

    document.getElementById('startBtn').style.display = 'none';
    document.getElementById('stopBtn').style.display = '';
    document.getElementById('flashBtn').style.display = '';
    document.getElementById('switchBtn').style.display = availableCameras.length > 1 ? '' : 'none';
    document.getElementById('scanOverlay').style.display = '';
    document.getElementById('scannerBox').classList.add('active-scanning');
    showToast('success', 'Camera d� b?t', '�ang qu�t m� QR...');
  } catch(e) {
    showToast('error', 'Kh�ng th? b?t camera', e.message || 'Ki?m tra quy?n truy c?p camera');
  }
}

// ---- Stop Scanner ----
async function stopScanner() {
  if(!html5QrCode || !isScanning) return;
  try {
    await html5QrCode.stop();
    html5QrCode.clear();
  } catch(e) { /* ignore */ }
  isScanning = false;
  flashOn = false;

  document.getElementById('startBtn').style.display = '';
  document.getElementById('stopBtn').style.display = 'none';
  document.getElementById('flashBtn').style.display = 'none';
  document.getElementById('switchBtn').style.display = 'none';
  document.getElementById('scannerBox').classList.remove('active-scanning');
  document.getElementById('qrScanner').innerHTML = '';
  showToast('info', 'Camera d� t?t', 'Scanner d� d?ng');
}

// ---- Switch Camera ----
async function switchCamera() {
  if(availableCameras.length < 2) return;
  currentCameraIndex = (currentCameraIndex + 1) % availableCameras.length;
  const newCam = availableCameras[currentCameraIndex];
  document.getElementById('cameraSelect').value = newCam.id;
  await stopScanner();
  setTimeout(startScanner, 300);
}

// ---- Flash Toggle ----
async function toggleFlash() {
  if(!html5QrCode || !isScanning) return;
  try {
    flashOn = !flashOn;
    await html5QrCode.applyVideoConstraints({ advanced: [{ torch: flashOn }] });
    document.getElementById('flashBtn').textContent = flashOn ? '??' : '??';
    showToast('info', flashOn ? '��n flash b?t' : '��n flash t?t', '');
  } catch(e) {
    showToast('warning', 'Flash kh�ng h? tr?', 'Thi?t b? kh�ng h? tr? di?u khi?n d�n flash');
  }
}

// ---- On Scan Success ----
let lastScanned = '';
let lastScannedTime = 0;

function onScanSuccess(decodedText) {
  const now = Date.now();
  // Debounce: ignore same QR within 3 seconds
  if(decodedText === lastScanned && now - lastScannedTime < 3000) return;
  lastScanned = decodedText;
  lastScannedTime = now;

  // Play success beep
  playBeep(440, 100);

  processQRCode(decodedText);
}

function onScanFailure(error) {
  // Silently ignore scan frame errors
}

// ---- Process QR — gửi JWT thô lên POST /api/checkin { token } ----
async function processQRCode(raw) {
  const token = raw.trim(); // QR là JWT — không JSON.parse
  stats.total++;
  updateStats();

  showScanResult('info', token.length > 20 ? token.slice(0,20)+'...' : token, null, 'Dang xac minh...');

  try {
    const res = await AdminAuth.fetch('/api/checkin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token })
    });
    const data = await res.json();

    // result: OK / ALREADY_USED / NOT_PAID / INVALID / EXPIRED / NOT_FOUND
    const result = data.result || (res.ok ? 'OK' : 'INVALID');
    const info = data.booking || {};
    const displayCode = info.code || token.slice(0, 20);

    if(result === 'OK') {
      showScanResult('success', displayCode, {
        venue:    info.venueName || info.venue || 'N/A',
        date:     info.date ? new Date(info.date).toLocaleDateString('vi-VN') : 'N/A',
        slots:    info.slots || [],
        customer: info.customerName || (info.customer && info.customer.name) || 'Khach hang'
      }, 'Check-in thanh cong!');
      stats.success++;
      addHistory(displayCode, true, info.venueName || 'check-in');
      showToast('success', 'Check-in thanh cong!', data.message || 'Ma: ' + displayCode);
      playBeep(880, 200);
    } else if(result === 'ALREADY_USED') {
      showScanResult('warning', displayCode, null, 'Ve da duoc su dung');
      stats.fail++;
      addHistory(displayCode, false, 'Da su dung');
      showToast('warning', 'Ve da dung!', data.message || 'Ve nay da check-in truoc do');
    } else if(result === 'NOT_PAID') {
      showScanResult('error', displayCode, null, 'Chua thanh toan');
      stats.fail++;
      addHistory(displayCode, false, 'Chua thanh toan');
      showToast('error', 'Chua thanh toan', data.message || 'Don hang chua duoc thanh toan');
    } else if(result === 'EXPIRED') {
      showScanResult('error', displayCode, null, 'Ve da het han');
      stats.fail++;
      addHistory(displayCode, false, 'Het han');
      showToast('error', 'Ve het han', data.message || 'Ve QR da qua han');
    } else {
      showScanResult('error', displayCode, null, 'Ma QR khong hop le');
      stats.fail++;
      addHistory(displayCode, false, 'Khong hop le');
      showToast('error', 'QR khong hop le', data.message || 'Khong tim thay trong he thong');
    }
  } catch(err) {
    console.error('[scanner] checkin error:', err);
    showScanResult('error', token.slice(0, 20), null, 'Loi ket noi server');
    stats.fail++;
    addHistory(token.slice(0,16), false, 'Loi server');
    showToast('error', 'Loi ket noi', 'Khong gui duoc yeu cau check-in. Thu lai sau.');
  }

  updateStats();
  saveScanHistory();
}

// ---- Show Result ----
function showScanResult(type, code, data, statusText) {
  const area = document.getElementById('scanResultArea');
  const icons  = { success: '✅', error: '❌', warning: '⚠️', info: '⏳' };
  const titles = { success: 'Check-in Thanh cong!', error: 'Khong hop le!', warning: 'Ve da su dung!', info: 'Dang xu ly...' };

  let details = '';
  if(data) {
    const slotDisplay = Array.isArray(data.slots) ? data.slots.join(', ') : (data.slots || 'N/A');
    details = 
      <div class="scan-detail-grid" style="margin-top:16px;">
        <div class="scan-detail-item">
          <div class="scan-detail-label">Ma dat lich</div>
          <div class="scan-detail-value" style="font-variant-numeric:tabular-nums;letter-spacing:1px;"></div>
        </div>
        <div class="scan-detail-item">
          <div class="scan-detail-label">San / Phong</div>
          <div class="scan-detail-value"></div>
        </div>
        <div class="scan-detail-item">
          <div class="scan-detail-label">Ngay</div>
          <div class="scan-detail-value"></div>
        </div>
        <div class="scan-detail-item">
          <div class="scan-detail-label">Khung gio</div>
          <div class="scan-detail-value"></div>
        </div>
        <div class="scan-detail-item" style="grid-column:1/-1;">
          <div class="scan-detail-label">Khach hang</div>
          <div class="scan-detail-value"></div>
        </div>
      </div>;
  } else {
    details = <div style="text-align:center;margin-top:12px;font-size:0.85rem;color:var(--text-muted);">Ma quet: <strong style="color:var(--text-primary);word-break:break-all;"></strong></div>;
  }

  const confirmBtn = type === 'success'
    ? <button class="btn btn-success w-full btn-sm" style="margin-top:16px;" onclick="document.getElementById('scanResultArea').innerHTML='<div style=\\'text-align:center;color:var(--text-muted);padding:20px;\\'>San sang quet ma tiep theo</div>'">✅ Xac nhan & Quet tiep</button>
    : '';

  area.innerHTML = 
    <div class="scan-result ">
      <div class="scan-status-icon"></div>
      <div class="scan-status-title"></div>
      <div style="text-align:center;margin-top:6px;font-size:0.8rem;color:var(--text-muted);"></div>
      
      
    </div>;
}

// ---- History ----
function addHistory(code, success, desc) {
  const entry = { code, success, desc, time: new Date().toISOString() };
  scanHistory.unshift(entry);
  if(scanHistory.length > 50) scanHistory = scanHistory.slice(0, 50);
  renderHistory();
  saveScanHistory();
}

function renderHistory() {
  const list = document.getElementById('historyList');
  if(scanHistory.length === 0) {
    list.innerHTML = '<div style="text-align:center;color:var(--text-muted);padding:20px;font-size:0.85rem;">Chua c� l?ch s? qu�t</div>';
    return;
  }
  list.innerHTML = '<div class="history-list">' + scanHistory.slice(0,15).map(h => {
    const t = new Date(h.time);
    return `<div class="history-item">
      <div class="history-icon ${h.success?'success':'error'}">${h.success?'?':'?'}</div>
      <div>
        <div class="history-code">${h.code}</div>
        <div class="history-meta">${h.desc}</div>
      </div>
      <div class="history-time">${formatTime(t)}</div>
    </div>`;
  }).join('') + '</div>';
}

function clearHistory() {
  scanHistory = [];
  localStorage.removeItem('smartbook_scan_history');
  renderHistory();
  showToast('info','�� x�a l?ch s?','L?ch s? check-in d� du?c x�a');
}

function saveScanHistory() {
  localStorage.setItem('smartbook_scan_history', JSON.stringify(scanHistory));
}

// ---- Manual Check ----
function manualCheck() {
  const input = document.getElementById('manualCode');
  const code = input.value.trim(); // JWT co the co chu thuong, khong toUpperCase
  if(!code) { showToast('warning','Chua nh?p m�','Vui l�ng nh?p m� d?t l?ch'); return; }
  input.value = '';
  processQRCode(code);
}

// ---- Audio Beep ----
function playBeep(freq, dur) {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain); gain.connect(ctx.destination);
    osc.type = 'sine'; osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.3, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + dur/1000);
    osc.start(ctx.currentTime); osc.stop(ctx.currentTime + dur/1000);
  } catch(e) { /* AudioContext not supported */ }
}

// ---- Init ----
document.addEventListener('DOMContentLoaded', () => {
  initCameras();
  renderHistory();
  updateStats();
  // Seed stats from history
  stats.total   = scanHistory.length;
  stats.success = scanHistory.filter(h=>h.success).length;
  stats.fail    = scanHistory.filter(h=>!h.success).length;
  updateStats();
});
