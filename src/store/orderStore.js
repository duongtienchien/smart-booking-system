/**
 * KHO ĐƠN THANH TOÁN — lưu trong SQLite (cùng file DB với phần Core Booking của Hiếu).
 * Giữ nguyên tên 4 hàm cũ (createOrder, getOrder, updateOrder, listOrders) nên các file khác không phải sửa.
 *
 * Bảng payments: mỗi lần thanh toán một đơn đặt sân.
 *   order_id     = mã gửi sang MoMo (bằng booking_code khi đặt sân thật)
 *   booking_code = liên kết sang bảng bookings của Hiếu (NULL với đơn mẫu)
 *
 * Trạng thái: PENDING → PAID → CHECKED_IN   (hoặc FAILED)
 */
const db = require('../config/database');

db.exec(`
  CREATE TABLE IF NOT EXISTS payments (
    order_id      TEXT PRIMARY KEY,
    booking_code  TEXT,
    email         TEXT NOT NULL,
    customer_name TEXT NOT NULL,
    item_name     TEXT NOT NULL,
    amount        INTEGER NOT NULL CHECK (amount > 0),
    status        TEXT NOT NULL DEFAULT 'PENDING'
                  CHECK (status IN ('PENDING', 'PAID', 'FAILED', 'CHECKED_IN')),
    trans_id      TEXT,
    ticket_token  TEXT,
    email_sent    INTEGER NOT NULL DEFAULT 0,
    email_error   TEXT,
    fail_reason   TEXT,
    demo          INTEGER NOT NULL DEFAULT 0,
    created_at    TEXT NOT NULL,
    updated_at    TEXT,
    paid_at       TEXT,
    checked_in_at TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_payments_status  ON payments (status);
  CREATE INDEX IF NOT EXISTS idx_payments_created ON payments (created_at);
  CREATE INDEX IF NOT EXISTS idx_payments_booking ON payments (booking_code);
`);

// Tên trường trong code (camelCase) ↔ tên cột trong DB
const COLUMNS = {
  orderId: 'order_id',
  bookingCode: 'booking_code',
  email: 'email',
  customerName: 'customer_name',
  itemName: 'item_name',
  amount: 'amount',
  status: 'status',
  transId: 'trans_id',
  ticketToken: 'ticket_token',
  emailSent: 'email_sent',
  emailError: 'email_error',
  failReason: 'fail_reason',
  demo: 'demo',
  createdAt: 'created_at',
  updatedAt: 'updated_at',
  paidAt: 'paid_at',
  checkedInAt: 'checked_in_at',
};
const BOOL_FIELDS = new Set(['emailSent', 'demo']);

const toDb = (key, value) => {
  if (value === undefined || value === null) return null;
  if (BOOL_FIELDS.has(key)) return value ? 1 : 0;
  if (key === 'transId') return String(value);
  return value;
};

// Dòng DB → object giống hệt bản lưu RAM trước đây (bỏ các trường rỗng)
const fromDb = (row) => {
  if (!row) return null;
  const order = {};
  for (const [key, col] of Object.entries(COLUMNS)) {
    const v = row[col];
    if (BOOL_FIELDS.has(key)) order[key] = Boolean(v);
    else if (v !== null && v !== undefined) order[key] = v;
  }
  return order;
};

const createOrder = (order) => {
  const record = { status: 'PENDING', createdAt: new Date().toISOString(), ...order };
  const keys = Object.keys(record).filter((k) => COLUMNS[k] && record[k] !== undefined);
  db.prepare(`INSERT INTO payments (${keys.map((k) => COLUMNS[k]).join(', ')})
              VALUES (${keys.map(() => '?').join(', ')})`)
    .run(...keys.map((k) => toDb(k, record[k])));
  return getOrder(record.orderId);
};

const getOrder = (orderId) =>
  fromDb(db.prepare('SELECT * FROM payments WHERE order_id = ?').get(String(orderId)));

/** patch có trường = undefined nghĩa là xoá giá trị đó (vd. emailError: undefined) */
const updateOrder = (orderId, patch) => {
  const keys = Object.keys(patch).filter((k) => COLUMNS[k] && k !== 'orderId');
  if (!getOrder(orderId)) return null;
  const sets = [...keys.map((k) => `${COLUMNS[k]} = ?`), 'updated_at = ?'];
  db.prepare(`UPDATE payments SET ${sets.join(', ')} WHERE order_id = ?`)
    .run(...keys.map((k) => toDb(k, patch[k])), new Date().toISOString(), String(orderId));
  return getOrder(orderId);
};

const listOrders = () =>
  db.prepare('SELECT * FROM payments ORDER BY created_at DESC').all().map(fromDb);

/** Xoá đơn vừa tạo khi MoMo không tạo được link, để khách bấm thanh toán lại được */
const removeOrder = (orderId) => db.prepare("DELETE FROM payments WHERE order_id = ? AND status = 'PENDING'").run(String(orderId));

const deleteDemoOrders = () => db.prepare('DELETE FROM payments WHERE demo = 1').run();

/* ---------- Liên kết với bảng bookings (phần Core Booking của Hiếu) ---------- */

// Trạng thái booking chỉ được đi theo các bước này
const BOOKING_TRANSITIONS = {
  PAID: ['PENDING'],
  FAILED: ['PENDING'],
  CHECKED_IN: ['PAID'],
};

/**
 * Cập nhật tất cả slot của một đơn đặt sân. FAILED → slot được nhả
 * (findConflict của Hiếu chỉ tính PENDING / PAID / CHECKED_IN).
 */
const syncBookingStatus = (bookingCode, status) => {
  if (!bookingCode || !BOOKING_TRANSITIONS[status]) return 0;
  const from = BOOKING_TRANSITIONS[status];
  const res = db.prepare(`UPDATE bookings SET status = ?
                          WHERE booking_code = ? AND status IN (${from.map(() => '?').join(', ')})`)
    .run(status, bookingCode, ...from);
  return res.changes;
};

module.exports = {
  createOrder, getOrder, updateOrder, listOrders, removeOrder, deleteDemoOrders, syncBookingStatus,
};
