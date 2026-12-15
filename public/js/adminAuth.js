/**
 * Dùng chung cho các trang admin (admin-stats, admin-scan).
 *  - AdminAuth.guard():   chưa đăng nhập thì chuyển về /admin-login.html
 *  - AdminAuth.fetch():   như fetch() nhưng tự gắn "Authorization: Bearer <token>";
 *                         token hết hạn / sai (401) thì đăng xuất và về trang đăng nhập
 *  - AdminAuth.logout()
 * Token do trang admin-login.html lưu vào localStorage sau khi gọi POST /api/admin/login.
 */
(function () {
  const KEY = 'smartbook_admin_token';
  const USER_KEY = 'smartbook_admin_user';
  const LOGIN = '/admin-login.html';

  const token = () => localStorage.getItem(KEY);

  function logout() {
    localStorage.removeItem(KEY);
    localStorage.removeItem(USER_KEY);
    window.location.href = LOGIN;
  }

  function guard() {
    if (!token()) window.location.replace(LOGIN);
  }

  async function authFetch(url, options = {}) {
    const headers = new Headers(options.headers || {});
    if (token()) headers.set('Authorization', 'Bearer ' + token());
    const res = await fetch(url, { ...options, headers });
    if (res.status === 401) logout();
    return res;
  }

  // Nút "Đăng xuất" nhỏ ở góc phải trên
  function mountLogout() {
    const user = JSON.parse(localStorage.getItem(USER_KEY) || '{}');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = `Đăng xuất${user.username ? ' (' + user.username + ')' : ''}`;
    btn.style.cssText = 'position:fixed;top:12px;right:12px;z-index:9999;padding:6px 12px;border-radius:8px;' +
      'border:1px solid #334155;background:#1e2133;color:#e2e8f0;font:500 13px system-ui,sans-serif;cursor:pointer';
    btn.onclick = logout;
    document.body.appendChild(btn);
  }

  window.AdminAuth = { token, guard, fetch: authFetch, logout, mountLogout };
  guard();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountLogout);
  else mountLogout();
})();
