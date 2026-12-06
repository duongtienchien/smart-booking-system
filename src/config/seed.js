const db = require('./database');

const venues = [
    {
        id: 'san-cau-long',
        name: 'Cầu lông',
        type: 'sport',
        price: 80000
    },
    {
        id: 'san-bong-da',
        name: 'Bóng đá',
        type: 'sport',
        price: 200000
    },
    {
        id: 'san-bong-ro',
        name: 'Bóng rổ',
        type: 'sport',
        price: 120000
    },
    {
        id: 'phong-hop',
        name: 'Phòng họp',
        type: 'meeting',
        price: 150000
    }
];

const insert = db.prepare(`
    INSERT OR IGNORE INTO venues (
        id, name, type, price, status
    )
    VALUES (?, ?, ?, ?, 'active')
`);

for (const venue of venues) {
    insert.run(
        venue.id,
        venue.name,
        venue.type,
        venue.price
    );
}

console.log('Da khoi tao du lieu san');

console.table(
    db.prepare('SELECT * FROM venues').all()
);

db.close();