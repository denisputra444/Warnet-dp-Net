'use strict';

window.DpNetAPI = (function () {
  const isAdminPage = window.location.pathname === '/admin' || window.location.pathname.endsWith('/struktur-dasar-admin-panel.html');
  const TOKEN_KEY = isAdminPage ? 'dpnet_admin_token' : 'dpnet_member_token';

  function getToken() {
    try { return localStorage.getItem(TOKEN_KEY) || ''; } catch { return ''; }
  }

  function setToken(token) {
    try {
      if (token) localStorage.setItem(TOKEN_KEY, token);
      else localStorage.removeItem(TOKEN_KEY);
    } catch {}
  }

  async function request(endpoint, options = {}) {
    const headers = Object.assign({ 'Content-Type': 'application/json' }, options.headers || {});
    const token = getToken();
    if (token) headers['X-Auth-Token'] = token;

    const res = await fetch(endpoint, {
      method: options.method || 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined
    });

    const contentType = res.headers.get('content-type') || '';
    const data = contentType.includes('application/json') ? await res.json() : await res.text();

    if (!res.ok) {
      const msg = (data && data.error) ? data.error : `Permintaan gagal (${res.status})`;
      const err = new Error(msg);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  async function downloadCsv(endpoint, filename) {
    const headers = {};
    const token = getToken();
    if (token) headers['X-Auth-Token'] = token;
    const res = await fetch(endpoint, { headers });
    if (!res.ok) throw new Error('Gagal mengunduh laporan CSV.');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  return {
    getToken,
    setToken,
    bootstrap: () => request('/api/bootstrap'),
    login: (body) => request('/api/auth/login', { method: 'POST', body }),
    register: (body) => request('/api/auth/register', { method: 'POST', body }),
    forgotPassword: (body) => request('/api/auth/forgot-password', { method: 'POST', body }),
    logout: () => request('/api/auth/logout', { method: 'POST' }),
    updateProfile: (body) => request('/api/user/profile', { method: 'PUT', body }),
    createBooking: (body) => request('/api/bookings', { method: 'POST', body }),
    cancelBooking: (id) => request(`/api/bookings/${encodeURIComponent(id)}/cancel`, { method: 'POST' }),
    purchasePackage: (body) => request('/api/packages/purchase', { method: 'POST', body }),
    createOrder: (body) => request('/api/orders', { method: 'POST', body }),
    topupWallet: (body) => request('/api/wallet/topup', { method: 'POST', body }),
    submitPaymentProof: (id, body) => request(`/api/transactions/${encodeURIComponent(id)}/submit-proof`, { method: 'POST', body }),
    // Admin CRUD
    adminCreateSeat: (body) => request('/api/admin/seats', { method: 'POST', body }),
    adminUpdateSeat: (id, body) => request(`/api/admin/seats/${encodeURIComponent(id)}`, { method: 'PUT', body }),
    adminDeleteSeat: (id) => request(`/api/admin/seats/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    adminUpdateBooking: (id, body) => request(`/api/admin/bookings/${encodeURIComponent(id)}`, { method: 'PUT', body }),
    adminDeleteBooking: (id) => request(`/api/admin/bookings/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    adminCreatePackage: (body) => request('/api/admin/packages', { method: 'POST', body }),
    adminUpdatePackage: (id, body) => request(`/api/admin/packages/${encodeURIComponent(id)}`, { method: 'PUT', body }),
    adminDeletePackage: (id) => request(`/api/admin/packages/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    adminCreateMenu: (body) => request('/api/admin/menu', { method: 'POST', body }),
    adminUpdateMenu: (id, body) => request(`/api/admin/menu/${encodeURIComponent(id)}`, { method: 'PUT', body }),
    adminDeleteMenu: (id) => request(`/api/admin/menu/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    adminUpdateOrder: (id, body) => request(`/api/admin/orders/${encodeURIComponent(id)}`, { method: 'PUT', body }),
    adminUpdateUser: (id, body) => request(`/api/admin/users/${encodeURIComponent(id)}`, { method: 'PUT', body }),
    adminDeleteUser: (id) => request(`/api/admin/users/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    adminCreatePromo: (body) => request('/api/admin/promos', { method: 'POST', body }),
    adminUpdatePromo: (id, body) => request(`/api/admin/promos/${encodeURIComponent(id)}`, { method: 'PUT', body }),
    adminDeletePromo: (id) => request(`/api/admin/promos/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    adminUpdateTransaction: (id, body) => request(`/api/admin/transactions/${encodeURIComponent(id)}`, { method: 'PUT', body }),
    adminUpdateSettings: (body) => request('/api/admin/settings', { method: 'PUT', body }),
    adminDownloadReportCsv: (dateKey) => {
      const hasDate = dateKey && /^\d{4}-\d{2}-\d{2}$/.test(dateKey);
      const endpoint = hasDate ? `/api/admin/reports/csv?date=${encodeURIComponent(dateKey)}` : '/api/admin/reports/csv';
      const filename = hasDate ? `laporan-dp-net-${dateKey}.csv` : 'laporan-dp-net-semua.csv';
      return downloadCsv(endpoint, filename);
    }
  };
})();
