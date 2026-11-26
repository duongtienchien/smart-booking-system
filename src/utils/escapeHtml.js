/** Chống chèn HTML/JS khi đưa dữ liệu người dùng vào email hoặc trang HTML */
module.exports = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
