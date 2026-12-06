'use strict';

(function () {
  const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

  function getWibDateKey(input = Date.now()) {
    const d = input instanceof Date ? input : new Date(input);
    if (Number.isNaN(d.getTime())) return '';
    return new Date(d.getTime() + WIB_OFFSET_MS).toISOString().slice(0, 10);
  }

  function shiftDateKey(dateKey, deltaDays) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey || '')) return getWibDateKey();
    const baseMs = Date.parse(`${dateKey}T12:00:00Z`);
    return new Date(baseMs + deltaDays * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  }

  function getRecordWibDate(record) {
    if (!record) return '';
    if (record.createdAt) {
      const k = getWibDateKey(record.createdAt);
      if (k) return k;
    }
    if (record.date && /^\d{4}-\d{2}-\d{2}$/.test(record.date)) return record.date;
    return '';
  }

  function formatDateId(dateKey) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey || '')) return String(dateKey || '-');
    const d = new Date(`${dateKey}T00:00:00+07:00`);
    return d.toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      timeZone: 'Asia/Jakarta'
    });
  }

  const initialToday = getWibDateKey();

  const state = {
    bootstrap: null,
    tab: 'dashboard',
    dateMode: 'today', // 'today' | 'yesterday' | 'custom' | 'all'
    selectedDate: initialToday,
    lastKnownTodayWib: initialToday,
    lastFocused: null,
    soundEnabled: true,
    pollId: null,
    knownOrderIds: null,
    knownVerifyTxIds: null
  };

  const IMAGE_PRESETS = [
    { label: 'Mie Goreng Telur', value: 'images/foto-menu-mie-goreng.jpg' },
    { label: 'Nasi Ayam Geprek', value: 'images/foto-menu-nasi-geprek.jpg' },
    { label: 'Es Teh Manis Lemon', value: 'images/foto-menu-es-teh.jpg' },
    { label: 'Es Kopi Susu Gula Aren', value: 'images/foto-menu-es-kopi.jpg' },
    { label: 'Lemon Mint Soda', value: 'images/foto-menu-soda-gembira.jpg' },
    { label: 'Kentang & Nugget Crispy', value: 'images/foto-menu-snack-kentang.jpg' },
    { label: 'Paket Combo Mabar', value: 'images/foto-menu-paket-combo.jpg' }
  ];

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function formatRp(num) {
    return 'Rp ' + Math.round(Number(num || 0)).toLocaleString('id-ID');
  }

  function formatDateTime(iso) {
    if (!iso) return '-';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return d.toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Asia/Jakarta'
    });
  }

  function formatCountdown(endsAtIso) {
    if (!endsAtIso) return '-';
    const sec = Math.max(0, Math.floor((new Date(endsAtIso).getTime() - Date.now()) / 1000));
    const h = String(Math.floor(sec / 3600)).padStart(2, '0');
    const m = String(Math.floor((sec % 3600) / 60)).padStart(2, '0');
    const s = String(sec % 60).padStart(2, '0');
    return `${h}:${m}:${s}`;
  }

  function statusClass(status) {
    const s = String(status || '').toLowerCase();
    if (['available', 'paid', 'selesai', 'completed', 'active', 'resolved'].includes(s)) return 'status-available';
    if (['booked', 'diproses'].includes(s)) return 'status-booked';
    if (['occupied', 'pending', 'waiting verification'].includes(s)) return 'status-occupied';
    return 'status-maintenance';
  }

  function playCashierChime() {
    if (!state.soundEnabled) return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const playTone = (freq, startOffset, dur) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, ctx.currentTime + startOffset);
        gain.gain.setValueAtTime(0.14, ctx.currentTime + startOffset);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + startOffset + dur);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + startOffset);
        osc.stop(ctx.currentTime + startOffset + dur);
      };
      playTone(880, 0, 0.16);
      playTone(1318.5, 0.14, 0.24);
    } catch {}
  }

  function showToast(msg, type = 'info') {
    const region = document.getElementById('toast-region');
    if (!region) return;
    const item = document.createElement('div');
    item.className = `toast-item ${type === 'success' ? 'toast-success' : type === 'error' ? 'toast-error' : ''}`;
    item.innerHTML = `<span>${esc(msg)}</span>`;
    region.appendChild(item);
    setTimeout(() => { item.style.opacity = '0'; setTimeout(() => item.remove(), 220); }, 4000);
  }

  async function runAction(fn) {
    try {
      await fn();
    } catch (err) {
      showToast((err && err.message) ? err.message : 'Terjadi kesalahan saat memproses aksi.', 'error');
    }
  }

  function openModal(title, html, onMount) {
    const backdrop = document.getElementById('global-modal-backdrop');
    const dialog = document.getElementById('global-modal-dialog');
    const body = document.getElementById('global-modal-body');
    state.lastFocused = document.activeElement;
    document.getElementById('modal-title').textContent = title;
    body.innerHTML = html;
    backdrop.classList.remove('is-hidden');
    requestAnimationFrame(() => { backdrop.classList.add('is-open'); dialog.focus(); });
    if (onMount) onMount(body);
  }

  function closeModal() {
    const backdrop = document.getElementById('global-modal-backdrop');
    backdrop.classList.remove('is-open');
    setTimeout(() => {
      backdrop.classList.add('is-hidden');
      document.getElementById('global-modal-body').innerHTML = '';
      if (state.lastFocused && typeof state.lastFocused.focus === 'function') state.lastFocused.focus();
    }, 180);
  }

  function getTodayWib() {
    return (state.bootstrap && (state.bootstrap.serverDateWib || (state.bootstrap.admin && state.bootstrap.admin.todayDateWib))) || getWibDateKey();
  }

  function getActiveDateKey() {
    if (state.dateMode === 'all') return 'ALL';
    const todayWib = getTodayWib();
    if (state.dateMode === 'today') return todayWib;
    if (state.dateMode === 'yesterday') return shiftDateKey(todayWib, -1);
    return /^\d{4}-\d{2}-\d{2}$/.test(state.selectedDate) ? state.selectedDate : todayWib;
  }

  function getActivePeriodLabel() {
    const todayWib = getTodayWib();
    const activeKey = getActiveDateKey();
    if (activeKey === 'ALL') return 'Semua Tanggal';
    if (activeKey === todayWib) return `Hari Ini (${formatDateId(todayWib)})`;
    if (activeKey === shiftDateKey(todayWib, -1)) return `Kemarin (${formatDateId(activeKey)})`;
    return formatDateId(activeKey);
  }

  function computeScopedData(admin, seats) {
    const activeKey = getActiveDateKey();
    const isAll = activeKey === 'ALL';
    const match = (item) => isAll || getRecordWibDate(item) === activeKey;

    const bookings = (admin.bookings || []).filter(match);
    const orders = (admin.orders || []).filter(match);
    const transactions = (admin.transactions || []).filter(match);
    const paidTx = transactions.filter(t => t.status === 'Paid');

    const revenueByType = {
      'Booking Seat': 0,
      'Paket Gaming': 0,
      'Order Kantin': 0,
      'Top-Up Wallet': 0
    };
    let totalRevenue = 0;
    for (const t of paidTx) {
      const amt = Number(t.amount || 0);
      totalRevenue += amt;
      revenueByType[t.type] = (revenueByType[t.type] || 0) + amt;
    }

    const pendingOrders = orders.filter(o => o.status === 'Pending' || o.status === 'Diproses');
    const verifyQueue = transactions.filter(t => t.status === 'Waiting Verification' || t.status === 'Pending');
    const otherDayVerifyCount = isAll
      ? 0
      : (admin.transactions || []).filter(t => (t.status === 'Waiting Verification' || t.status === 'Pending') && getRecordWibDate(t) !== activeKey).length;
    const otherDayPendingOrders = isAll
      ? 0
      : (admin.orders || []).filter(o => (o.status === 'Pending' || o.status === 'Diproses') && getRecordWibDate(o) !== activeKey).length;

    const availableSeats = (seats || []).filter(s => s.status === 'Available').length;
    const totalMembers = (admin.users || []).filter(u => u.role === 'customer').length;

    return {
      activeKey,
      isAll,
      bookings,
      orders,
      transactions,
      paidTx,
      totalRevenue,
      revenueByType,
      pendingOrders,
      verifyQueue,
      otherDayVerifyCount,
      otherDayPendingOrders,
      availableSeats,
      totalMembers
    };
  }

  function renderDateToolbar() {
    const todayWib = getTodayWib();
    const activeKey = getActiveDateKey();
    const inputVal = activeKey === 'ALL' ? todayWib : activeKey;
    const periodLabel = getActivePeriodLabel();

    return `
      <div class="daily-filter-bar" role="region" aria-label="Filter tanggal harian">
        <div class="daily-filter-info">
          <strong>Periode: ${esc(periodLabel)}</strong>
          <small>Reset otomatis ke Rp 0 setiap pergantian hari (00:00 WIB) tanpa menghapus riwayat lama.</small>
        </div>
        <div class="daily-filter-controls">
          <button type="button" class="filter-btn ${state.dateMode === 'today' ? 'is-active' : ''}" data-date-mode="today">Hari Ini</button>
          <button type="button" class="filter-btn ${state.dateMode === 'yesterday' ? 'is-active' : ''}" data-date-mode="yesterday">Kemarin</button>
          <input type="date" class="input-field date-filter-input" id="adm-date-picker" value="${esc(inputVal)}" max="${esc(todayWib)}" aria-label="Pilih tanggal laporan">
          <button type="button" class="filter-btn ${state.dateMode === 'all' ? 'is-active' : ''}" data-date-mode="all">Semua</button>
        </div>
      </div>
    `;
  }

  function bindDateToolbar(content) {
    const todayWib = getTodayWib();
    content.querySelectorAll('[data-date-mode]').forEach(btn => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.dateMode;
        state.dateMode = mode;
        if (mode === 'today') state.selectedDate = todayWib;
        else if (mode === 'yesterday') state.selectedDate = shiftDateKey(todayWib, -1);
        renderTab();
      });
    });

    const picker = content.querySelector('#adm-date-picker');
    if (picker) {
      picker.addEventListener('change', () => {
        const val = picker.value;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) return;
        state.selectedDate = val;
        if (val === todayWib) state.dateMode = 'today';
        else if (val === shiftDateKey(todayWib, -1)) state.dateMode = 'yesterday';
        else state.dateMode = 'custom';
        renderTab();
      });
    }
  }

  function syncDailyRollover(todayWib) {
    if (!todayWib) return;
    if (state.lastKnownTodayWib && state.lastKnownTodayWib !== todayWib) {
      state.lastKnownTodayWib = todayWib;
      if (state.dateMode === 'today' || state.dateMode === 'yesterday') {
        state.dateMode = 'today';
        state.selectedDate = todayWib;
        showToast(`Hari baru (${formatDateId(todayWib)}). Ringkasan harian dimulai dari Rp 0.`, 'info');
      }
    } else {
      state.lastKnownTodayWib = todayWib;
      if (state.dateMode === 'today') state.selectedDate = todayWib;
      else if (state.dateMode === 'yesterday') state.selectedDate = shiftDateKey(todayWib, -1);
    }
  }

  function updateSidebarBadges(admin) {
    const ordCount = (admin.orders || []).filter(o => o.status === 'Pending' || o.status === 'Diproses').length;
    const txCount = (admin.transactions || []).filter(t => t.status === 'Waiting Verification' || t.status === 'Pending').length;
    const ordBadge = document.getElementById('badge-pending-orders');
    const txBadge = document.getElementById('badge-pending-tx');
    if (ordBadge) { ordBadge.textContent = String(ordCount); ordBadge.classList.toggle('is-hidden', ordCount === 0); }
    if (txBadge) { txBadge.textContent = String(txCount); txBadge.classList.toggle('is-hidden', txCount === 0); }
  }

  function detectNewCashierAlerts(admin) {
    const currentOrderIds = new Set((admin.orders || []).filter(o => o.status === 'Pending').map(o => o.id));
    const currentVerifyTxIds = new Set((admin.transactions || []).filter(t => t.status === 'Waiting Verification').map(t => t.id));

    if (state.knownOrderIds !== null) {
      let hasNew = false;
      for (const id of currentOrderIds) {
        if (!state.knownOrderIds.has(id)) {
          hasNew = true;
          const ord = admin.orders.find(o => o.id === id);
          showToast(`Order kantin baru masuk untuk ${ord ? ord.seatCode : id}!`, 'success');
        }
      }
      for (const id of currentVerifyTxIds) {
        if (!state.knownVerifyTxIds.has(id)) {
          hasNew = true;
          const tx = admin.transactions.find(t => t.id === id);
          showToast(`Konfirmasi pembayaran baru: ${tx ? `${tx.userName} (${formatRp(tx.amount)})` : id}`, 'success');
        }
      }
      if (hasNew) playCashierChime();
    }
    state.knownOrderIds = currentOrderIds;
    state.knownVerifyTxIds = currentVerifyTxIds;
  }

  function isInteractingWithPanelForm() {
    const content = document.getElementById('admin-tab-content');
    const active = document.activeElement;
    if (!content || !active || !content.contains(active)) return false;
    return ['INPUT', 'SELECT', 'TEXTAREA'].includes(active.tagName);
  }

  async function loadAdminData(silent = false) {
    try {
      const data = await window.DpNetAPI.bootstrap();
      state.bootstrap = data;
      const isAuthedAdmin = Boolean(data.user && data.user.role === 'admin' && data.admin);
      document.getElementById('admin-login-screen').classList.toggle('is-hidden', isAuthedAdmin);
      document.getElementById('admin-app-screen').classList.toggle('is-hidden', !isAuthedAdmin);
      document.getElementById('btn-header-admin-logout').classList.toggle('is-hidden', !isAuthedAdmin);
      document.getElementById('btn-admin-sound').classList.toggle('is-hidden', !isAuthedAdmin);

      if (isAuthedAdmin) {
        syncDailyRollover(data.serverDateWib || (data.admin && data.admin.todayDateWib) || getWibDateKey());
        document.getElementById('admin-profile-name').textContent = data.user.fullName;
        updateSidebarBadges(data.admin);
        detectNewCashierAlerts(data.admin);
        const modalOpen = !document.getElementById('global-modal-backdrop').classList.contains('is-hidden');
        if (!silent || (!modalOpen && state.tab !== 'settings' && !isInteractingWithPanelForm())) {
          renderTab();
        }
      }
    } catch (err) {
      if (!silent) showToast(err.message || 'Gagal terhubung ke server.', 'error');
    }
  }

  function startAdminPolling() {
    if (state.pollId) clearInterval(state.pollId);
    state.pollId = setInterval(() => {
      if (state.bootstrap && state.bootstrap.user && state.bootstrap.user.role === 'admin') loadAdminData(true);
    }, 10000);
  }

  function renderTab() {
    if (!state.bootstrap || !state.bootstrap.admin) return;
    const { user, admin, seats, packages, menu, settings } = state.bootstrap;
    const content = document.getElementById('admin-tab-content');
    const titleEl = document.getElementById('admin-current-tab-title');

    document.querySelectorAll('[data-admin-tab]').forEach(btn => {
      btn.classList.toggle('is-active', btn.dataset.adminTab === state.tab);
    });

    if (state.tab === 'dashboard') {
      titleEl.textContent = 'Dashboard';
      const scoped = computeScopedData(admin, seats);
      const revEntries = Object.entries(scoped.revenueByType);
      const maxRev = Math.max(1, ...revEntries.map(([, v]) => v));
      const periodLabel = getActivePeriodLabel();

      content.innerHTML = `
        <div class="panel-header-row">
          <div>
            <h2>Ringkasan Operasional dp-Net</h2>
            <p class="form-help">Auto-refresh otomatis tiap 10 detik dengan notifikasi suara kasir.</p>
          </div>
          <button type="button" class="btn btn-outline btn-sm" id="adm-refresh">Segarkan</button>
        </div>
        ${renderDateToolbar()}
        ${(scoped.otherDayVerifyCount > 0 || scoped.otherDayPendingOrders > 0) ? `
          <div class="daily-alert-strip">
            <span>
              Ada antrean dari tanggal sebelumnya:
              ${scoped.otherDayVerifyCount > 0 ? `<strong>${scoped.otherDayVerifyCount} verifikasi bayar</strong>` : ''}
              ${scoped.otherDayVerifyCount > 0 && scoped.otherDayPendingOrders > 0 ? ' &amp; ' : ''}
              ${scoped.otherDayPendingOrders > 0 ? `<strong>${scoped.otherDayPendingOrders} order kantin</strong>` : ''}.
            </span>
            <button type="button" class="btn btn-outline btn-sm" id="btn-show-all-pending">Lihat Semua Tanggal</button>
          </div>
        ` : ''}
        <div class="kpi-grid">
          <div class="kpi-box"><span class="kpi-label">Pendapatan Lunas</span><span class="kpi-value">${formatRp(scoped.totalRevenue)}</span></div>
          <div class="kpi-box"><span class="kpi-label">PC Tersedia</span><span class="kpi-value">${scoped.availableSeats} / ${seats.length}</span></div>
          <div class="kpi-box"><span class="kpi-label">Verifikasi Bayar</span><span class="kpi-value">${scoped.verifyQueue.length}</span></div>
          <div class="kpi-box"><span class="kpi-label">Order Kantin</span><span class="kpi-value">${scoped.orders.length}</span></div>
          <div class="kpi-box"><span class="kpi-label">Total Member</span><span class="kpi-value">${scoped.totalMembers}</span></div>
        </div>
        ${scoped.verifyQueue.length ? `
          <div>
            <h3 style="margin-bottom:10px;">Perlu Verifikasi Pembayaran QRIS / DANA (${scoped.verifyQueue.length})</h3>
            <div class="table-scroll">
              <table class="data-table">
                <thead><tr><th>ID</th><th>Waktu</th><th>Member</th><th>Keterangan</th><th>Nominal</th><th>Status</th><th>Aksi</th></tr></thead>
                <tbody>
                  ${scoped.verifyQueue.map(t => `
                    <tr>
                      <td class="mono">${esc(t.id)}</td>
                      <td>${formatDateTime(t.createdAt)}</td>
                      <td>${esc(t.userName)}</td>
                      <td>${esc(t.description)}${t.proofNote ? `<br><small>Catatan: ${esc(t.proofNote)}</small>` : ''}</td>
                      <td class="mono"><strong>${formatRp(t.amount)}</strong></td>
                      <td><span class="status-tag ${statusClass(t.status)}">${esc(t.status)}</span></td>
                      <td class="table-actions">
                        <button type="button" class="btn btn-primary btn-sm" data-dash-approve="${esc(t.id)}">Sahkan Paid</button>
                        <button type="button" class="btn btn-danger btn-sm" data-dash-reject="${esc(t.id)}">Tolak</button>
                      </td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        ` : ''}
        <div class="report-chart-box">
          <h3>Pendapatan per Kategori — ${esc(periodLabel)}</h3>
          ${revEntries.map(([label, val]) => `
            <div class="chart-bar-row">
              <span>${esc(label)}</span>
              <div class="chart-bar-track"><div class="chart-bar-fill" style="width:${val > 0 ? Math.round((val / maxRev) * 100) : 0}%"></div></div>
              <strong class="mono" style="text-align:right;">${formatRp(val)}</strong>
            </div>
          `).join('')}
        </div>
        <div>
          <h3 style="margin-bottom:10px;">Antrean Kantin — ${esc(periodLabel)}</h3>
          ${!scoped.pendingOrders.length ? `<div class="ui-state-box">Tidak ada antrean kantin aktif pada periode ${esc(periodLabel)}.</div>` : `
            <div class="table-scroll">
              <table class="data-table">
                <thead><tr><th>ID</th><th>Waktu</th><th>Seat</th><th>Member</th><th>Item</th><th>Status</th><th>Aksi</th></tr></thead>
                <tbody>
                  ${scoped.pendingOrders.map(o => `
                    <tr>
                      <td class="mono">${esc(o.id)}</td>
                      <td>${formatDateTime(o.createdAt)}</td>
                      <td class="mono"><strong>${esc(o.seatCode)}</strong></td>
                      <td>${esc(o.userName)}</td>
                      <td>${o.items.map(i => `${esc(i.name)} x${i.qty}`).join(', ')}</td>
                      <td><span class="status-tag ${statusClass(o.status)}">${esc(o.status)}</span></td>
                      <td>
                        <button type="button" class="btn btn-primary btn-sm" data-next-ord="${esc(o.id)}" data-st="${o.status === 'Pending' ? 'Diproses' : 'Selesai'}">
                          ${o.status === 'Pending' ? 'Proses' : 'Selesai'}
                        </button>
                      </td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          `}
        </div>
      `;

      bindDateToolbar(content);
      content.querySelector('#adm-refresh').addEventListener('click', () => loadAdminData(false));
      const showAllBtn = content.querySelector('#btn-show-all-pending');
      if (showAllBtn) {
        showAllBtn.addEventListener('click', () => {
          state.dateMode = 'all';
          renderTab();
        });
      }
      content.querySelectorAll('[data-dash-approve]').forEach(btn => btn.addEventListener('click', () => runAction(async () => {
        await window.DpNetAPI.adminUpdateTransaction(btn.dataset.dashApprove, { status: 'Paid' });
        await loadAdminData(false);
        showToast('Pembayaran disahkan Paid.', 'success');
      })));
      content.querySelectorAll('[data-dash-reject]').forEach(btn => btn.addEventListener('click', () => runAction(async () => {
        await window.DpNetAPI.adminUpdateTransaction(btn.dataset.dashReject, { status: 'Rejected' });
        await loadAdminData(false);
        showToast('Pembayaran ditolak.', 'info');
      })));
      content.querySelectorAll('[data-next-ord]').forEach(btn => btn.addEventListener('click', () => runAction(async () => {
        await window.DpNetAPI.adminUpdateOrder(btn.dataset.nextOrd, { status: btn.dataset.st });
        await loadAdminData(false);
        showToast(`Pesanan diperbarui ke ${btn.dataset.st}.`, 'success');
      })));
      return;
    }

    if (state.tab === 'seats') {
      titleEl.textContent = 'Manage Seat';
      content.innerHTML = `
        <div class="panel-header-row">
          <h2>Manage Seat (${seats.length} PC)</h2>
          <button type="button" class="btn btn-primary btn-sm" id="adm-add-seat">Tambah PC</button>
        </div>
        <div class="table-scroll">
          <table class="data-table">
            <thead><tr><th>PC</th><th>Zona</th><th>Tarif</th><th>Status</th><th>Pemain &amp; Game</th><th>Sisa Waktu</th><th>Aksi</th></tr></thead>
            <tbody>
              ${seats.map(s => `
                <tr>
                  <td class="mono"><strong>${esc(s.code)}</strong></td>
                  <td>${esc(s.zone)}</td>
                  <td class="mono">${formatRp(s.hourlyRate)}</td>
                  <td><span class="status-tag ${statusClass(s.status)}">${esc(s.status)}</span></td>
                  <td>${s.currentUser ? `${esc(s.currentUser)} (${esc(s.currentGame || '-')})` : '-'}</td>
                  <td class="mono">${formatCountdown(s.endsAt)}</td>
                  <td class="table-actions">
                    <button type="button" class="btn btn-outline btn-sm" data-edit-seat="${esc(s.id)}">Edit</button>
                    <button type="button" class="btn btn-danger btn-sm" data-del-seat="${esc(s.id)}">Hapus</button>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;
      content.querySelector('#adm-add-seat').addEventListener('click', () => openSeatModal(null));
      content.querySelectorAll('[data-edit-seat]').forEach(btn => btn.addEventListener('click', () => openSeatModal(seats.find(x => x.id === btn.dataset.editSeat))));
      content.querySelectorAll('[data-del-seat]').forEach(btn => btn.addEventListener('click', () => runAction(async () => {
        await window.DpNetAPI.adminDeleteSeat(btn.dataset.delSeat);
        await loadAdminData(false);
        showToast('Unit PC dihapus.', 'success');
      })));
      return;
    }

    if (state.tab === 'bookings') {
      titleEl.textContent = 'Booking Management';
      const scoped = computeScopedData(admin, seats);
      const periodLabel = getActivePeriodLabel();

      content.innerHTML = `
        <div class="panel-header-row">
          <h2>Booking (${scoped.bookings.length})</h2>
          <div class="panel-header-meta">
            <span class="daily-summary-pill">Pendapatan Booking: <strong>${formatRp(scoped.revenueByType['Booking Seat'])}</strong></span>
          </div>
        </div>
        ${renderDateToolbar()}
        ${!scoped.bookings.length ? `<div class="ui-state-box">Belum ada data booking pada periode ${esc(periodLabel)}.</div>` : `
          <div class="table-scroll">
            <table class="data-table">
              <thead><tr><th>ID</th><th>Member</th><th>Seat</th><th>Game</th><th>Jadwal</th><th>Total</th><th>Status</th><th>Aksi</th></tr></thead>
              <tbody>
                ${scoped.bookings.map(b => `
                  <tr>
                    <td class="mono">${esc(b.id)}</td>
                    <td>${esc(b.userName)}</td>
                    <td class="mono"><strong>${esc(b.seatCode)}</strong></td>
                    <td>${esc(b.game)}</td>
                    <td>${esc(b.date)} ${esc(b.startTime)} (${b.durationHours}j)</td>
                    <td class="mono">${formatRp(b.totalPrice)}</td>
                    <td><span class="status-tag ${statusClass(b.status)}">${esc(b.status)}</span></td>
                    <td class="table-actions">
                      <select class="select-field" style="min-height:36px; width:auto;" data-bkg-st="${esc(b.id)}">
                        ${['Booked', 'Active', 'Completed', 'Cancelled'].map(st => `<option value="${st}" ${b.status === st ? 'selected' : ''}>${st}</option>`).join('')}
                      </select>
                      <button type="button" class="btn btn-danger btn-sm" data-del-bkg="${esc(b.id)}">Hapus</button>
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        `}
      `;
      bindDateToolbar(content);
      content.querySelectorAll('[data-bkg-st]').forEach(sel => sel.addEventListener('change', () => runAction(async () => {
        await window.DpNetAPI.adminUpdateBooking(sel.dataset.bkgSt, { status: sel.value });
        await loadAdminData(false);
        showToast('Status booking diperbarui.', 'success');
      })));
      content.querySelectorAll('[data-del-bkg]').forEach(btn => btn.addEventListener('click', () => runAction(async () => {
        await window.DpNetAPI.adminDeleteBooking(btn.dataset.delBkg);
        await loadAdminData(false);
        showToast('Booking dihapus.', 'success');
      })));
      return;
    }

    if (state.tab === 'packages') {
      titleEl.textContent = 'Package Management';
      content.innerHTML = `
        <div class="panel-header-row">
          <h2>Paket Gaming (${packages.length})</h2>
          <button type="button" class="btn btn-primary btn-sm" id="adm-add-pkg">Tambah Paket</button>
        </div>
        <div class="table-scroll">
          <table class="data-table">
            <thead><tr><th>Nama</th><th>Kategori</th><th>Durasi</th><th>Harga</th><th>Label</th><th>Aksi</th></tr></thead>
            <tbody>
              ${packages.map(p => `
                <tr>
                  <td><strong>${esc(p.name)}</strong></td>
                  <td>${esc(p.category)}</td>
                  <td>${esc(p.durationHours)} jam</td>
                  <td class="mono">${formatRp(p.price)}</td>
                  <td>${esc(p.promoLabel || '-')}</td>
                  <td class="table-actions">
                    <button type="button" class="btn btn-outline btn-sm" data-edit-pkg="${esc(p.id)}">Edit</button>
                    <button type="button" class="btn btn-danger btn-sm" data-del-pkg="${esc(p.id)}">Hapus</button>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;
      content.querySelector('#adm-add-pkg').addEventListener('click', () => openPackageModal(null));
      content.querySelectorAll('[data-edit-pkg]').forEach(btn => btn.addEventListener('click', () => openPackageModal(packages.find(x => x.id === btn.dataset.editPkg))));
      content.querySelectorAll('[data-del-pkg]').forEach(btn => btn.addEventListener('click', () => runAction(async () => {
        await window.DpNetAPI.adminDeletePackage(btn.dataset.delPkg);
        await loadAdminData(false);
        showToast('Paket dihapus.', 'success');
      })));
      return;
    }

    if (state.tab === 'menu') {
      titleEl.textContent = 'Menu Management';
      content.innerHTML = `
        <div class="panel-header-row">
          <h2>Menu Kantin (${menu.length})</h2>
          <button type="button" class="btn btn-primary btn-sm" id="adm-add-menu">Tambah Menu</button>
        </div>
        <div class="table-scroll">
          <table class="data-table">
            <thead><tr><th>Menu</th><th>Kategori</th><th>Harga</th><th>Stok</th><th>Aksi</th></tr></thead>
            <tbody>
              ${menu.map(m => `
                <tr>
                  <td><strong>${esc(m.name)}</strong></td>
                  <td>${esc(m.category)}</td>
                  <td class="mono">${formatRp(m.price)}</td>
                  <td class="mono">${esc(m.stock)}</td>
                  <td class="table-actions">
                    <button type="button" class="btn btn-outline btn-sm" data-edit-menu="${esc(m.id)}">Edit</button>
                    <button type="button" class="btn btn-danger btn-sm" data-del-menu="${esc(m.id)}">Hapus</button>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;
      content.querySelector('#adm-add-menu').addEventListener('click', () => openMenuModal(null));
      content.querySelectorAll('[data-edit-menu]').forEach(btn => btn.addEventListener('click', () => openMenuModal(menu.find(x => x.id === btn.dataset.editMenu))));
      content.querySelectorAll('[data-del-menu]').forEach(btn => btn.addEventListener('click', () => runAction(async () => {
        await window.DpNetAPI.adminDeleteMenu(btn.dataset.delMenu);
        await loadAdminData(false);
        showToast('Menu dihapus.', 'success');
      })));
      return;
    }

    if (state.tab === 'orders') {
      titleEl.textContent = 'Order Management';
      const scoped = computeScopedData(admin, seats);
      const periodLabel = getActivePeriodLabel();
      const paidOrdersTotal = scoped.orders
        .filter(o => o.paymentStatus === 'Paid' && o.status !== 'Dibatalkan')
        .reduce((sum, o) => sum + Number(o.totalPrice || 0), 0);

      content.innerHTML = `
        <div class="panel-header-row">
          <h2>Pesanan Kantin (${scoped.orders.length})</h2>
          <div class="panel-header-meta">
            <span class="daily-summary-pill">Pendapatan Kantin: <strong>${formatRp(paidOrdersTotal)}</strong></span>
          </div>
        </div>
        ${renderDateToolbar()}
        ${!scoped.orders.length ? `<div class="ui-state-box">Belum ada pesanan kantin pada periode ${esc(periodLabel)}.</div>` : `
          <div class="table-scroll">
            <table class="data-table">
              <thead><tr><th>ID</th><th>Waktu</th><th>Member</th><th>Seat</th><th>Item</th><th>Total</th><th>Status</th></tr></thead>
              <tbody>
                ${scoped.orders.map(o => `
                  <tr>
                    <td class="mono">${esc(o.id)}</td>
                    <td>${formatDateTime(o.createdAt)}</td>
                    <td>${esc(o.userName)}</td>
                    <td class="mono"><strong>${esc(o.seatCode)}</strong></td>
                    <td>${o.items.map(i => `${esc(i.name)} x${i.qty}`).join(', ')}${o.notes ? `<br><small>${esc(o.notes)}</small>` : ''}</td>
                    <td class="mono">${formatRp(o.totalPrice)}</td>
                    <td>
                      <select class="select-field" style="min-height:36px; width:auto;" data-ord-st="${esc(o.id)}">
                        ${['Pending', 'Diproses', 'Selesai', 'Dibatalkan'].map(st => `<option value="${st}" ${o.status === st ? 'selected' : ''}>${st}</option>`).join('')}
                      </select>
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        `}
      `;
      bindDateToolbar(content);
      content.querySelectorAll('[data-ord-st]').forEach(sel => sel.addEventListener('change', () => runAction(async () => {
        await window.DpNetAPI.adminUpdateOrder(sel.dataset.ordSt, { status: sel.value });
        await loadAdminData(false);
        showToast(`Status pesanan: ${sel.value}`, 'success');
      })));
      return;
    }

    if (state.tab === 'members') {
      titleEl.textContent = 'Data Member dp-Net';
      const customers = admin.users.filter(u => u.role === 'customer');
      content.innerHTML = `
        <div class="panel-header-row"><h2>Data Member dp-Net (${customers.length})</h2></div>
        ${!customers.length ? `<div class="ui-state-box">Belum ada member terdaftar.</div>` : `
          <div class="table-scroll">
            <table class="data-table">
              <thead><tr><th>Nama</th><th>Username</th><th>HP</th><th>Status</th><th>Poin</th><th>Saldo Wallet</th><th>Aksi</th></tr></thead>
              <tbody>
                ${customers.map(c => `
                  <tr>
                    <td><strong>${esc(c.fullName)}</strong></td>
                    <td class="mono">${esc(c.username)}</td>
                    <td class="mono">${esc(c.phone)}</td>
                    <td><span class="status-tag ${c.status === 'active' ? 'status-available' : 'status-maintenance'}">${c.status === 'active' ? 'Member Aktif' : 'Nonaktif'}</span></td>
                    <td class="mono">${esc(c.points)}</td>
                    <td class="mono">${formatRp(c.walletBalance)}</td>
                    <td><button type="button" class="btn btn-outline btn-sm" data-edit-mbr="${esc(c.id)}">Atur Saldo &amp; Poin</button></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        `}
      `;
      content.querySelectorAll('[data-edit-mbr]').forEach(btn => btn.addEventListener('click', () => openMemberModal(customers.find(x => x.id === btn.dataset.editMbr))));
      return;
    }

    if (state.tab === 'promos') {
      titleEl.textContent = 'Promo Management';
      content.innerHTML = `
        <div class="panel-header-row">
          <h2>Promo (${admin.promos.length})</h2>
          <button type="button" class="btn btn-primary btn-sm" id="adm-add-promo">Tambah Promo</button>
        </div>
        <div class="table-scroll">
          <table class="data-table">
            <thead><tr><th>Kode</th><th>Judul</th><th>Diskon</th><th>Berlaku</th><th>Status</th><th>Aksi</th></tr></thead>
            <tbody>
              ${admin.promos.map(p => `
                <tr>
                  <td class="mono"><strong>${esc(p.code)}</strong></td>
                  <td>${esc(p.title)}</td>
                  <td class="mono">${esc(p.discountPercent)}%</td>
                  <td class="mono">${esc(p.validUntil)}</td>
                  <td><span class="status-tag ${p.active ? 'status-available' : 'status-maintenance'}">${p.active ? 'Aktif' : 'Nonaktif'}</span></td>
                  <td class="table-actions">
                    <button type="button" class="btn btn-outline btn-sm" data-edit-prm="${esc(p.id)}">Edit</button>
                    <button type="button" class="btn btn-danger btn-sm" data-del-prm="${esc(p.id)}">Hapus</button>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;
      content.querySelector('#adm-add-promo').addEventListener('click', () => openPromoModal(null));
      content.querySelectorAll('[data-edit-prm]').forEach(btn => btn.addEventListener('click', () => openPromoModal(admin.promos.find(x => x.id === btn.dataset.editPrm))));
      content.querySelectorAll('[data-del-prm]').forEach(btn => btn.addEventListener('click', () => runAction(async () => {
        await window.DpNetAPI.adminDeletePromo(btn.dataset.delPrm);
        await loadAdminData(false);
        showToast('Promo dihapus.', 'success');
      })));
      return;
    }

    if (state.tab === 'transactions') {
      titleEl.textContent = 'Transaksi';
      const scoped = computeScopedData(admin, seats);
      const periodLabel = getActivePeriodLabel();

      content.innerHTML = `
        <div class="panel-header-row">
          <h2>Transaksi &amp; Verifikasi Pembayaran (${scoped.transactions.length})</h2>
          <div class="panel-header-meta">
            <span class="daily-summary-pill">Lunas: <strong>${formatRp(scoped.totalRevenue)}</strong> (${scoped.paidTx.length})</span>
          </div>
        </div>
        ${renderDateToolbar()}
        ${!scoped.transactions.length ? `<div class="ui-state-box">Belum ada transaksi pada periode ${esc(periodLabel)}.</div>` : `
          <div class="table-scroll">
            <table class="data-table">
              <thead><tr><th>ID</th><th>Waktu</th><th>Member</th><th>Keterangan</th><th>Metode</th><th>Nominal</th><th>Status</th><th>Aksi</th></tr></thead>
              <tbody>
                ${scoped.transactions.map(t => `
                  <tr>
                    <td class="mono">${esc(t.id)}</td>
                    <td>${formatDateTime(t.createdAt)}</td>
                    <td>${esc(t.userName)}</td>
                    <td>${esc(t.description)}${t.proofNote ? `<br><small>Bukti: ${esc(t.proofNote)}</small>` : ''}</td>
                    <td style="text-transform:uppercase;">${esc(t.paymentMethod)}</td>
                    <td class="mono">${formatRp(t.amount)}</td>
                    <td><span class="status-tag ${statusClass(t.status)}">${esc(t.status)}</span></td>
                    <td class="table-actions">
                      ${(t.status === 'Pending' || t.status === 'Waiting Verification') ? `
                        <button type="button" class="btn btn-primary btn-sm" data-verify-tx="${esc(t.id)}">Sahkan Paid</button>
                        <button type="button" class="btn btn-danger btn-sm" data-reject-tx="${esc(t.id)}">Tolak</button>
                      ` : '-'}
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        `}
      `;
      bindDateToolbar(content);
      content.querySelectorAll('[data-verify-tx]').forEach(btn => btn.addEventListener('click', () => runAction(async () => {
        await window.DpNetAPI.adminUpdateTransaction(btn.dataset.verifyTx, { status: 'Paid' });
        await loadAdminData(false);
        showToast('Transaksi disahkan Paid.', 'success');
      })));
      content.querySelectorAll('[data-reject-tx]').forEach(btn => btn.addEventListener('click', () => runAction(async () => {
        await window.DpNetAPI.adminUpdateTransaction(btn.dataset.rejectTx, { status: 'Rejected' });
        await loadAdminData(false);
        showToast('Transaksi ditolak.', 'info');
      })));
      return;
    }

    if (state.tab === 'reports') {
      titleEl.textContent = 'Laporan';
      const scoped = computeScopedData(admin, seats);
      const todayWib = getTodayWib();
      const dailyHistory = admin.dailyHistory || [];

      content.innerHTML = `
        <div class="panel-header-row">
          <h2>Laporan Keuangan dp-Net</h2>
          <button type="button" class="btn btn-primary btn-sm" id="btn-csv">
            ${scoped.isAll ? 'Unduh CSV (Semua)' : `Unduh CSV (${esc(formatDateId(scoped.activeKey))})`}
          </button>
        </div>
        ${renderDateToolbar()}
        <div class="kpi-grid">
          <div class="kpi-box"><span class="kpi-label">Pendapatan</span><span class="kpi-value">${formatRp(scoped.totalRevenue)}</span></div>
          <div class="kpi-box"><span class="kpi-label">Transaksi Lunas</span><span class="kpi-value">${scoped.paidTx.length}</span></div>
          <div class="kpi-box"><span class="kpi-label">Booking</span><span class="kpi-value">${scoped.bookings.length}</span></div>
          <div class="kpi-box"><span class="kpi-label">Order Kantin</span><span class="kpi-value">${scoped.orders.length}</span></div>
        </div>
        <div class="table-scroll">
          <table class="data-table">
            <thead><tr><th>Kategori</th><th>Nominal Lunas</th></tr></thead>
            <tbody>
              ${Object.entries(scoped.revenueByType).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="mono"><strong>${formatRp(v)}</strong></td></tr>`).join('')}
            </tbody>
          </table>
        </div>
        <div>
          <h3 style="margin-bottom:10px;">Rekap Pendapatan Harian (Riwayat per Tanggal)</h3>
          <div class="table-scroll">
            <table class="data-table">
              <thead><tr><th>Tanggal</th><th>Transaksi Lunas</th><th>Booking</th><th>Order Kantin</th><th>Total Pendapatan</th><th>Aksi</th></tr></thead>
              <tbody>
                ${dailyHistory.map(row => {
                  const isSelected = !scoped.isAll && scoped.activeKey === row.date;
                  const isTodayRow = row.date === todayWib;
                  return `
                    <tr class="${isSelected ? 'history-row-active' : ''}">
                      <td><strong>${esc(formatDateId(row.date))}</strong>${isTodayRow ? ' <span class="status-tag status-available">Hari Ini</span>' : ''}</td>
                      <td class="mono">${row.paidTransactions} / ${row.totalTransactions}</td>
                      <td class="mono">${row.bookingsCount}</td>
                      <td class="mono">${row.ordersCount}</td>
                      <td class="mono"><strong>${formatRp(row.revenue)}</strong></td>
                      <td class="table-actions">
                        <button type="button" class="btn btn-outline btn-sm" data-pick-history-date="${esc(row.date)}">Lihat</button>
                        <button type="button" class="btn btn-ghost btn-sm" data-csv-date="${esc(row.date)}">CSV</button>
                      </td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        </div>
      `;
      bindDateToolbar(content);
      content.querySelector('#btn-csv').addEventListener('click', () => runAction(async () => {
        await window.DpNetAPI.adminDownloadReportCsv(scoped.isAll ? 'ALL' : scoped.activeKey);
        showToast('Laporan CSV diunduh.', 'success');
      }));
      content.querySelectorAll('[data-pick-history-date]').forEach(btn => btn.addEventListener('click', () => {
        const picked = btn.dataset.pickHistoryDate;
        state.selectedDate = picked;
        if (picked === todayWib) state.dateMode = 'today';
        else if (picked === shiftDateKey(todayWib, -1)) state.dateMode = 'yesterday';
        else state.dateMode = 'custom';
        renderTab();
      }));
      content.querySelectorAll('[data-csv-date]').forEach(btn => btn.addEventListener('click', () => runAction(async () => {
        const picked = btn.dataset.csvDate;
        await window.DpNetAPI.adminDownloadReportCsv(picked);
        showToast(`Laporan CSV ${formatDateId(picked)} diunduh.`, 'success');
      })));
      return;
    }

    if (state.tab === 'users') {
      titleEl.textContent = 'Akun User';
      const resets = (admin.resetRequests || []).filter(r => r.status === 'Pending');
      content.innerHTML = `
        <div class="panel-header-row"><h2>Akun User (${admin.users.length})</h2></div>
        ${resets.length ? `
          <div class="summary-box">
            <strong>Permintaan Reset Password Masuk (${resets.length})</strong>
            ${resets.map(r => `<div class="summary-row"><span>${esc(r.fullName)} (@${esc(r.username)}, HP: ${esc(r.phone)})</span><span class="mono">${esc(r.id)}</span></div>`).join('')}
          </div>
        ` : ''}
        <div class="table-scroll">
          <table class="data-table">
            <thead><tr><th>Nama</th><th>Username</th><th>Email</th><th>Role</th><th>Status</th><th>Aksi</th></tr></thead>
            <tbody>
              ${admin.users.map(u => `
                <tr>
                  <td><strong>${esc(u.fullName)}</strong></td>
                  <td class="mono">${esc(u.username)}</td>
                  <td>${esc(u.email)}</td>
                  <td>${esc(u.role)}</td>
                  <td><span class="status-tag ${u.status === 'active' ? 'status-available' : 'status-maintenance'}">${esc(u.status)}</span></td>
                  <td class="table-actions">
                    <button type="button" class="btn btn-outline btn-sm" data-usr-rst="${esc(u.id)}">Reset Pass</button>
                    ${u.id !== user.id ? `
                      <button type="button" class="btn btn-outline btn-sm" data-usr-st="${esc(u.id)}" data-cur="${esc(u.status)}">${u.status === 'active' ? 'Nonaktifkan' : 'Aktifkan'}</button>
                      <button type="button" class="btn btn-danger btn-sm" data-usr-del="${esc(u.id)}">Hapus</button>
                    ` : ''}
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;
      content.querySelectorAll('[data-usr-rst]').forEach(btn => btn.addEventListener('click', () => {
        const target = admin.users.find(x => x.id === btn.dataset.usrRst);
        if (!target) return;
        openModal(`Reset Password: ${target.fullName}`, `
          <form id="f-rst-pass" class="form-stack">
            <div class="form-field">
              <label for="new-u-pass">Password Baru (min. 6 karakter)</label>
              <input type="text" id="new-u-pass" class="input-field" placeholder="Masukkan password sementara" required minlength="6">
            </div>
            <button type="submit" class="btn btn-primary">Simpan Password Baru</button>
          </form>
        `, (body) => {
          body.querySelector('#f-rst-pass').addEventListener('submit', (e) => {
            e.preventDefault();
            runAction(async () => {
              await window.DpNetAPI.adminUpdateUser(target.id, { resetPassword: body.querySelector('#new-u-pass').value });
              await loadAdminData(false);
              closeModal();
              showToast(`Password ${target.username} berhasil direset.`, 'success');
            });
          });
        });
      }));
      content.querySelectorAll('[data-usr-st]').forEach(btn => btn.addEventListener('click', () => runAction(async () => {
        await window.DpNetAPI.adminUpdateUser(btn.dataset.usrSt, { status: btn.dataset.cur === 'active' ? 'suspended' : 'active' });
        await loadAdminData(false);
        showToast('Status user diperbarui.', 'success');
      })));
      content.querySelectorAll('[data-usr-del]').forEach(btn => btn.addEventListener('click', () => runAction(async () => {
        await window.DpNetAPI.adminDeleteUser(btn.dataset.usrDel);
        await loadAdminData(false);
        showToast('User dihapus.', 'success');
      })));
      return;
    }

    if (state.tab === 'settings') {
      titleEl.textContent = 'Pengaturan Website & QRIS DANA';
      content.innerHTML = `
        <div class="panel-header-row"><h2>Pengaturan Website dp-Net, Kontak &amp; QRIS DANA</h2></div>
        <form id="form-adm-settings" class="form-stack" style="max-width:640px;">
          <div class="form-grid-2">
            <div class="form-field"><label for="set-name">Nama Warnet</label><input type="text" id="set-name" class="input-field" value="${esc(settings.siteName)}" required></div>
            <div class="form-field"><label for="set-hours">Jam Operasional</label><input type="text" id="set-hours" class="input-field" value="${esc(settings.operatingHours)}" required></div>
          </div>
          <div class="form-field"><label for="set-address">Alamat</label><textarea id="set-address" class="textarea-field" required>${esc(settings.address)}</textarea></div>
          <div class="form-grid-2">
            <div class="form-field"><label for="set-phone">No. Telepon &amp; DANA</label><input type="text" id="set-phone" class="input-field mono" value="${esc(settings.phone)}" required></div>
            <div class="form-field"><label for="set-wa">No. WhatsApp (kode 62)</label><input type="text" id="set-wa" class="input-field mono" value="${esc(settings.whatsapp)}" required></div>
          </div>
          <div class="form-field"><label for="set-wamsg">Pesan Otomatis WhatsApp</label><textarea id="set-wamsg" class="textarea-field">${esc(settings.whatsappMessage || '')}</textarea></div>
          <div class="form-grid-2">
            <div class="form-field"><label for="set-ig">Instagram URL</label><input type="url" id="set-ig" class="input-field" value="${esc(settings.instagramUrl || '')}"></div>
            <div class="form-field"><label for="set-tt">TikTok URL</label><input type="url" id="set-tt" class="input-field" value="${esc(settings.tiktokUrl || '')}"></div>
          </div>
          <div class="form-field"><label for="set-maps">Link Google Maps</label><input type="url" id="set-maps" class="input-field" value="${esc(settings.mapsUrl)}" required></div>
          <div class="form-field">
            <label for="set-qris-file">Upload Gambar QRIS DANA Bisnis Resmi (Opsional)</label>
            <input type="file" id="set-qris-file" accept="image/*" class="input-field">
            <span class="form-help">Unggah QRIS All Payment dari DANA Bisnis agar pelanggan langsung scan ke saldo DANA ${esc(settings.danaNumber || settings.phone)}.</span>
            ${settings.qrisImageUrl ? `<img src="${esc(settings.qrisImageUrl)}" alt="QRIS DANA Bisnis aktif" width="180" height="220" style="margin-top:8px; background:#ffffff; padding:8px; border-radius:8px; object-fit:contain;">` : ''}
          </div>
          <button type="submit" class="btn btn-primary">Simpan Pengaturan</button>
        </form>
      `;
      let uploadedQris = settings.qrisImageUrl || '';
      content.querySelector('#set-qris-file').addEventListener('change', (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => { uploadedQris = String(reader.result || ''); showToast('Gambar QRIS siap disimpan.', 'info'); };
        reader.readAsDataURL(file);
      });
      content.querySelector('#form-adm-settings').addEventListener('submit', (e) => {
        e.preventDefault();
        runAction(async () => {
          const phoneVal = content.querySelector('#set-phone').value.trim();
          await window.DpNetAPI.adminUpdateSettings({
            siteName: content.querySelector('#set-name').value,
            operatingHours: content.querySelector('#set-hours').value,
            address: content.querySelector('#set-address').value,
            phone: phoneVal,
            danaNumber: phoneVal,
            whatsapp: content.querySelector('#set-wa').value.trim(),
            whatsappMessage: content.querySelector('#set-wamsg').value.trim(),
            instagramUrl: content.querySelector('#set-ig').value.trim(),
            tiktokUrl: content.querySelector('#set-tt').value.trim(),
            mapsUrl: content.querySelector('#set-maps').value.trim(),
            qrisImageUrl: uploadedQris
          });
          await loadAdminData(false);
          showToast('Pengaturan website & QRIS DANA tersimpan.', 'success');
        });
      });
    }
  }

  function openSeatModal(seat) {
    const isEdit = Boolean(seat);
    openModal(isEdit ? `Edit ${seat.code}` : 'Tambah PC', `
      <form id="f-seat" class="form-stack">
        <div class="form-grid-2">
          <div class="form-field"><label for="as-code">Kode PC</label><input type="text" id="as-code" class="input-field" value="${esc(seat ? seat.code : `PC-${state.bootstrap.seats.length + 1}`)}" required></div>
          <div class="form-field"><label for="as-zone">Zona</label><select id="as-zone" class="select-field"><option value="Reguler" ${seat && seat.zone === 'Reguler' ? 'selected' : ''}>Reguler</option><option value="Gaming VIP" ${seat && seat.zone === 'Gaming VIP' ? 'selected' : ''}>Gaming VIP</option></select></div>
        </div>
        <div class="form-field"><label for="as-specs">Spesifikasi</label><input type="text" id="as-specs" class="input-field" value="${esc(seat ? seat.specs : 'Intel i5-12400F, RTX 3060, 16GB RAM, 165Hz')}" required></div>
        <div class="form-grid-2">
          <div class="form-field"><label for="as-rate">Tarif/Jam</label><input type="number" id="as-rate" class="input-field mono" value="${seat ? seat.hourlyRate : 8000}" required></div>
          <div class="form-field"><label for="as-st">Status</label><select id="as-st" class="select-field">${['Available', 'Occupied', 'Booked', 'Maintenance'].map(x => `<option value="${x}" ${seat && seat.status === x ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
        </div>
        <div class="form-grid-2">
          <div class="form-field"><label for="as-u">Pemain</label><input type="text" id="as-u" class="input-field" value="${esc(seat ? seat.currentUser : '')}"></div>
          <div class="form-field"><label for="as-g">Game</label><input type="text" id="as-g" class="input-field" value="${esc(seat ? seat.currentGame : '')}"></div>
        </div>
        <div class="form-field"><label for="as-m">Sisa Waktu (Menit, 0 = tetap)</label><input type="number" id="as-m" class="input-field mono" value="0" min="0"></div>
        <button type="submit" class="btn btn-primary">Simpan</button>
      </form>
    `, (body) => {
      body.querySelector('#f-seat').addEventListener('submit', (e) => {
        e.preventDefault();
        runAction(async () => {
          const payload = {
            code: body.querySelector('#as-code').value,
            zone: body.querySelector('#as-zone').value,
            specs: body.querySelector('#as-specs').value,
            hourlyRate: Number(body.querySelector('#as-rate').value),
            status: body.querySelector('#as-st').value,
            currentUser: body.querySelector('#as-u').value,
            currentGame: body.querySelector('#as-g').value,
            durationMinutes: Number(body.querySelector('#as-m').value)
          };
          if (isEdit) await window.DpNetAPI.adminUpdateSeat(seat.id, payload);
          else await window.DpNetAPI.adminCreateSeat(payload);
          await loadAdminData(false);
          closeModal();
          showToast('Unit PC tersimpan.', 'success');
        });
      });
    });
  }

  function openPackageModal(pkg) {
    const isEdit = Boolean(pkg);
    openModal(isEdit ? `Edit ${pkg.name}` : 'Tambah Paket', `
      <form id="f-pkg" class="form-stack">
        <div class="form-grid-2">
          <div class="form-field"><label for="ap-n">Nama</label><input type="text" id="ap-n" class="input-field" value="${esc(pkg ? pkg.name : '')}" required></div>
          <div class="form-field"><label for="ap-c">Kategori</label><input type="text" id="ap-c" class="input-field" value="${esc(pkg ? pkg.category : 'Gaming')}" required></div>
        </div>
        <div class="form-grid-2">
          <div class="form-field"><label for="ap-h">Durasi (Jam)</label><input type="number" id="ap-h" class="input-field mono" value="${pkg ? pkg.durationHours : 2}" min="1" required></div>
          <div class="form-field"><label for="ap-p">Harga (Rp)</label><input type="number" id="ap-p" class="input-field mono" value="${pkg ? pkg.price : 15000}" min="0" required></div>
        </div>
        <div class="form-field"><label for="ap-l">Label Promo</label><input type="text" id="ap-l" class="input-field" value="${esc(pkg ? pkg.promoLabel : '')}"></div>
        <div class="form-field"><label for="ap-d">Deskripsi</label><textarea id="ap-d" class="textarea-field" required>${esc(pkg ? pkg.description : '')}</textarea></div>
        <button type="submit" class="btn btn-primary">Simpan</button>
      </form>
    `, (body) => {
      body.querySelector('#f-pkg').addEventListener('submit', (e) => {
        e.preventDefault();
        runAction(async () => {
          const payload = {
            name: body.querySelector('#ap-n').value,
            category: body.querySelector('#ap-c').value,
            durationHours: Number(body.querySelector('#ap-h').value),
            price: Number(body.querySelector('#ap-p').value),
            promoLabel: body.querySelector('#ap-l').value,
            description: body.querySelector('#ap-d').value
          };
          if (isEdit) await window.DpNetAPI.adminUpdatePackage(pkg.id, payload);
          else await window.DpNetAPI.adminCreatePackage(payload);
          await loadAdminData(false);
          closeModal();
          showToast('Paket tersimpan.', 'success');
        });
      });
    });
  }

  function openMenuModal(item) {
    const isEdit = Boolean(item);
    openModal(isEdit ? `Edit ${item.name}` : 'Tambah Menu', `
      <form id="f-menu" class="form-stack">
        <div class="form-grid-2">
          <div class="form-field"><label for="am-n">Nama</label><input type="text" id="am-n" class="input-field" value="${esc(item ? item.name : '')}" required></div>
          <div class="form-field"><label for="am-c">Kategori</label><select id="am-c" class="select-field">${['Minuman', 'Makanan', 'Snack', 'Paket Combo'].map(c => `<option value="${c}" ${item && item.category === c ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
        </div>
        <div class="form-grid-2">
          <div class="form-field"><label for="am-p">Harga</label><input type="number" id="am-p" class="input-field mono" value="${item ? item.price : 12000}" required></div>
          <div class="form-field"><label for="am-s">Stok</label><input type="number" id="am-s" class="input-field mono" value="${item ? item.stock : 25}" required></div>
        </div>
        <div class="form-field"><label for="am-i">Foto</label><select id="am-i" class="select-field">${IMAGE_PRESETS.map(p => `<option value="${p.value}" ${item && item.image === p.value ? 'selected' : ''}>${p.label}</option>`).join('')}</select></div>
        <div class="form-field"><label for="am-d">Deskripsi</label><textarea id="am-d" class="textarea-field" required>${esc(item ? item.description : '')}</textarea></div>
        <button type="submit" class="btn btn-primary">Simpan</button>
      </form>
    `, (body) => {
      body.querySelector('#f-menu').addEventListener('submit', (e) => {
        e.preventDefault();
        runAction(async () => {
          const payload = {
            name: body.querySelector('#am-n').value,
            category: body.querySelector('#am-c').value,
            price: Number(body.querySelector('#am-p').value),
            stock: Number(body.querySelector('#am-s').value),
            image: body.querySelector('#am-i').value,
            description: body.querySelector('#am-d').value
          };
          if (isEdit) await window.DpNetAPI.adminUpdateMenu(item.id, payload);
          else await window.DpNetAPI.adminCreateMenu(payload);
          await loadAdminData(false);
          closeModal();
          showToast('Menu tersimpan.', 'success');
        });
      });
    });
  }

  function openMemberModal(m) {
    if (!m) return;
    openModal(`Atur Member: ${m.fullName}`, `
      <form id="f-mbr" class="form-stack">
        <div class="form-grid-2">
          <div class="form-field"><label for="mp">Poin Member</label><input type="number" id="mp" class="input-field mono" value="${m.points}" required></div>
          <div class="form-field"><label for="mb">Saldo Wallet (Rp)</label><input type="number" id="mb" class="input-field mono" value="${m.walletBalance}" required></div>
        </div>
        <button type="submit" class="btn btn-primary">Simpan</button>
      </form>
    `, (body) => {
      body.querySelector('#f-mbr').addEventListener('submit', (e) => {
        e.preventDefault();
        runAction(async () => {
          await window.DpNetAPI.adminUpdateUser(m.id, {
            points: Number(body.querySelector('#mp').value),
            walletBalance: Number(body.querySelector('#mb').value)
          });
          await loadAdminData(false);
          closeModal();
          showToast('Data member diperbarui.', 'success');
        });
      });
    });
  }

  function openPromoModal(p) {
    const isEdit = Boolean(p);
    openModal(isEdit ? `Edit ${p.code}` : 'Tambah Promo', `
      <form id="f-prm" class="form-stack">
        <div class="form-grid-2">
          <div class="form-field"><label for="pc">Kode</label><input type="text" id="pc" class="input-field mono" value="${esc(p ? p.code : '')}" required></div>
          <div class="form-field"><label for="pd">Diskon (%)</label><input type="number" id="pd" class="input-field mono" value="${p ? p.discountPercent : 10}" required></div>
        </div>
        <div class="form-field"><label for="pt">Judul</label><input type="text" id="pt" class="input-field" value="${esc(p ? p.title : '')}" required></div>
        <div class="form-field"><label for="pds">Deskripsi</label><textarea id="pds" class="textarea-field" required>${esc(p ? p.description : '')}</textarea></div>
        <div class="form-grid-2">
          <div class="form-field"><label for="pv">Berlaku Sampai</label><input type="date" id="pv" class="input-field" value="${esc(p ? p.validUntil : '2026-12-31')}" required></div>
          <div class="form-field"><label for="pa">Status</label><select id="pa" class="select-field"><option value="true" ${!p || p.active ? 'selected' : ''}>Aktif</option><option value="false" ${p && !p.active ? 'selected' : ''}>Nonaktif</option></select></div>
        </div>
        <button type="submit" class="btn btn-primary">Simpan</button>
      </form>
    `, (body) => {
      body.querySelector('#f-prm').addEventListener('submit', (e) => {
        e.preventDefault();
        runAction(async () => {
          const payload = {
            code: body.querySelector('#pc').value.trim().toUpperCase(),
            discountPercent: Number(body.querySelector('#pd').value),
            title: body.querySelector('#pt').value,
            description: body.querySelector('#pds').value,
            validUntil: body.querySelector('#pv').value,
            active: body.querySelector('#pa').value === 'true'
          };
          if (isEdit) await window.DpNetAPI.adminUpdatePromo(p.id, payload);
          else await window.DpNetAPI.adminCreatePromo(payload);
          await loadAdminData(false);
          closeModal();
          showToast('Promo disimpan.', 'success');
        });
      });
    });
  }

  async function handleAdminLogout() {
    try { await window.DpNetAPI.logout(); } catch {}
    window.DpNetAPI.setToken('');
    state.knownOrderIds = null;
    state.knownVerifyTxIds = null;
    await loadAdminData(false);
    showToast('Keluar dari Panel Admin dp-Net.', 'info');
  }

  document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('btn-close-modal').addEventListener('click', closeModal);
    document.getElementById('global-modal-backdrop').addEventListener('click', (e) => {
      if (e.target.id === 'global-modal-backdrop') closeModal();
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });

    document.getElementById('btn-admin-sound').addEventListener('click', (e) => {
      state.soundEnabled = !state.soundEnabled;
      e.currentTarget.setAttribute('aria-pressed', String(state.soundEnabled));
      e.currentTarget.textContent = state.soundEnabled ? 'Suara Kasir: Aktif' : 'Suara Kasir: Mati';
      if (state.soundEnabled) playCashierChime();
    });

    document.getElementById('form-admin-login').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errBox = document.getElementById('admin-login-error');
      errBox.classList.add('is-hidden');
      try {
        const res = await window.DpNetAPI.login({
          identifier: document.getElementById('adm-login-id').value,
          password: document.getElementById('adm-login-pass').value,
          portal: 'admin'
        });
        window.DpNetAPI.setToken(res.token);
        await loadAdminData(false);
        showToast('Berhasil masuk ke Panel Admin dp-Net.', 'success');
      } catch (err) {
        errBox.textContent = err.message;
        errBox.classList.remove('is-hidden');
      }
    });

    document.querySelectorAll('[data-admin-tab]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.tab = btn.dataset.adminTab;
        document.getElementById('admin-sidebar').classList.remove('is-mobile-open');
        renderTab();
      });
    });

    document.getElementById('btn-admin-mobile-menu').addEventListener('click', (e) => {
      const open = document.getElementById('admin-sidebar').classList.toggle('is-mobile-open');
      e.currentTarget.setAttribute('aria-expanded', String(open));
    });

    document.getElementById('btn-header-admin-logout').addEventListener('click', handleAdminLogout);
    document.getElementById('btn-sidebar-admin-logout').addEventListener('click', handleAdminLogout);

    loadAdminData(false);
    startAdminPolling();
  });
})();
