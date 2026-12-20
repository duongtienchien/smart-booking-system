const path = require('path');
const fs = require('fs');
const { DatabaseSync } = require('node:sqlite');

const dataDir = path.resolve(__dirname, '../../data');

fs.mkdirSync(dataDir, { recursive: true });
// DB_PATH dùng cho test, không ảnh hưởng dữ liệu thật
const dbPath = process.env.DB_PATH || path.join(dataDir, 'booking.db');
const db = new DatabaseSync(dbPath);

db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
`);

db.exec(`
    CREATE TABLE IF NOT EXISTS venues (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        type TEXT NOT NULL,
        price INTEGER NOT NULL CHECK(price >= 0),
        status TEXT NOT NULL DEFAULT 'active'
    );

    CREATE TABLE IF NOT EXISTS bookings (
        id TEXT PRIMARY KEY,
        booking_code TEXT NOT NULL,
        venue_id TEXT NOT NULL,
        date TEXT NOT NULL,
        start_time TEXT NOT NULL,
        end_time TEXT NOT NULL,
        customer TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'PENDING',
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        expires_at INTEGER,
        price INTEGER,

        FOREIGN KEY (venue_id) REFERENCES venues(id),

        CHECK (start_time < end_time),

        CHECK (
            status IN (
                'PENDING',
                'PAID',
                'FAILED',
                'CANCELLED',
                'EXPIRED',
                'CHECKED_IN'
            )
        )
    );
`);

// Cap nhat database cu, khong can xoa booking.db
const columns = db.prepare(
    'PRAGMA table_info(bookings)'
).all();

if (!columns.some(c => c.name === 'expires_at')) {
    db.exec(`
        ALTER TABLE bookings
        ADD COLUMN expires_at INTEGER
    `);
}

if (!columns.some(c => c.name === 'price')) {
    db.exec(`
        ALTER TABLE bookings
        ADD COLUMN price INTEGER
    `);
}

db.exec(`
    CREATE INDEX IF NOT EXISTS idx_booking_slot
    ON bookings (
        venue_id,
        date,
        start_time,
        end_time,
        status
    );

    CREATE INDEX IF NOT EXISTS idx_booking_expiry
    ON bookings (status, expires_at);

    CREATE INDEX IF NOT EXISTS idx_booking_code
    ON bookings (booking_code);
`);

console.log('[SQLite] Ket noi database thanh cong');

module.exports = db;