/**
 * Thống kê cho trang Admin. Hàm thuần: nhận danh sách đơn → trả số liệu.
 * Khi có MongoDB: chỉ cần đổi chỗ lấy `orders` (Booking.find(...)), giữ nguyên hàm này.
 */
const TZ = 'Asia/Ho_Chi_Minh';
const PAID_STATUSES = ['PAID', 'CHECKED_IN'];

/** Ngày theo giờ Việt Nam dạng YYYY-MM-DD */
const vnDate = (d) => new Date(d).toLocaleDateString('sv-SE', { timeZone: TZ });

const buildStats = (orders, days = 7, now = new Date()) => {
  // Khung ngày: `days` ngày gần nhất tính cả hôm nay
  const dayKeys = [];
  for (let i = days - 1; i >= 0; i--) {
    dayKeys.push(vnDate(new Date(now.getTime() - i * 86400000)));
  }
  const inRange = new Set(dayKeys);
  const list = orders.filter((o) => inRange.has(vnDate(o.createdAt)));
  const paid = list.filter((o) => PAID_STATUSES.includes(o.status));

  const revenue = paid.reduce((s, o) => s + Number(o.amount || 0), 0);
  const checkedIn = list.filter((o) => o.status === 'CHECKED_IN').length;

  const byStatus = { PENDING: 0, PAID: 0, CHECKED_IN: 0, FAILED: 0 };
  list.forEach((o) => { byStatus[o.status] = (byStatus[o.status] || 0) + 1; });

  // Doanh thu theo ngày (tính theo ngày tạo đơn)
  const dayMap = Object.fromEntries(dayKeys.map((d) => [d, { date: d, revenue: 0, orders: 0 }]));
  paid.forEach((o) => {
    const row = dayMap[vnDate(o.createdAt)];
    row.revenue += Number(o.amount || 0);
    row.orders += 1;
  });

  // Doanh thu theo sân/phòng
  const venueMap = {};
  paid.forEach((o) => {
    // itemName dạng "Cầu lông · 11/12/2026 · 08:00-09:00" → gom theo tên sân (phần trước dấu ·)
    const name = String(o.itemName || 'Khác').split(' · ')[0];
    venueMap[name] = venueMap[name] || { name, revenue: 0, orders: 0 };
    venueMap[name].revenue += Number(o.amount || 0);
    venueMap[name].orders += 1;
  });

  return {
    range: { days, from: dayKeys[0], to: dayKeys[dayKeys.length - 1] },
    summary: {
      totalOrders: list.length,
      paidOrders: paid.length,
      revenue,
      avgOrderValue: paid.length ? Math.round(revenue / paid.length) : 0,
      checkinRate: paid.length ? checkedIn / paid.length : 0, // trong số đơn đã trả tiền
      failRate: list.length ? byStatus.FAILED / list.length : 0,
    },
    byStatus,
    revenueByDay: dayKeys.map((d) => dayMap[d]),
    byVenue: Object.values(venueMap).sort((a, b) => b.revenue - a.revenue),
  };
};

module.exports = { buildStats, vnDate, PAID_STATUSES };
