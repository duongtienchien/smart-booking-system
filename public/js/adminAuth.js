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
      let body = null;
      try { body = await res.clone().json(); } catch { /* ignore */ }
      if (!body || !body.result) {
        logout();
      }
    }
    return res;
  }

  function mountLogout() {
    let user = {};
    try { user = JSON.parse(localStorage.getItem(USER_KEY) || '{}'); } catch { /* ignore */ }
    const slot = document.getElementById('adminLogoutSlot');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = `Đăng xuất${user.username ? ' (' + user.username + ')' : ''}`;
    btn.onclick = logout;

    if (slot) {
      btn.style.cssText = 'padding:8px 14px;border-radius:10px;border:1px solid #FECACA;' +
        'background:#FEF2F2;color:#B91C1C;font:600 0.85rem inherit;cursor:pointer;white-space:nowrap;';
      slot.innerHTML = '';
      slot.appendChild(btn);
    } else {
      btn.style.cssText = 'position:fixed;top:14px;right:14px;z-index:9999;padding:7px 14px;border-radius:10px;' +
        'border:1px solid #FECACA;background:#FEF2F2;color:#B91C1C;font:600 13px system-ui,sans-serif;cursor:pointer;' +
        'box-shadow:0 2px 8px rgba(15,23,42,0.08)';
      document.body.appendChild(btn);
    }
  }

  window.AdminAuth = { token, guard, fetch: authFetch, logout, mountLogout };
  guard();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountLogout);
  else mountLogout();
})();
