require('./env');

const Redis = require('ioredis');

const redis = new Redis(
    process.env.REDIS_URL || 'redis://127.0.0.1:6379',
    {
        lazyConnect: true,
        maxRetriesPerRequest: 1,
        connectTimeout: 5000
    }
);

redis.on('ready', () => {
    console.log('[Redis] Ket noi thanh cong');
});

redis.on('error', (error) => {
    console.error('[Redis]', error.message);
});

module.exports = redis;