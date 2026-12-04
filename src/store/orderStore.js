/**
 * ⚠️ KHO LƯU ĐƠN TẠM (trong RAM) — restart server là mất.
 * Chỉ dùng cho tới khi có model Booking (MongoDB) của phần Core Booking.
 * Khi có model: thay các hàm dưới bằng Booking.findOne / updateOne, giữ nguyên tên hàm
 * là các file khác không phải sửa.
 *
 * Trạng thái: PENDING → PAID → CHECKED_IN   (hoặc FAILED)
 */
const orders = new Map();

const createOrder = (order) => {
  const record = { status: 'PENDING', createdAt: new Date().toISOString(), ...order };
  orders.set(order.orderId, record);
  return record;
};

const getOrder = (orderId) => orders.get(orderId) || null;

const updateOrder = (orderId, patch) => {
  const current = orders.get(orderId);
  if (!current) return null;
  const updated = { ...current, ...patch, updatedAt: new Date().toISOString() };
  orders.set(orderId, updated);
  return updated;
};

const listOrders = () => [...orders.values()];

module.exports = { createOrder, getOrder, updateOrder, listOrders };
