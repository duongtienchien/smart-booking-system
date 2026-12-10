const path = require('path');
const fs = require('fs');
const { DatabaseSync } = require('node:sqlite');

// Tao thu muc luu database
const dataDir = path.resolve(__dirname, '../../data');

fs.mkdirSync(dataDir, { recursive: true });

// Ket noi SQLite
// DB_PATH dùng cho test (file DB riêng, không đụng dữ liệu thật)
const dbPath = process.env.DB_PATH || path.join(dataDir, 'booking.db');
const db = new DatabaseSync(dbPath);

// Cau hinh database
db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
`);

// Tao bang venues
db.exec(`
    CREATE TABLE IF NOT EXISTS venues (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        type TEXT NOT NULL,
        price INTEGER NOT NULL CHECK(price >= 0),
        status TEXT NOT NULL DEFAULT 'active'
    );
`);

// Tao bang bookings
db.exec(`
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

// Index ho tro tim kiem va kiem tra trung lich
db.exec(`
    CREATE INDEX IF NOT EXISTS idx_booking_slot
    ON bookings (
        venue_id,
        date,
        start_time,
        end_time,
        status
    );
`);

console.log('[SQLite] Ket noi database thanh cong');

module.exports = db;