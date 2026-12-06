'use strict';

(function () {
  const state = {
    bootstrap: null,
    view: 'public',
    customerTab: 'overview',
    seatFilter: 'ALL',
    seatSearch: '',
    menuCategory: 'ALL',
    menuSearch: '',
    cart: [],
    autoSyncEnabled: true,
    syncIntervalId: null,
    timerIntervalId: null,
    lastFocusedBeforeModal: null,
    isRefreshingExpired: false
  };

  const GAMES_LIST = [
    'Valorant',
    'Counter-Strike 2',
    'Dota 2',
    'GTA V Roleplay',
    'Genshin Impact',
    'Point Blank',
    'Apex Legends',
    'League of Legends',
    'Browsing / Tugas'
  ];

  const ASSET_VERSION = '20261206';
  function imgSrc(url) {
    if (!url || url.startsWith('data:') || url.includes('?')) return url || '';
    return `${url}?v=${ASSET_VERSION}`;
  }

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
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
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Asia/Jakarta'
    });
  }

  function formatCountdown(endsAtIso) {
    if (!endsAtIso) return { text: '00:00:00', remainSec: 0 };
    const diffMs = new Date(endsAtIso).getTime() - Date.now();
    const remainSec = Math.max(0, Math.floor(diffMs / 1000));
    const h = String(Math.floor(remainSec / 3600)).padStart(2, '0');
    const m = String(Math.floor((remainSec % 3600) / 60)).padStart(2, '0');
    const s = String(remainSec % 60).padStart(2, '0');
    return { text: `${h}:${m}:${s}`, remainSec };
  }

  function statusClass(status) {
    const s = String(status || '').toLowerCase();
    if (['available', 'paid', 'selesai', 'completed', 'active'].includes(s)) return 'status-available';
    if (['booked', 'diproses'].includes(s)) return 'status-booked';
    if (['occupied', 'pending', 'waiting verification'].includes(s)) return 'status-occupied';
    return 'status-maintenance';
  }

  function buildWaUrl(customText) {
    const s = (state.bootstrap && state.bootstrap.settings) || {};
    const waNum = s.whatsapp || '628889209319';
    const text = customText || s.whatsappMessage || 'Halo Admin dp-Net (Warnet Denis Putra), saya ingin booking PC atau main hari ini. Apakah ada seat tersedia?';
    return `https://wa.me/${encodeURIComponent(waNum)}?text=${encodeURIComponent(text)}`;
  }

  function showToast(message, type = 'info') {
    const region = document.getElementById('toast-region');
    if (!region) return;
    const item = document.createElement('div');
    item.className = `toast-item ${type === 'success' ? 'toast-success' : type === 'error' ? 'toast-error' : ''}`;
    item.innerHTML = `<span>${esc(message)}</span>`;
    region.appendChild(item);
    setTimeout(() => {
      item.style.opacity = '0';
      item.style.transform = 'translateY(8px)';
      setTimeout(() => item.remove(), 220);
    }, 3600);
  }

  function saveCart() {
    try { localStorage.setItem('dpnet_cart', JSON.stringify(state.cart)); } catch {}
    updateCartBadges();
  }

  function loadCart() {
    try {
      const raw = localStorage.getItem('dpnet_cart');
      if (raw) state.cart = JSON.parse(raw) || [];
    } catch {
      state.cart = [];
    }
    updateCartBadges();
  }

  function updateCartBadges() {
    const count = state.cart.reduce((sum, item) => sum + Number(item.qty || 0), 0);
    const el1 = document.getElementById('header-cart-count');
    const el2 = document.getElementById('menu-cart-count');
    if (el1) el1.textContent = String(count);
    if (el2) el2.textContent = String(count);
  }

  // =========================================================================
  // Animated Pop-Up Modal Controller
  // =========================================================================
  function openModal(title, htmlContent, onMount) {
    const backdrop = document.getElementById('global-modal-backdrop');
    const dialog = document.getElementById('global-modal-dialog');
    const heading = document.getElementById('modal-title');
    const body = document.getElementById('global-modal-body');

    state.lastFocusedBeforeModal = document.activeElement;
    heading.textContent = title;
    body.innerHTML = htmlContent;
    backdrop.classList.remove('is-hidden');
    requestAnimationFrame(() => {
      backdrop.classList.add('is-open');
      dialog.focus();
    });
    if (typeof onMount === 'function') onMount(body);
  }

  function closeModal() {
    const backdrop = document.getElementById('global-modal-backdrop');
    backdrop.classList.remove('is-open');
    setTimeout(() => {
      backdrop.classList.add('is-hidden');
      document.getElementById('global-modal-body').innerHTML = '';
      if (state.lastFocusedBeforeModal && typeof state.lastFocusedBeforeModal.focus === 'function') {
        state.lastFocusedBeforeModal.focus();
      }
    }, 200);
  }

  // =========================================================================
  // Data Loading & Views
  // =========================================================================
  async function loadBootstrap(silent = false) {
    const banner = document.getElementById('system-status-banner');
    try {
      const data = await window.DpNetAPI.bootstrap();
      state.bootstrap = data;
      banner.classList.add('is-hidden');
      renderAll();
    } catch (err) {
      if (!silent) {
        banner.textContent = `Tidak dapat terhubung ke server dp-Net (${err.message}). Jalankan "node server-backend-utama.js" lalu muat ulang.`;
        banner.classList.remove('is-hidden');
      }
    }
  }

  function switchView(nextView, scrollTargetId) {
    state.view = nextView;
    document.getElementById('view-public').classList.toggle('is-hidden', nextView !== 'public');
    document.getElementById('view-customer').classList.toggle('is-hidden', nextView !== 'customer');

    if (nextView === 'customer') renderCustomerDashboard();
    if (nextView === 'public' && scrollTargetId) {
      const el = document.getElementById(scrollTargetId);
      if (el) el.scrollIntoView({ behavior: 'smooth' });
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  // =========================================================================
  // Master Render
  // =========================================================================
  function renderAll() {
    if (!state.bootstrap) return;
    renderHeaderAndBrand();
    renderHeroStats();
    renderPromos();
    renderSeats();
    renderPackages();
    renderMenu();
    renderMemberSection();
    renderAboutAndContact();
    if (state.view === 'customer') renderCustomerDashboard();
  }

  function setText(id, value) {
    const el = document.getElementById(id);
    if (el) el.textContent = value;
  }

  function setHref(id, value) {
    const el = document.getElementById(id);
    if (el && value) el.href = value;
  }

  function renderHeaderAndBrand() {
    const { settings, user } = state.bootstrap;
    setText('brand-site-name', settings.siteName || 'dp-Net');
    setText('brand-site-tagline', settings.tagline || 'Warnet Denis Putra');

    const publicAuth = document.getElementById('public-auth-actions');
    const loggedIn = document.getElementById('logged-in-actions');
    const navSeatLabel = document.getElementById('nav-seat-label');
    const navAboutItem = document.getElementById('nav-about-item');
    const mobileAuth = document.getElementById('mobile-drawer-auth');
    const bottomAccLabel = document.getElementById('bottom-account-label');

    if (user && user.role === 'customer') {
      if (publicAuth) publicAuth.classList.add('is-hidden');
      if (loggedIn) loggedIn.classList.remove('is-hidden');
      setText('header-user-name', user.fullName);
      setText('header-user-avatar', (user.fullName || 'M').charAt(0).toUpperCase());
      if (navSeatLabel) navSeatLabel.textContent = 'Booking';
      if (navAboutItem) navAboutItem.classList.add('is-hidden');
      if (bottomAccLabel) bottomAccLabel.textContent = user.fullName.split(' ')[0];
      if (mobileAuth) {
        mobileAuth.innerHTML = `
          <button type="button" class="btn btn-primary" data-mobile-act="dashboard">Akun: ${esc(user.fullName)}</button>
          <button type="button" class="btn btn-outline" data-mobile-act="logout">Logout</button>
        `;
      }
    } else {
      if (publicAuth) publicAuth.classList.remove('is-hidden');
      if (loggedIn) loggedIn.classList.add('is-hidden');
      if (navSeatLabel) navSeatLabel.textContent = 'PC & Seat';
      if (navAboutItem) navAboutItem.classList.remove('is-hidden');
      if (bottomAccLabel) bottomAccLabel.textContent = 'Masuk';
      if (mobileAuth) {
        mobileAuth.innerHTML = `
          <button type="button" class="btn btn-outline" data-mobile-act="login">Masuk</button>
          <button type="button" class="btn btn-primary" data-mobile-act="register">Daftar</button>
        `;
      }
    }
  }

  function renderHeroStats() {
    const { seats, settings } = state.bootstrap;
    setText('hero-hours-text', settings.operatingHours);
    setText('stat-available-count', String(seats.filter(s => s.status === 'Available').length));
    setText('stat-occupied-count', String(seats.filter(s => s.status === 'Occupied').length));
    setText('stat-booked-count', String(seats.filter(s => s.status === 'Booked').length));
    setText('stat-total-count', String(seats.length));
  }

  function renderPromos() {
    const container = document.getElementById('active-promos-container');
    const promos = state.bootstrap.promos || [];
    if (!promos.length) {
      container.innerHTML = `<div class="ui-state-box">Belum ada promo aktif saat ini.</div>`;
      return;
    }
    container.innerHTML = promos.map(p => `
      <article class="promo-card">
        <div>
          <span class="promo-card-code">${esc(p.code)}</span>
          <h3>${esc(p.title)}</h3>
          <p>${esc(p.description)}</p>
        </div>
        <div class="promo-discount-tag">${esc(p.discountPercent)}% OFF</div>
      </article>
    `).join('');
  }

  function renderSeats() {
    const container = document.getElementById('seats-grid-container');
    const seats = state.bootstrap.seats || [];
    const q = state.seatSearch.trim().toLowerCase();

    const filtered = seats.filter(s => {
      const matchStatus = state.seatFilter === 'ALL' || s.status === state.seatFilter;
      const matchQuery = !q ||
        s.code.toLowerCase().includes(q) ||
        s.zone.toLowerCase().includes(q) ||
        (s.currentUser && s.currentUser.toLowerCase().includes(q)) ||
        (s.currentGame && s.currentGame.toLowerCase().includes(q));
      return matchStatus && matchQuery;
    });

    if (!filtered.length) {
      container.innerHTML = `
        <div class="ui-state-box">
          <strong>Unit PC tidak ditemukan.</strong>
          <button type="button" class="btn btn-outline btn-sm" id="btn-reset-seat-filter">Tampilkan Semua</button>
        </div>
      `;
      document.getElementById('btn-reset-seat-filter')?.addEventListener('click', () => {
        state.seatFilter = 'ALL';
        state.seatSearch = '';
        document.getElementById('seat-search-input').value = '';
        document.querySelectorAll('[data-seat-filter]').forEach(el => el.classList.toggle('is-active', el.dataset.seatFilter === 'ALL'));
        renderSeats();
      });
      return;
    }

    const zones = [...new Set(filtered.map(s => s.zone))];
    container.innerHTML = zones.map(zone => {
      const zoneSeats = filtered.filter(s => s.zone === zone);
      const rate = zoneSeats[0] ? zoneSeats[0].hourlyRate : 8000;
      return `
        <div class="seat-zone-block">
          <div class="seat-zone-header">
            <h3>Zona ${esc(zone)} (${zoneSeats.length})</h3>
            <span class="seat-zone-rate">${formatRp(rate)} / jam</span>
          </div>
          <div class="seats-grid">
            ${zoneSeats.map(renderSeatCard).join('')}
          </div>
        </div>
      `;
    }).join('');
  }

  function renderSeatCard(s) {
    const isBusy = s.status === 'Occupied' || s.status === 'Booked';
    const cd = isBusy && s.endsAt ? formatCountdown(s.endsAt) : null;
    const totalSec = Math.max(60, Number(s.totalMinutes || 60) * 60);
    const pct = cd ? Math.min(100, Math.max(0, Math.round((cd.remainSec / totalSec) * 100))) : 0;

    return `
      <button type="button" class="seat-card" data-open-seat="${esc(s.id)}" aria-label="${esc(s.code)} status ${esc(s.status)}">
        <div class="seat-card-top">
          <span class="seat-bay-code">${esc(s.code)}</span>
          <span class="status-tag ${statusClass(s.status)}">${esc(s.status)}</span>
        </div>
        ${isBusy ? `
          <div class="seat-session-box">
            <div class="seat-session-row"><span>Pemain</span><strong>${esc(s.currentUser || 'Member')}</strong></div>
            <div class="seat-session-row"><span>Game</span><strong>${esc(s.currentGame || 'Umum')}</strong></div>
            <div class="seat-session-row">
              <span>Sisa Waktu</span>
              <strong class="seat-timer-val" data-seat-countdown="${esc(s.id)}" data-ends-at="${esc(s.endsAt || '')}" data-total-min="${esc(s.totalMinutes || 60)}">${cd ? cd.text : '00:00:00'}</strong>
            </div>
            <div class="seat-progress-track">
              <div class="seat-progress-fill" data-seat-progress="${esc(s.id)}" style="width: ${pct}%"></div>
            </div>
          </div>
        ` : `
          <div class="seat-session-box">
            <div class="seat-session-row">
              <span>Status</span>
              <strong>${s.status === 'Available' ? 'Siap dipakai' : 'Perawatan'}</strong>
            </div>
          </div>
        `}
        <div class="seat-card-footer">
          <span class="mono">${formatRp(s.hourlyRate)}/jam</span>
          <span class="seat-action-hint">${s.status === 'Available' ? 'Booking' : 'Detail'}</span>
        </div>
      </button>
    `;
  }

  function renderPackages() {
    const container = document.getElementById('packages-container');
    const activeChip = document.getElementById('active-user-package-banner');
    const { packages, user } = state.bootstrap;

    if (user && user.activePackages && user.activePackages.length > 0) {
      const latest = user.activePackages[0];
      activeChip.textContent = `Paket Aktif: ${latest.packageName} (${latest.remainingHours} jam)`;
      activeChip.classList.remove('is-hidden');
    } else {
      activeChip.classList.add('is-hidden');
    }

    container.innerHTML = (packages || []).map(pkg => `
      <article class="package-card ${pkg.featured ? 'is-featured' : ''}">
        <div>
          <div class="package-meta-row">
            <span class="pkg-category">${esc(pkg.category)}</span>
            ${pkg.promoLabel ? `<span class="pkg-promo-label">${esc(pkg.promoLabel)}</span>` : ''}
          </div>
          <h3 style="margin-top:8px;">${esc(pkg.name)}</h3>
          <p class="section-sub" style="margin-top:4px; font-size:0.9rem;">${esc(pkg.description)}</p>
        </div>
        <div style="display:flex; flex-direction:column; gap:10px; min-width:190px;">
          <div class="package-price-block">
            <span class="package-price">${formatRp(pkg.price)}</span>
            <span class="package-duration">/ ${esc(pkg.durationHours)} jam</span>
          </div>
          <button type="button" class="btn btn-primary" data-buy-package="${esc(pkg.id)}">Beli Paket</button>
        </div>
      </article>
    `).join('');
  }

  function renderMenu() {
    const container = document.getElementById('menu-grid-container');
    const items = state.bootstrap.menu || [];
    const q = state.menuSearch.trim().toLowerCase();

    const filtered = items.filter(m => {
      const matchCat = state.menuCategory === 'ALL' || m.category === state.menuCategory;
      const matchQ = !q || m.name.toLowerCase().includes(q) || m.description.toLowerCase().includes(q);
      return matchCat && matchQ;
    });

    if (!filtered.length) {
      container.innerHTML = `<div class="ui-state-box">Menu tidak ditemukan.</div>`;
      return;
    }

    container.innerHTML = filtered.map(item => `
      <article class="menu-card">
        <div class="menu-img-wrap">
          <img src="${esc(imgSrc(item.image))}" alt="${esc(item.name)}" width="480" height="360" loading="lazy">
        </div>
        <div class="menu-card-body">
          <div class="menu-cat-line">
            <span>${esc(item.category)}</span>
            <span>Stok ${esc(item.stock)}</span>
          </div>
          <h3>${esc(item.name)}</h3>
          <div class="menu-price-row">
            <span class="menu-price">${formatRp(item.price)}</span>
            <div class="btn-row">
              <button type="button" class="btn btn-outline btn-sm" data-menu-detail="${esc(item.id)}">Detail</button>
              <button type="button" class="btn btn-primary btn-sm" data-add-cart="${esc(item.id)}" ${item.stock <= 0 || !item.available ? 'disabled' : ''}>Tambah</button>
            </div>
          </div>
        </div>
      </article>
    `).join('');
  }

  function renderMemberSection() {
    const ctaBtn = document.getElementById('btn-member-cta');
    if (!ctaBtn) return;
    const { user } = state.bootstrap;
    if (user && user.role === 'customer') {
      ctaBtn.textContent = `Dashboard Member (${user.points} Poin)`;
    } else {
      ctaBtn.textContent = 'Daftar Member Gratis';
    }
  }

  function renderAboutAndContact() {
    const s = state.bootstrap.settings;
    setText('about-hours-value', s.operatingHours);
    setText('about-address-value', s.address);
    setText('footer-address-text', s.address);
    setText('footer-hours-text', s.operatingHours);

    setText('contact-phone-text', s.phone);
    setHref('contact-phone-link', `tel:${s.phone}`);
    setText('footer-phone-link', s.phone);
    setHref('footer-phone-link', `tel:${s.phone}`);

    setText('contact-wa-text', s.phone);
    setHref('contact-wa-link', buildWaUrl());

    setHref('contact-maps-link', s.mapsUrl);
    setHref('footer-maps-link', s.mapsUrl);

    if (s.instagramUrl) {
      setHref('contact-ig-link', s.instagramUrl);
      setHref('footer-ig-link', s.instagramUrl);
    }
    if (s.instagramHandle) setText('contact-ig-text', s.instagramHandle);

    if (s.tiktokUrl) {
      setHref('contact-tt-link', s.tiktokUrl);
      setHref('footer-tt-link', s.tiktokUrl);
    }
    if (s.tiktokHandle) setText('contact-tt-text', s.tiktokHandle);
  }

  // =========================================================================
  // Live 1-Second Automatic Countdown Loop
  // =========================================================================
  function startLiveTimers() {
    if (state.timerIntervalId) clearInterval(state.timerIntervalId);
    state.timerIntervalId = setInterval(() => {
      if (!state.bootstrap) return;
      let needsServerSync = false;

      document.querySelectorAll('[data-seat-countdown]').forEach(el => {
        const endsAt = el.dataset.endsAt;
        const totalMin = Number(el.dataset.totalMin || 60);
        const seatId = el.dataset.seatCountdown;
        const cd = formatCountdown(endsAt);
        el.textContent = cd.text;

        const bar = document.querySelector(`[data-seat-progress="${seatId}"]`);
        if (bar) {
          const pct = Math.min(100, Math.max(0, Math.round((cd.remainSec / Math.max(60, totalMin * 60)) * 100)));
          bar.style.width = `${pct}%`;
        }
        if (cd.remainSec === 0 && endsAt) needsServerSync = true;
      });

      if (needsServerSync && !state.isRefreshingExpired) {
        state.isRefreshingExpired = true;
        loadBootstrap(true).then(() => {
          showToast('Sesi PC selesai. Status otomatis kembali Available.', 'info');
        }).finally(() => { state.isRefreshingExpired = false; });
      }
    }, 1000);

    if (state.syncIntervalId) clearInterval(state.syncIntervalId);
    state.syncIntervalId = setInterval(() => {
      if (state.autoSyncEnabled) loadBootstrap(true);
    }, 15000);
  }

  // =========================================================================
  // Auth & Copyright Modals (Login Wajib Member dp-Net, Zero Demo Buttons)
  // =========================================================================
  function openLoginModal(prefillMessage) {
    openModal('Masuk Akun Member dp-Net', `
      ${prefillMessage ? `<div class="summary-box"><strong>${esc(prefillMessage)}</strong></div>` : ''}
      <form id="form-login" class="form-stack">
        <div id="login-error" class="form-error is-hidden"></div>
        <div class="form-field">
          <label for="login-identifier">Email atau Username</label>
          <input type="text" id="login-identifier" class="input-field" placeholder="Masukkan email atau username" required autocomplete="username">
        </div>
        <div class="form-field">
          <label for="login-password">Password</label>
          <input type="password" id="login-password" class="input-field" placeholder="Masukkan password" required autocomplete="current-password">
        </div>
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
          <label style="display:inline-flex; align-items:center; gap:8px; font-size:0.88rem;">
            <input type="checkbox" id="login-remember" checked> Ingat saya
          </label>
          <button type="button" class="btn btn-ghost btn-sm" id="btn-switch-forgot">Lupa Password?</button>
        </div>
        <button type="submit" class="btn btn-primary btn-lg">Masuk</button>
      </form>
      <div style="text-align:center; font-size:0.9rem;">
        Belum punya akun member? <button type="button" class="btn btn-ghost btn-sm" id="btn-switch-register">Daftar Member Gratis</button>
      </div>
    `, (body) => {
      body.querySelector('#btn-switch-register').addEventListener('click', () => openRegisterModal());
      body.querySelector('#btn-switch-forgot').addEventListener('click', () => openForgotModal());

      body.querySelector('#form-login').addEventListener('submit', async (e) => {
        e.preventDefault();
        const errBox = body.querySelector('#login-error');
        errBox.classList.add('is-hidden');
        try {
          const res = await window.DpNetAPI.login({
            identifier: body.querySelector('#login-identifier').value,
            password: body.querySelector('#login-password').value,
            portal: 'customer'
          });
          window.DpNetAPI.setToken(res.token);
          await loadBootstrap(true);
          closeModal();
          showToast(`Selamat datang di dp-Net, ${res.user.fullName}.`, 'success');
        } catch (err) {
          errBox.textContent = err.message;
          errBox.classList.remove('is-hidden');
        }
      });
    });
  }

  function openRegisterModal() {
    openModal('Daftar Member dp-Net (Gratis)', `
      <form id="form-register" class="form-stack">
        <div id="reg-error" class="form-error is-hidden"></div>
        <div class="form-grid-2">
          <div class="form-field">
            <label for="reg-fullname">Nama Lengkap</label>
            <input type="text" id="reg-fullname" class="input-field" placeholder="Nama lengkap" required>
          </div>
          <div class="form-field">
            <label for="reg-username">Username</label>
            <input type="text" id="reg-username" class="input-field" placeholder="Username" required>
          </div>
        </div>
        <div class="form-grid-2">
          <div class="form-field">
            <label for="reg-email">Email</label>
            <input type="email" id="reg-email" class="input-field" placeholder="email@contoh.com" required>
          </div>
          <div class="form-field">
            <label for="reg-phone">Nomor HP / WA</label>
            <input type="tel" id="reg-phone" class="input-field" placeholder="08xxxxxxxxxx" required>
          </div>
        </div>
        <div class="form-grid-2">
          <div class="form-field">
            <label for="reg-pass">Password</label>
            <input type="password" id="reg-pass" class="input-field" placeholder="Min. 6 karakter" required minlength="6">
          </div>
          <div class="form-field">
            <label for="reg-pass2">Konfirmasi Password</label>
            <input type="password" id="reg-pass2" class="input-field" required minlength="6">
          </div>
        </div>
        <button type="submit" class="btn btn-primary btn-lg">Buat Akun Member</button>
      </form>
      <div style="text-align:center; font-size:0.9rem;">
        Sudah punya akun? <button type="button" class="btn btn-ghost btn-sm" id="btn-switch-login">Masuk</button>
      </div>
    `, (body) => {
      body.querySelector('#btn-switch-login').addEventListener('click', () => openLoginModal());
      body.querySelector('#form-register').addEventListener('submit', async (e) => {
        e.preventDefault();
        const errBox = body.querySelector('#reg-error');
        errBox.classList.add('is-hidden');
        const p1 = body.querySelector('#reg-pass').value;
        const p2 = body.querySelector('#reg-pass2').value;
        if (p1 !== p2) {
          errBox.textContent = 'Konfirmasi password tidak cocok.';
          errBox.classList.remove('is-hidden');
          return;
        }
        try {
          const res = await window.DpNetAPI.register({
            fullName: body.querySelector('#reg-fullname').value,
            username: body.querySelector('#reg-username').value,
            email: body.querySelector('#reg-email').value,
            phone: body.querySelector('#reg-phone').value,
            password: p1
          });
          window.DpNetAPI.setToken(res.token);
          await loadBootstrap(true);
          closeModal();
          showToast('Akun Member dp-Net Anda aktif.', 'success');
        } catch (err) {
          errBox.textContent = err.message;
          errBox.classList.remove('is-hidden');
        }
      });
    });
  }

  function openForgotModal() {
    openModal('Minta Reset Password', `
      <form id="form-forgot" class="form-stack">
        <div id="forgot-error" class="form-error is-hidden"></div>
        <p class="form-help">Demi keamanan akun, masukkan Email/Username dan Nomor HP yang terdaftar. Admin dp-Net akan memverifikasi permintaan reset Anda.</p>
        <div class="form-field">
          <label for="forgot-id">Email atau Username</label>
          <input type="text" id="forgot-id" class="input-field" required>
        </div>
        <div class="form-field">
          <label for="forgot-phone">Nomor HP Terdaftar</label>
          <input type="tel" id="forgot-phone" class="input-field" placeholder="08xxxxxxxxxx" required>
        </div>
        <button type="submit" class="btn btn-primary">Kirim Permintaan Reset</button>
      </form>
    `, (body) => {
      body.querySelector('#form-forgot').addEventListener('submit', async (e) => {
        e.preventDefault();
        const errBox = body.querySelector('#forgot-error');
        errBox.classList.add('is-hidden');
        try {
          const idVal = body.querySelector('#forgot-id').value;
          const res = await window.DpNetAPI.forgotPassword({
            identifier: idVal,
            phone: body.querySelector('#forgot-phone').value
          });
          const waResetUrl = buildWaUrl(`Halo Admin dp-Net, saya mengajukan reset password untuk akun ${idVal} (Kode: ${res.requestId}). Mohon bantuannya.`);
          openModal('Permintaan Reset Tercatat', `
            <div class="summary-box">
              <strong>Kode Permintaan: <span class="mono">${esc(res.requestId)}</span></strong>
              <p style="margin-top:6px;">${esc(res.message)}</p>
            </div>
            <a href="${esc(waResetUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-lg" style="width:100%;">Konfirmasi Reset via WhatsApp</a>
          `);
        } catch (err) {
          errBox.textContent = err.message;
          errBox.classList.remove('is-hidden');
        }
      });
    });
  }

  function openTermsModal() {
    openModal('Ketentuan Layanan & Hak Cipta dp-Net', `
      <div class="summary-box">
        <strong>Hak Cipta &amp; Kepemilikan Merek</strong>
        <p class="form-help">Seluruh nama merek <strong>dp-Net (Warnet Denis Putra)</strong>, logo monogram dp, tata letak, dan kode sistem aplikasi ini adalah karya orisinal milik pengelola dp-Net dan dilarang disalin atau digunakan ulang tanpa izin tertulis.</p>
      </div>
      <div class="summary-box">
        <strong>Ketentuan Booking &amp; Pembayaran</strong>
        <p class="form-help">1. Pengunjung wajib login akun Member dp-Net sebelum melakukan booking PC, pembelian paket, atau pemesanan kantin.</p>
        <p class="form-help">2. Pembayaran QRIS All Payment dan DANA diverifikasi oleh Admin kasir dp-Net sebelum status transaksi berubah menjadi Paid.</p>
        <p class="form-help">3. ${esc(state.bootstrap?.settings?.cancelPolicyNote || '')}</p>
      </div>
      <button type="button" class="btn btn-primary" id="btn-terms-ok">Saya Mengerti</button>
    `, (body) => {
      body.querySelector('#btn-terms-ok').addEventListener('click', closeModal);
    });
  }

  // =========================================================================
  // Booking, Packages, Menu, Cart & QRIS All Payment -> DANA 08889209319
  // =========================================================================
  function paymentMethodRadios(name, user, allowPackage = false) {
    const danaNo = (state.bootstrap.settings && state.bootstrap.settings.danaNumber) || '08889209319';
    const activePkgs = (user && Array.isArray(user.activePackages)) ? user.activePackages.filter(p => Number(p.remainingHours) > 0) : [];
    const totalPkgHours = activePkgs.reduce((s, p) => s + Number(p.remainingHours || 0), 0);
    return `
      <div class="payment-methods-grid">
        ${allowPackage && activePkgs.length > 0 ? `<label class="pay-option" style="grid-column: 1 / -1;"><input type="radio" name="${name}" value="package"> Pakai Paket Aktif (Sisa ${totalPkgHours} jam, Rp 0)</label>` : ''}
        <label class="pay-option"><input type="radio" name="${name}" value="qris" checked> QRIS All Payment</label>
        <label class="pay-option"><input type="radio" name="${name}" value="dana"> DANA (${esc(danaNo)})</label>
        <label class="pay-option"><input type="radio" name="${name}" value="wallet" ${!user ? 'disabled' : ''}> Wallet ${user ? `(${formatRp(user.walletBalance)})` : ''}</label>
        <label class="pay-option"><input type="radio" name="${name}" value="cashier"> Bayar di Kasir</label>
      </div>
    `;
  }

  function openSeatModal(seatId) {
    const { seats, user, promos } = state.bootstrap;
    const seat = seats.find(s => s.id === seatId) || seats.find(s => s.status === 'Available') || seats[0];
    if (!seat) return;

    if (seat.status !== 'Available') {
      const cd = seat.endsAt ? formatCountdown(seat.endsAt) : { text: '00:00:00' };
      openModal(`Detail ${seat.code}`, `
        <div class="summary-box">
          <div class="summary-row"><span>Unit</span><strong class="mono">${esc(seat.code)} (${esc(seat.zone)})</strong></div>
          <div class="summary-row"><span>Specs</span><span>${esc(seat.specs)}</span></div>
          <div class="summary-row"><span>Status</span><span class="status-tag ${statusClass(seat.status)}">${esc(seat.status)}</span></div>
          ${seat.currentUser ? `<div class="summary-row"><span>Pemain</span><strong>${esc(seat.currentUser)}</strong></div>` : ''}
          ${seat.currentGame ? `<div class="summary-row"><span>Game</span><strong>${esc(seat.currentGame)}</strong></div>` : ''}
          ${seat.endsAt ? `<div class="summary-row"><span>Sisa Waktu</span><strong class="seat-timer-val" data-seat-countdown="${esc(seat.id)}" data-ends-at="${esc(seat.endsAt)}" data-total-min="${esc(seat.totalMinutes || 60)}">${cd.text}</strong></div>` : ''}
        </div>
        <div class="btn-row">
          <button type="button" class="btn btn-primary" id="btn-pick-another-seat">Pilih PC Tersedia</button>
          <a href="${esc(buildWaUrl(`Halo Admin dp-Net, saya ingin tanya ketersediaan PC ${seat.code} atau seat kosong lainnya.`))}" target="_blank" rel="noopener noreferrer" class="btn btn-outline">Tanya via WA</a>
        </div>
      `, (body) => {
        body.querySelector('#btn-pick-another-seat').addEventListener('click', () => {
          const avail = seats.find(x => x.status === 'Available');
          if (avail) openSeatModal(avail.id);
          else { closeModal(); showToast('Semua PC sedang terisi.', 'info'); }
        });
      });
      return;
    }

    if (!user) {
      openLoginModal(`Wajib login akun Member dp-Net untuk booking ${seat.code}.`);
      return;
    }

    const availableSeats = seats.filter(s => s.status === 'Available');
    const today = state.bootstrap.serverDateWib || new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);

    openModal(`Booking ${seat.code}`, `
      <form id="form-booking" class="form-stack">
        <div id="booking-error" class="form-error is-hidden"></div>
        <div class="form-grid-2">
          <div class="form-field">
            <label for="bk-seat">Unit PC</label>
            <select id="bk-seat" class="select-field">
              ${availableSeats.map(s => `<option value="${esc(s.id)}" ${s.id === seat.id ? 'selected' : ''}>${esc(s.code)} - ${esc(s.zone)} (${formatRp(s.hourlyRate)}/jam)</option>`).join('')}
            </select>
          </div>
          <div class="form-field">
            <label for="bk-duration">Durasi</label>
            <select id="bk-duration" class="select-field">
              ${[1, 2, 3, 4, 5, 6, 8].map(h => `<option value="${h}" ${h === 2 ? 'selected' : ''}>${h} Jam</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="form-grid-2">
          <div class="form-field">
            <label for="bk-date">Tanggal</label>
            <input type="date" id="bk-date" class="input-field" value="${today}" min="${today}" required>
          </div>
          <div class="form-field">
            <label for="bk-time">Jam Mulai</label>
            <input type="time" id="bk-time" class="input-field" value="08:30" required>
          </div>
        </div>
        <div class="form-grid-2">
          <div class="form-field">
            <label for="bk-game">Game</label>
            <select id="bk-game" class="select-field">
              ${GAMES_LIST.map(g => `<option value="${esc(g)}">${esc(g)}</option>`).join('')}
            </select>
          </div>
          <div class="form-field">
            <label for="bk-promo">Kode Promo</label>
            <input type="text" id="bk-promo" class="input-field" placeholder="${promos[0] ? promos[0].code : 'Opsional'}">
          </div>
        </div>
        <label style="display:inline-flex; align-items:center; gap:8px; font-size:0.88rem;">
          <input type="checkbox" id="bk-play-now" checked> Langsung mulai timer sekarang
        </label>
        <div class="form-field">
          <label>Pembayaran</label>
          ${paymentMethodRadios('bk-pay', user, true)}
        </div>
        <div class="summary-box" id="bk-summary-box"></div>
        <button type="submit" class="btn btn-primary btn-lg">Konfirmasi &amp; Bayar</button>
      </form>
    `, (body) => {
      const recalc = () => {
        const chosenSeat = seats.find(s => s.id === body.querySelector('#bk-seat').value) || seat;
        const hrs = Number(body.querySelector('#bk-duration').value || 1);
        const payVal = body.querySelector('input[name="bk-pay"]:checked')?.value || 'qris';
        if (payVal === 'package') {
          body.querySelector('#bk-summary-box').innerHTML = `
            <div class="summary-row"><span>${esc(chosenSeat.code)} (${hrs} jam)</span><span>Potong Paket Aktif</span></div>
            <div class="summary-row summary-row-total"><span>Total Bayar</span><span class="mono">Rp 0</span></div>
          `;
          return;
        }
        const base = chosenSeat.hourlyRate * hrs;
        const code = body.querySelector('#bk-promo').value.trim().toUpperCase();
        const foundPromo = (promos || []).find(p => p.code.toUpperCase() === code);
        const pDisc = foundPromo ? Math.round(base * (foundPromo.discountPercent / 100)) : 0;
        const total = Math.max(0, base - pDisc + Number(state.bootstrap.settings.serviceFee || 0));

        body.querySelector('#bk-summary-box').innerHTML = `
          <div class="summary-row"><span>${esc(chosenSeat.code)} (${hrs} jam x ${formatRp(chosenSeat.hourlyRate)})</span><span class="mono">${formatRp(base)}</span></div>
          ${pDisc > 0 ? `<div class="summary-row"><span>Promo ${esc(foundPromo.code)} (${foundPromo.discountPercent}%)</span><span class="mono">- ${formatRp(pDisc)}</span></div>` : ''}
          <div class="summary-row summary-row-total"><span>Total Bayar</span><span class="mono">${formatRp(total)}</span></div>
        `;
      };
      ['#bk-seat', '#bk-duration', '#bk-promo'].forEach(sel => {
        body.querySelector(sel).addEventListener('input', recalc);
        body.querySelector(sel).addEventListener('change', recalc);
      });
      body.querySelectorAll('input[name="bk-pay"]').forEach(r => r.addEventListener('change', recalc));
      recalc();

      body.querySelector('#form-booking').addEventListener('submit', async (e) => {
        e.preventDefault();
        const errBox = body.querySelector('#booking-error');
        errBox.classList.add('is-hidden');
        try {
          const paymentMethod = body.querySelector('input[name="bk-pay"]:checked').value;
          const res = await window.DpNetAPI.createBooking({
            seatId: body.querySelector('#bk-seat').value,
            durationHours: Number(body.querySelector('#bk-duration').value),
            date: body.querySelector('#bk-date').value,
            startTime: body.querySelector('#bk-time').value,
            game: body.querySelector('#bk-game').value,
            promoCode: body.querySelector('#bk-promo').value,
            playNow: body.querySelector('#bk-play-now').checked,
            paymentMethod
          });
          await loadBootstrap(true);
          if (res.transaction.status === 'Paid') openReceiptModal(res.transaction, 'Booking aktif.');
          else openPaymentModal(res.transaction);
        } catch (err) {
          errBox.textContent = err.message;
          errBox.classList.remove('is-hidden');
        }
      });
    });
  }

  function openPackageModal(pkgId) {
    const { packages, user } = state.bootstrap;
    const pkg = packages.find(p => p.id === pkgId);
    if (!pkg) return;
    if (!user) { openLoginModal(`Wajib login akun Member dp-Net untuk membeli ${pkg.name}.`); return; }

    openModal(`Beli ${pkg.name}`, `
      <form id="form-buy-pkg" class="form-stack">
        <div id="pkg-error" class="form-error is-hidden"></div>
        <div class="summary-box">
          <div class="summary-row"><span>Paket</span><strong>${esc(pkg.name)} (${esc(pkg.durationHours)} jam)</strong></div>
          <div class="summary-row summary-row-total"><span>Total Bayar</span><span class="mono">${formatRp(pkg.price)}</span></div>
        </div>
        <div class="form-field">
          <label>Pembayaran</label>
          ${paymentMethodRadios('pkg-pay', user)}
        </div>
        <button type="submit" class="btn btn-primary btn-lg">Bayar Paket</button>
      </form>
    `, (body) => {
      body.querySelector('#form-buy-pkg').addEventListener('submit', async (e) => {
        e.preventDefault();
        const errBox = body.querySelector('#pkg-error');
        errBox.classList.add('is-hidden');
        try {
          const paymentMethod = body.querySelector('input[name="pkg-pay"]:checked').value;
          const res = await window.DpNetAPI.purchasePackage({ packageId: pkg.id, paymentMethod });
          await loadBootstrap(true);
          if (res.transaction.status === 'Paid') openReceiptModal(res.transaction, `${pkg.name} aktif di akun Anda.`);
          else openPaymentModal(res.transaction);
        } catch (err) {
          errBox.textContent = err.message;
          errBox.classList.remove('is-hidden');
        }
      });
    });
  }

  function openMenuDetailModal(menuId) {
    const item = (state.bootstrap.menu || []).find(m => m.id === menuId);
    if (!item) return;
    openModal(item.name, `
      <div class="menu-img-wrap" style="border-radius:8px;">
        <img src="${esc(imgSrc(item.image))}" alt="${esc(item.name)}" width="480" height="360">
      </div>
      <p>${esc(item.description)}</p>
      <div class="summary-box">
        <div class="summary-row"><span>Harga</span><strong class="mono">${formatRp(item.price)}</strong></div>
        <div class="summary-row"><span>Stok</span><strong>${esc(item.stock)} porsi</strong></div>
      </div>
      <div style="display:flex; justify-content:space-between; align-items:center; gap:12px;">
        <div class="qty-stepper">
          <button type="button" class="qty-btn" id="detail-qty-minus" aria-label="Kurangi">-</button>
          <strong class="mono" id="detail-qty-val" style="min-width:28px; text-align:center;">1</strong>
          <button type="button" class="qty-btn" id="detail-qty-plus" aria-label="Tambah">+</button>
        </div>
        <button type="button" class="btn btn-primary" id="btn-detail-add-cart" ${item.stock <= 0 ? 'disabled' : ''}>Tambah ke Keranjang</button>
      </div>
    `, (body) => {
      let qty = 1;
      const valEl = body.querySelector('#detail-qty-val');
      body.querySelector('#detail-qty-minus').addEventListener('click', () => { qty = Math.max(1, qty - 1); valEl.textContent = String(qty); });
      body.querySelector('#detail-qty-plus').addEventListener('click', () => { qty = Math.min(20, qty + 1); valEl.textContent = String(qty); });
      body.querySelector('#btn-detail-add-cart').addEventListener('click', () => { addToCart(item.id, qty); closeModal(); });
    });
  }

  function addToCart(menuId, qty = 1) {
    const item = (state.bootstrap.menu || []).find(m => m.id === menuId);
    if (!item) return;
    const existing = state.cart.find(c => c.menuId === menuId);
    if (existing) existing.qty += qty;
    else state.cart.push({ menuId: item.id, name: item.name, price: item.price, qty });
    saveCart();
    showToast(`${item.name} masuk keranjang.`, 'success');
  }

  function openCartModal() {
    const { seats, user } = state.bootstrap;
    if (!state.cart.length) {
      openModal('Keranjang Kantin dp-Net', `
        <div class="ui-state-box">
          <strong>Keranjang masih kosong.</strong>
          <button type="button" class="btn btn-primary btn-sm" id="btn-empty-cart-goto">Pilih Menu</button>
        </div>
      `, (body) => {
        body.querySelector('#btn-empty-cart-goto').addEventListener('click', () => { closeModal(); switchView('public', 'menu'); });
      });
      return;
    }

    const subtotal = state.cart.reduce((s, i) => s + i.price * i.qty, 0);
    openModal('Checkout Kantin', `
      <div id="cart-items-list">
        ${state.cart.map(c => `
          <div class="cart-item-row">
            <div>
              <strong>${esc(c.name)}</strong>
              <div class="form-help mono">${formatRp(c.price)} x ${c.qty}</div>
            </div>
            <div class="qty-stepper">
              <button type="button" class="qty-btn" data-cart-dec="${esc(c.menuId)}">-</button>
              <span class="mono">${c.qty}</span>
              <button type="button" class="qty-btn" data-cart-inc="${esc(c.menuId)}">+</button>
            </div>
          </div>
        `).join('')}
      </div>
      <form id="form-checkout-order" class="form-stack">
        <div id="order-error" class="form-error is-hidden"></div>
        <div class="form-field">
          <label for="ord-seat">Nomor PC Pengantaran</label>
          <select id="ord-seat" class="select-field" required>
            ${seats.map(s => `<option value="${esc(s.code)}">${esc(s.code)} (${esc(s.zone)})</option>`).join('')}
          </select>
        </div>
        <div class="form-field">
          <label for="ord-notes">Catatan</label>
          <input type="text" id="ord-notes" class="input-field" placeholder="Contoh: sambal pisah, es sedikit">
        </div>
        <div class="form-field">
          <label>Pembayaran</label>
          ${paymentMethodRadios('ord-pay', user)}
        </div>
        <div class="summary-box">
          <div class="summary-row summary-row-total"><span>Total</span><span class="mono">${formatRp(subtotal)}</span></div>
        </div>
        <button type="submit" class="btn btn-primary btn-lg">Pesan Sekarang</button>
      </form>
    `, (body) => {
      body.querySelectorAll('[data-cart-dec]').forEach(btn => btn.addEventListener('click', () => {
        const item = state.cart.find(x => x.menuId === btn.dataset.cartDec);
        if (!item) return;
        item.qty -= 1;
        if (item.qty <= 0) state.cart = state.cart.filter(x => x.menuId !== item.menuId);
        saveCart();
        openCartModal();
      }));
      body.querySelectorAll('[data-cart-inc]').forEach(btn => btn.addEventListener('click', () => {
        const item = state.cart.find(x => x.menuId === btn.dataset.cartInc);
        if (item) { item.qty += 1; saveCart(); openCartModal(); }
      }));

      body.querySelector('#form-checkout-order').addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!state.bootstrap.user) { openLoginModal('Wajib login akun Member dp-Net untuk memesan kantin.'); return; }
        const errBox = body.querySelector('#order-error');
        errBox.classList.add('is-hidden');
        try {
          const paymentMethod = body.querySelector('input[name="ord-pay"]:checked').value;
          const res = await window.DpNetAPI.createOrder({
            items: state.cart.map(c => ({ menuId: c.menuId, qty: c.qty })),
            seatCode: body.querySelector('#ord-seat').value,
            notes: body.querySelector('#ord-notes').value,
            paymentMethod
          });
          state.cart = [];
          saveCart();
          await loadBootstrap(true);
          if (res.transaction.status === 'Paid') openReceiptModal(res.transaction, `Pesanan diantar ke ${res.order.seatCode}.`);
          else openPaymentModal(res.transaction);
        } catch (err) {
          errBox.textContent = err.message;
          errBox.classList.remove('is-hidden');
        }
      });
    });
  }

  function openTopupModal() {
    if (!state.bootstrap.user) { openLoginModal('Wajib login akun Member dp-Net untuk Top-Up saldo.'); return; }
    const danaNo = (state.bootstrap.settings && state.bootstrap.settings.danaNumber) || '08889209319';
    openModal('Top-Up dp-Net Wallet', `
      <form id="form-topup" class="form-stack">
        <div id="topup-error" class="form-error is-hidden"></div>
        <div class="btn-row">
          ${[25000, 50000, 100000, 200000].map(v => `<button type="button" class="btn btn-outline btn-sm" data-topup-preset="${v}">${formatRp(v)}</button>`).join('')}
        </div>
        <div class="form-field">
          <label for="topup-amount">Nominal (Rp)</label>
          <input type="number" id="topup-amount" class="input-field mono" min="10000" max="5000000" step="5000" value="50000" required>
        </div>
        <div class="form-field">
          <label>Metode</label>
          <div class="payment-methods-grid">
            <label class="pay-option"><input type="radio" name="topup-pay" value="qris" checked> QRIS All Payment</label>
            <label class="pay-option"><input type="radio" name="topup-pay" value="dana"> DANA (${esc(danaNo)})</label>
          </div>
        </div>
        <button type="submit" class="btn btn-primary btn-lg">Lanjut Bayar</button>
      </form>
    `, (body) => {
      body.querySelectorAll('[data-topup-preset]').forEach(btn => btn.addEventListener('click', () => {
        body.querySelector('#topup-amount').value = btn.dataset.topupPreset;
      }));
      body.querySelector('#form-topup').addEventListener('submit', async (e) => {
        e.preventDefault();
        const errBox = body.querySelector('#topup-error');
        errBox.classList.add('is-hidden');
        try {
          const res = await window.DpNetAPI.topupWallet({
            amount: Number(body.querySelector('#topup-amount').value),
            paymentMethod: body.querySelector('input[name="topup-pay"]:checked').value
          });
          await loadBootstrap(true);
          openPaymentModal(res.transaction);
        } catch (err) {
          errBox.textContent = err.message;
          errBox.classList.remove('is-hidden');
        }
      });
    });
  }

  function openPaymentModal(tx) {
    const s = state.bootstrap.settings || {};
    const danaNo = s.danaNumber || s.phone || '08889209319';
    const danaName = s.danaName || 'dp-Net (Denis Putra)';
    const isQris = tx.paymentMethod === 'qris';
    const isDana = tx.paymentMethod === 'dana';
    const waConfirmText = `Halo Admin dp-Net, saya sudah melakukan pembayaran via ${tx.paymentMethod.toUpperCase()} ke DANA ${danaNo} sebesar ${formatRp(tx.amount)} untuk ${tx.description} (ID: ${tx.id}). Mohon verifikasinya.`;

    openModal('Pembayaran QRIS All Payment & DANA', `
      <div class="qris-panel">
        <div class="qris-header-strip">
          <span>${isQris ? 'QRIS ALL PAYMENT' : isDana ? 'TRANSFER DANA' : 'BAYAR DI KASIR'}</span>
          <span class="status-tag status-occupied">Menunggu</span>
        </div>

        ${isQris ? `
          <div class="qris-code-wrap">
            ${s.qrisImageUrl
              ? `<img src="${esc(s.qrisImageUrl)}" alt="QRIS All Payment dp-Net" width="360" height="440">`
              : window.DpNetQRIS.renderSvg(`DPNET|DANA:${danaNo}|${tx.id}|${tx.amount}`)}
            <div class="btn-row" style="justify-content:center;">
              <button type="button" class="btn btn-outline btn-sm" id="btn-zoom-qris">Perbesar QR Layar Penuh</button>
              ${s.qrisImageUrl ? `<a href="${esc(s.qrisImageUrl)}" download="QRIS-dp-Net.png" class="btn btn-outline btn-sm">Simpan QR</a>` : ''}
            </div>
          </div>
          <p class="form-help">Scan dari DANA, GoPay, OVO, ShopeePay, atau Mobile Banking. Tujuan: <strong>DANA ${esc(danaNo)} (a.n. ${esc(danaName)})</strong>.</p>
        ` : isDana ? `
          <div class="summary-box" style="width:100%; text-align:left;">
            <div class="summary-row"><span>Nomor DANA Tujuan</span><strong class="mono">${esc(danaNo)}</strong></div>
            <div class="summary-row"><span>Atas Nama</span><strong>${esc(danaName)}</strong></div>
          </div>
          <button type="button" class="btn btn-outline btn-sm" id="btn-copy-dana">Salin Nomor DANA (${esc(danaNo)})</button>
        ` : `
          <div class="summary-box" style="width:100%; text-align:left;">
            <div class="summary-row"><span>Kode Kasir</span><strong class="mono">${esc(tx.id)}</strong></div>
            <div class="summary-row"><span>Info</span><strong>Tunjukkan kode ini ke kasir dp-Net</strong></div>
          </div>
        `}

        <div class="summary-box" style="width:100%; text-align:left;">
          <div class="summary-row"><span>ID Transaksi</span><strong class="mono">${esc(tx.id)}</strong></div>
          <div class="summary-row"><span>Rincian</span><strong>${esc(tx.description)}</strong></div>
          <div class="summary-row summary-row-total"><span>Total Bayar</span><span class="mono">${formatRp(tx.amount)}</span></div>
        </div>

        <div class="form-field" style="width:100%; text-align:left;">
          <label for="pay-proof-note">Nama Pengirim / Catatan Transfer (Opsional)</label>
          <input type="text" id="pay-proof-note" class="input-field" placeholder="Contoh: Transfer DANA a.n. Denis">
        </div>

        <button type="button" class="btn btn-primary btn-lg" id="btn-confirm-payment-now" style="width:100%;">
          Kirim Konfirmasi Bayar ke Admin
        </button>
        <a href="${esc(buildWaUrl(waConfirmText))}" target="_blank" rel="noopener noreferrer" class="btn btn-outline" style="width:100%;">
          Kirim Bukti Bayar ke WA (${esc(danaNo)})
        </a>
      </div>
    `, (body) => {
      body.querySelector('#btn-zoom-qris')?.addEventListener('click', () => {
        const box = document.createElement('div');
        box.className = 'qris-lightbox';
        box.setAttribute('role', 'dialog');
        box.setAttribute('aria-label', 'Perbesar QRIS All Payment dp-Net');
        box.innerHTML = `
          ${s.qrisImageUrl
            ? `<img src="${esc(s.qrisImageUrl)}" alt="QRIS All Payment dp-Net diperbesar">`
            : window.DpNetQRIS.renderSvg(`DPNET|DANA:${danaNo}|${tx.id}|${tx.amount}`)}
          <button type="button" class="btn btn-primary" id="btn-close-qris-zoom">Tutup Tampilan Penuh</button>
        `;
        const removeBox = () => box.remove();
        box.addEventListener('click', (ev) => { if (ev.target === box) removeBox(); });
        box.querySelector('#btn-close-qris-zoom').addEventListener('click', removeBox);
        document.body.appendChild(box);
      });
      body.querySelector('#btn-copy-dana')?.addEventListener('click', () => {
        if (navigator.clipboard) navigator.clipboard.writeText(danaNo).catch(() => {});
        showToast(`Nomor DANA ${danaNo} disalin.`, 'success');
      });
      body.querySelector('#btn-confirm-payment-now').addEventListener('click', async () => {
        const btn = body.querySelector('#btn-confirm-payment-now');
        btn.disabled = true;
        btn.textContent = 'Mengirim ke kasir...';
        try {
          const proofNote = body.querySelector('#pay-proof-note').value;
          const res = await window.DpNetAPI.submitPaymentProof(tx.id, { proofNote });
          await loadBootstrap(true);
          openReceiptModal(res.transaction, 'Konfirmasi bayar terkirim. Menunggu verifikasi Admin dp-Net.');
        } catch (err) {
          btn.disabled = false;
          btn.textContent = 'Kirim Konfirmasi Bayar ke Admin';
          showToast(err.message, 'error');
        }
      });
    });
  }

  function openReceiptModal(tx, headline) {
    openModal('Struk Transaksi dp-Net', `
      <div class="summary-box">
        <strong style="color:#86efac;">${esc(headline || 'Transaksi Tercatat')}</strong>
      </div>
      <div class="summary-box">
        <div class="summary-row"><span>ID</span><strong class="mono">${esc(tx.id)}</strong></div>
        <div class="summary-row"><span>Waktu</span><span>${formatDateTime(tx.createdAt)}</span></div>
        <div class="summary-row"><span>Keterangan</span><span>${esc(tx.description)}</span></div>
        <div class="summary-row"><span>Metode</span><strong style="text-transform:uppercase;">${esc(tx.paymentMethod)}</strong></div>
        <div class="summary-row"><span>Status</span><span class="status-tag ${statusClass(tx.status)}">${esc(tx.status)}</span></div>
        <div class="summary-row summary-row-total"><span>Total</span><span class="mono">${formatRp(tx.amount)}</span></div>
      </div>
      <div class="btn-row">
        <button type="button" class="btn btn-primary" id="btn-receipt-dashboard">Lihat Riwayat</button>
        <button type="button" class="btn btn-outline" id="btn-receipt-close">Tutup</button>
      </div>
    `, (body) => {
      body.querySelector('#btn-receipt-close').addEventListener('click', closeModal);
      body.querySelector('#btn-receipt-dashboard').addEventListener('click', () => {
        closeModal();
        if (state.bootstrap.user) { state.customerTab = 'transactions'; switchView('customer'); }
      });
    });
  }

  // =========================================================================
  // MEMBER DASHBOARD (Unified Member dp-Net)
  // =========================================================================
  function renderCustomerDashboard() {
    const { user, myBookings = [], myOrders = [], myTransactions = [] } = state.bootstrap;
    if (!user || user.role !== 'customer') { switchView('public'); return; }

    document.getElementById('cust-sidebar-avatar').textContent = (user.fullName || 'M').charAt(0).toUpperCase();
    document.getElementById('cust-sidebar-name').textContent = user.fullName;

    document.querySelectorAll('[data-cust-tab]').forEach(btn => {
      btn.classList.toggle('is-active', btn.dataset.custTab === state.customerTab);
    });

    const content = document.getElementById('customer-tab-content');
    const tabTitle = document.getElementById('cust-current-tab-title');

    if (state.customerTab === 'overview') {
      tabTitle.textContent = 'Dashboard';
      content.innerHTML = `
        <div class="panel-header-row">
          <h2>Halo, ${esc(user.fullName)}</h2>
          <div class="btn-row">
            <button type="button" class="btn btn-primary btn-sm" id="cust-quick-book">Booking PC</button>
            <button type="button" class="btn btn-outline btn-sm" id="cust-quick-topup">Top-Up</button>
          </div>
        </div>
        <div class="kpi-grid">
          <div class="kpi-box"><span class="kpi-label">Saldo Wallet</span><span class="kpi-value">${formatRp(user.walletBalance)}</span></div>
          <div class="kpi-box"><span class="kpi-label">Status Akun</span><span class="kpi-value">Member</span></div>
          <div class="kpi-box"><span class="kpi-label">Poin Member</span><span class="kpi-value">${esc(user.points)}</span></div>
          <div class="kpi-box"><span class="kpi-label">Total Booking</span><span class="kpi-value">${myBookings.length}</span></div>
        </div>
        ${(user.activePackages && user.activePackages.length) ? `
          <div class="summary-box">
            <strong>Paket Aktif</strong>
            ${user.activePackages.map(p => `<div class="summary-row"><span>${esc(p.packageName)}</span><span class="mono">${esc(p.remainingHours)} jam</span></div>`).join('')}
          </div>
        ` : ''}
      `;
      content.querySelector('#cust-quick-book').addEventListener('click', () => openSeatModal());
      content.querySelector('#cust-quick-topup').addEventListener('click', () => openTopupModal());
      return;
    }

    if (state.customerTab === 'bookings') {
      tabTitle.textContent = 'My Booking';
      content.innerHTML = `
        <div class="panel-header-row">
          <h2>My Booking</h2>
          <button type="button" class="btn btn-primary btn-sm" id="cust-new-booking">Booking Baru</button>
        </div>
        ${!myBookings.length ? `<div class="ui-state-box">Belum ada riwayat booking.</div>` : `
          <div class="table-scroll">
            <table class="data-table">
              <thead><tr><th>Seat</th><th>Game</th><th>Jadwal</th><th>Total</th><th>Status</th><th>Aksi</th></tr></thead>
              <tbody>
                ${myBookings.map(b => `
                  <tr>
                    <td class="mono"><strong>${esc(b.seatCode)}</strong></td>
                    <td>${esc(b.game)}</td>
                    <td>${esc(b.date)} ${esc(b.startTime)} (${b.durationHours}j)</td>
                    <td class="mono">${formatRp(b.totalPrice)}</td>
                    <td><span class="status-tag ${statusClass(b.status)}">${esc(b.status)}</span></td>
                    <td>${(b.status === 'Booked' || b.status === 'Active') ? `<button type="button" class="btn btn-danger btn-sm" data-cancel-booking="${esc(b.id)}">Cancel</button>` : '-'}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        `}
      `;
      content.querySelector('#cust-new-booking').addEventListener('click', () => openSeatModal());
      content.querySelectorAll('[data-cancel-booking]').forEach(btn => btn.addEventListener('click', () => {
        const bid = btn.dataset.cancelBooking;
        openModal('Batalkan Booking?', `
          <p>Batalkan booking <strong class="mono">${esc(bid)}</strong>?</p>
          <p class="form-help">${esc(state.bootstrap.settings.cancelPolicyNote)}</p>
          <div class="btn-row">
            <button type="button" class="btn btn-danger" id="btn-confirm-cancel-bkg">Ya, Batalkan</button>
            <button type="button" class="btn btn-outline" id="btn-abort-cancel-bkg">Tutup</button>
          </div>
        `, (mBody) => {
          mBody.querySelector('#btn-abort-cancel-bkg').addEventListener('click', closeModal);
          mBody.querySelector('#btn-confirm-cancel-bkg').addEventListener('click', async () => {
            try {
              await window.DpNetAPI.cancelBooking(bid);
              await loadBootstrap(true);
              closeModal();
              showToast('Booking dibatalkan.', 'success');
            } catch (err) {
              showToast(err.message || 'Gagal membatalkan booking.', 'error');
            }
          });
        });
      }));
      return;
    }

    if (state.customerTab === 'orders') {
      tabTitle.textContent = 'My Orders';
      content.innerHTML = `
        <div class="panel-header-row"><h2>My Orders</h2><button type="button" class="btn btn-primary btn-sm" id="cust-goto-menu">Pesan Menu</button></div>
        ${!myOrders.length ? `<div class="ui-state-box">Belum ada pesanan kantin.</div>` : `
          <div class="table-scroll">
            <table class="data-table">
              <thead><tr><th>Waktu</th><th>Seat</th><th>Item</th><th>Total</th><th>Status</th></tr></thead>
              <tbody>
                ${myOrders.map(o => `
                  <tr>
                    <td>${formatDateTime(o.createdAt)}</td>
                    <td class="mono"><strong>${esc(o.seatCode)}</strong></td>
                    <td>${o.items.map(i => `${esc(i.name)} x${i.qty}`).join(', ')}</td>
                    <td class="mono">${formatRp(o.totalPrice)}</td>
                    <td><span class="status-tag ${statusClass(o.status)}">${esc(o.status)}</span></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        `}
      `;
      content.querySelector('#cust-goto-menu').addEventListener('click', () => switchView('public', 'menu'));
      return;
    }

    if (state.customerTab === 'wallet') {
      tabTitle.textContent = 'My Wallet';
      content.innerHTML = `
        <div class="panel-header-row"><h2>dp-Net Wallet</h2><button type="button" class="btn btn-primary btn-sm" id="cust-wallet-topup-btn">Top-Up</button></div>
        <div class="kpi-box"><span class="kpi-label">Saldo Aktif</span><span class="kpi-value">${formatRp(user.walletBalance)}</span></div>
      `;
      content.querySelector('#cust-wallet-topup-btn').addEventListener('click', () => openTopupModal());
      return;
    }

    if (state.customerTab === 'transactions') {
      tabTitle.textContent = 'Transaction History';
      content.innerHTML = `
        <div class="panel-header-row"><h2>Riwayat Transaksi</h2></div>
        ${!myTransactions.length ? `<div class="ui-state-box">Belum ada transaksi.</div>` : `
          <div class="table-scroll">
            <table class="data-table">
              <thead><tr><th>Waktu</th><th>Keterangan</th><th>Metode</th><th>Nominal</th><th>Status</th><th>Aksi</th></tr></thead>
              <tbody>
                ${myTransactions.map(t => `
                  <tr>
                    <td>${formatDateTime(t.createdAt)}</td>
                    <td>${esc(t.description)}</td>
                    <td style="text-transform:uppercase;">${esc(t.paymentMethod)}</td>
                    <td class="mono">${formatRp(t.amount)}</td>
                    <td><span class="status-tag ${statusClass(t.status)}">${esc(t.status)}</span></td>
                    <td>${t.status === 'Pending'
                      ? `<button type="button" class="btn btn-primary btn-sm" data-pay-tx="${esc(t.id)}">Bayar</button>`
                      : `<button type="button" class="btn btn-outline btn-sm" data-view-receipt="${esc(t.id)}">Struk</button>`}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        `}
      `;
      content.querySelectorAll('[data-pay-tx]').forEach(btn => btn.addEventListener('click', () => {
        const tx = myTransactions.find(x => x.id === btn.dataset.payTx);
        if (tx) openPaymentModal(tx);
      }));
      content.querySelectorAll('[data-view-receipt]').forEach(btn => btn.addEventListener('click', () => {
        const tx = myTransactions.find(x => x.id === btn.dataset.viewReceipt);
        if (tx) openReceiptModal(tx, 'Struk Transaksi');
      }));
      return;
    }

    if (state.customerTab === 'profile') {
      tabTitle.textContent = 'Profile';
      content.innerHTML = `
        <div class="panel-header-row"><h2>Edit Profil</h2></div>
        <form id="form-cust-profile" class="form-stack" style="max-width:480px;">
          <div id="prof-error" class="form-error is-hidden"></div>
          <div class="form-field"><label for="prof-name">Nama Lengkap</label><input type="text" id="prof-name" class="input-field" value="${esc(user.fullName)}" required></div>
          <div class="form-field"><label for="prof-email">Email</label><input type="email" id="prof-email" class="input-field" value="${esc(user.email)}" required></div>
          <div class="form-field"><label for="prof-phone">Nomor HP</label><input type="tel" id="prof-phone" class="input-field" value="${esc(user.phone)}" required></div>
          <div class="form-field"><label for="prof-pass">Password Baru (opsional)</label><input type="password" id="prof-pass" class="input-field" minlength="6"></div>
          <button type="submit" class="btn btn-primary">Simpan</button>
        </form>
      `;
      content.querySelector('#form-cust-profile').addEventListener('submit', async (e) => {
        e.preventDefault();
        const errBox = content.querySelector('#prof-error');
        errBox.classList.add('is-hidden');
        try {
          await window.DpNetAPI.updateProfile({
            fullName: content.querySelector('#prof-name').value,
            email: content.querySelector('#prof-email').value,
            phone: content.querySelector('#prof-phone').value,
            newPassword: content.querySelector('#prof-pass').value || undefined
          });
          await loadBootstrap(true);
          showToast('Profil disimpan.', 'success');
        } catch (err) {
          errBox.textContent = err.message;
          errBox.classList.remove('is-hidden');
        }
      });
    }
  }

  async function handleLogout() {
    try { await window.DpNetAPI.logout(); } catch {}
    window.DpNetAPI.setToken('');
    switchView('public');
    await loadBootstrap(true);
    showToast('Anda keluar dari akun dp-Net.', 'info');
  }

  // =========================================================================
  // Event Binding
  // =========================================================================
  function bindEvents() {
    document.getElementById('btn-close-modal').addEventListener('click', closeModal);
    document.getElementById('global-modal-backdrop').addEventListener('click', (e) => {
      if (e.target.id === 'global-modal-backdrop') closeModal();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        const qrisZoom = document.querySelector('.qris-lightbox');
        if (qrisZoom) { qrisZoom.remove(); return; }
        if (!document.getElementById('global-modal-backdrop').classList.contains('is-hidden')) closeModal();
        const drawer = document.getElementById('mobile-nav-drawer');
        if (!drawer.classList.contains('is-hidden')) {
          drawer.classList.add('is-hidden');
          document.getElementById('btn-mobile-menu').setAttribute('aria-expanded', 'false');
        }
      }
    });

    document.querySelectorAll('[data-nav]').forEach(link => {
      link.addEventListener('click', (e) => {
        const target = link.dataset.nav;
        e.preventDefault();
        document.querySelectorAll('[data-nav]').forEach(n => n.classList.toggle('is-active', n.dataset.nav === target));
        document.getElementById('mobile-nav-drawer').classList.add('is-hidden');
        document.getElementById('btn-mobile-menu').setAttribute('aria-expanded', 'false');
        switchView('public', target);
      });
    });

    const mobileBtn = document.getElementById('btn-mobile-menu');
    mobileBtn.addEventListener('click', () => {
      const drawer = document.getElementById('mobile-nav-drawer');
      const willOpen = drawer.classList.contains('is-hidden');
      drawer.classList.toggle('is-hidden', !willOpen);
      mobileBtn.setAttribute('aria-expanded', String(willOpen));
    });

    document.getElementById('mobile-drawer-auth').addEventListener('click', (e) => {
      const act = e.target.closest('[data-mobile-act]')?.dataset.mobileAct;
      if (!act) return;
      document.getElementById('mobile-nav-drawer').classList.add('is-hidden');
      mobileBtn.setAttribute('aria-expanded', 'false');
      if (act === 'login') openLoginModal();
      if (act === 'register') openRegisterModal();
      if (act === 'dashboard') switchView('customer');
      if (act === 'logout') handleLogout();
    });

    document.getElementById('btn-bottom-account').addEventListener('click', () => {
      if (state.bootstrap && state.bootstrap.user && state.bootstrap.user.role === 'customer') switchView('customer');
      else openLoginModal();
    });

    document.getElementById('btn-open-login').addEventListener('click', () => openLoginModal());
    document.getElementById('btn-open-register').addEventListener('click', () => openRegisterModal());
    document.getElementById('btn-open-cart').addEventListener('click', () => openCartModal());
    document.getElementById('btn-menu-open-cart').addEventListener('click', () => openCartModal());
    document.getElementById('btn-open-dashboard').addEventListener('click', () => switchView('customer'));
    document.getElementById('btn-quick-book-hero').addEventListener('click', () => openSeatModal());
    document.getElementById('btn-open-terms').addEventListener('click', () => openTermsModal());

    document.querySelectorAll('[data-seat-filter]').forEach(btn => btn.addEventListener('click', () => {
      state.seatFilter = btn.dataset.seatFilter;
      document.querySelectorAll('[data-seat-filter]').forEach(b => b.classList.toggle('is-active', b === btn));
      renderSeats();
    }));
    document.getElementById('seat-search-input').addEventListener('input', (e) => { state.seatSearch = e.target.value; renderSeats(); });
    document.getElementById('btn-refresh-seats').addEventListener('click', () => loadBootstrap(false).then(() => showToast('Data PC diperbarui.', 'info')));
    document.getElementById('btn-toggle-autosync').addEventListener('click', (e) => {
      state.autoSyncEnabled = !state.autoSyncEnabled;
      e.currentTarget.setAttribute('aria-pressed', String(state.autoSyncEnabled));
      e.currentTarget.textContent = state.autoSyncEnabled ? 'Auto-Sync: Aktif' : 'Auto-Sync: Dijeda';
    });

    document.getElementById('seats-grid-container').addEventListener('click', (e) => {
      const card = e.target.closest('[data-open-seat]');
      if (card) openSeatModal(card.dataset.openSeat);
    });
    document.getElementById('packages-container').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-buy-package]');
      if (btn) openPackageModal(btn.dataset.buyPackage);
    });
    document.getElementById('menu-grid-container').addEventListener('click', (e) => {
      const detailBtn = e.target.closest('[data-menu-detail]');
      if (detailBtn) return openMenuDetailModal(detailBtn.dataset.menuDetail);
      const addBtn = e.target.closest('[data-add-cart]');
      if (addBtn) return addToCart(addBtn.dataset.addCart, 1);
    });

    document.querySelectorAll('[data-menu-cat]').forEach(btn => btn.addEventListener('click', () => {
      state.menuCategory = btn.dataset.menuCat;
      document.querySelectorAll('[data-menu-cat]').forEach(b => b.classList.toggle('is-active', b === btn));
      renderMenu();
    }));
    document.getElementById('menu-search-input').addEventListener('input', (e) => { state.menuSearch = e.target.value; renderMenu(); });

    document.getElementById('btn-member-cta').addEventListener('click', () => {
      if (state.bootstrap && state.bootstrap.user) { state.customerTab = 'overview'; switchView('customer'); }
      else openRegisterModal();
    });
    document.getElementById('btn-member-topup').addEventListener('click', () => openTopupModal());

    document.querySelectorAll('[data-cust-tab]').forEach(btn => btn.addEventListener('click', () => {
      state.customerTab = btn.dataset.custTab;
      document.getElementById('customer-sidebar').classList.remove('is-mobile-open');
      renderCustomerDashboard();
    }));
    document.getElementById('btn-cust-back-public').addEventListener('click', () => switchView('public', 'beranda'));
    document.getElementById('btn-cust-logout').addEventListener('click', handleLogout);
    document.getElementById('btn-cust-mobile-menu').addEventListener('click', (e) => {
      const open = document.getElementById('customer-sidebar').classList.toggle('is-mobile-open');
      e.currentTarget.setAttribute('aria-expanded', String(open));
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    loadCart();
    bindEvents();
    loadBootstrap(false);
    startLiveTimers();
  });
})();
