/**
 * Dùng chung cho các file test: DB SQLite riêng (không đụng data/booking.db thật),
 * nạp sân mẫu, tạo đơn đặt sân qua API của Hiếu, đăng nhập admin.
 * PHẢI require file này TRƯỚC khi require('../server').
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const dbPath = path.join(os.tmpdir(), `smartbook-test-${process.pid}-${Date.now()}.db`);
Object.assign(process.env, {
  DB_PATH: dbPath,
  ADMIN_USERNAME: 'admin',
  ADMIN_PASSWORD: 'test-admin-pass',
  ADMIN_JWT_SECRET: 'test-admin-jwt-secret',
});

const cleanup = () => {
  for (const f of [dbPath, `${dbPath}-wal`, `${dbPath}-shm`]) fs.rmSync(f, { force: true });
};
process.on('exit', cleanup);

function seedVenues() {
  const db = require('../src/config/database');
  const insert = db.prepare(`INSERT OR IGNORE INTO venues (id, name, type, price, status)
                             VALUES (?, ?, ?, ?, 'active')`);
  insert.run('san-cau-long', 'Cầu lông', 'sport', 80000);
  insert.run('san-bong-da', 'Bóng đá', 'sport', 200000);
  return db;
}

// Ngày mai theo giờ Việt Nam, dạng YYYY-MM-DD
const tomorrow = () =>
  new Date(Date.now() + 7 * 3600000 + 86400000).toISOString().slice(0, 10);

function makeClient(base) {
  let adminToken = null;
  const call = async (method, p, body, { auth = false, token } = {}) => {
    const headers = { 'content-type': 'application/json' };
    const t = token || (auth ? adminToken : null);
    if (t) headers.authorization = `Bearer ${t}`;
    const r = await fetch(base + p, { method, headers, body: body && JSON.stringify(body) });
    const text = await r.text();
    let json; try { json = JSON.parse(text); } catch { json = text; }
    return { status: r.status, body: json };
  };

  /** Đặt sân qua POST /api/bookings (phần của Hiếu). Trả về bookingId. */
  const book = async ({ venueId = 'san-cau-long', hours = ['08:00'], email = 'khach@gmail.com', name = 'Khách' } = {}) => {
    const slots = hours.map((h) => ({ start: h, end: `${String(Number(h.slice(0, 2)) + 1).padStart(2, '0')}:00` }));
    const r = await call('POST', '/api/bookings', {
      venue: { id: venueId }, date: tomorrow(), slots,
      customer: { name, phone: '0912345678', email },
    });
    if (r.status !== 201) throw new Error('Đặt sân lỗi: ' + JSON.stringify(r.body));
    return r.body.bookingId;
  };

  const login = async (username = 'admin', password = 'test-admin-pass') => {
    const r = await call('POST', '/api/admin/login', { username, password });
    if (r.status === 200) adminToken = r.body.token;
    return r;
  };

  return { call, book, login };
}

module.exports = { seedVenues, makeClient, tomorrow };
