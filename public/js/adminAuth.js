/**
 * Dùng chung cho các trang admin (admin-stats, admin-scan).
 *  - AdminAuth.guard():   chưa đăng nhập thì chuyển về /admin-login.html?next=...
 *  - AdminAuth.fetch():   như fetch() nhưng tự gắn "Authorization: Bearer <token>";
 *                         token admin hết hạn / sai (401 từ requireAdmin) thì đăng xuất.
 *                         Lưu ý: 401 do vé QR INVALID/EXPIRED (có trường `result`) KHÔNG đăng xuất admin!
 *  - AdminAuth.logout()
 */
(function () {
  const KEY = 'smartbook_admin_token';
  const USER_KEY = 'smartbook_admin_user';
  const LOGIN = '/admin-login.html';

  const token = () => localStorage.getItem(KEY);

  function loginUrlWithNext() {
    const path = window.location.pathname;
    if (path && path !== LOGIN && path.startsWith('/admin-')) {
      return `${LOGIN}?next=${encodeURIComponent(path)}`;
    }
    return LOGIN;
  }

  function logout() {
    localStorage.removeItem(KEY);
    localStorage.removeItem(USER_KEY);
    window.location.href = LOGIN;
  }

  function guard() {
    if (!token()) window.location.replace(loginUrlWithNext());
  }

  async function authFetch(url, options = {}) {
    const headers = new Headers(options.headers || {});
    if (token()) headers.set('Authorization', 'Bearer ' + token());
    const res = await fetch(url, { ...options, headers });
    if (res.status === 401) {
      // Phân biệt 401 của middleware requireAdmin (không có `result`)
      // với 401 của vé QR INVALID/EXPIRED từ POST /api/checkin (có `result`)
      let body = null;
      try { body = await res.clone().json(); } catch { /* ignore */ }
      if (!body || !body.result) {
        logout();
      }
    }
    return res;
  }

  // Nút "Đăng xuất": ưu tiên gắn gọn vào #adminLogoutSlot trên navbar, fallback góc phải trên
  function mountLogout() {
    let user = {};
    try { user = JSON.parse(localStorage.getItem(USER_KEY) || '{}'); } catch { /* ignore */ }
    const slot = document.getElementById('adminLogoutSlot');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = `🚪 Đăng xuất${user.username ? ' (' + user.username + ')' : ''}`;
    btn.onclick = logout;

    if (slot) {
      btn.style.cssText = 'padding:7px 14px;border-radius:10px;border:1px solid rgba(239,68,68,0.35);' +
        'background:rgba(239,68,68,0.12);color:#FCA5A5;font:600 0.85rem inherit;cursor:pointer;white-space:nowrap;';
      slot.innerHTML = '';
      slot.appendChild(btn);
    } else {
      btn.style.cssText = 'position:fixed;top:12px;right:12px;z-index:9999;padding:6px 12px;border-radius:8px;' +
        'border:1px solid #334155;background:#1e2133;color:#e2e8f0;font:500 13px system-ui,sans-serif;cursor:pointer';
      document.body.appendChild(btn);
    }
  }

  window.AdminAuth = { token, guard, fetch: authFetch, logout, mountLogout };
  guard();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountLogout);
  else mountLogout();
})();
