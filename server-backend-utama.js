'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, 'public');
const LOCAL_DATA_DIR = path.join(__dirname, 'data');
const IS_SERVERLESS = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
const DATA_DIR = IS_SERVERLESS ? path.join(os.tmpdir(), 'dp-net-data') : LOCAL_DATA_DIR;
const DB_FILE = path.join(DATA_DIR, 'database-warnet.json');
const SESSIONS_FILE = path.join(DATA_DIR, 'sesi-login-pengguna.json');
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
if (IS_SERVERLESS && !fs.existsSync(DB_FILE)) {
  const seedFile = path.join(LOCAL_DATA_DIR, 'database-warnet.json');
  if (fs.existsSync(seedFile)) {
    try { fs.copyFileSync(seedFile, DB_FILE); } catch {}
  }
}

function getWibDateKey(input = Date.now()) {
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return '';
  return new Date(d.getTime() + WIB_OFFSET_MS).toISOString().slice(0, 10);
}

function formatWibDateTime(input) {
  if (!input) return '-';
  const d = new Date(input);
  if (Number.isNaN(d.getTime())) return String(input);
  const wib = new Date(d.getTime() + WIB_OFFSET_MS);
  const yyyy = wib.getUTCFullYear();
  const mm = String(wib.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(wib.getUTCDate()).padStart(2, '0');
  const hh = String(wib.getUTCHours()).padStart(2, '0');
  const mi = String(wib.getUTCMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${mi} WIB`;
}

function getRecordWibDate(record) {
  if (!record) return '';
  if (record.createdAt) {
    const key = getWibDateKey(record.createdAt);
    if (key) return key;
  }
  if (record.date && /^\d{4}-\d{2}-\d{2}$/.test(record.date)) return record.date;
  return '';
}

// =========================================================================
// Sarana Keamanan: Hashing Kata Sandi Scrypt, Sesi Persisten & Pembatasan Laju (Rate Limit)
// =========================================================================
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash) return false;
  if (storedHash.startsWith('scrypt:')) {
    const [, salt, hashHex] = storedHash.split(':');
    const derived = crypto.scryptSync(String(password), salt, 64);
    const expected = Buffer.from(hashHex, 'hex');
    return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
  }
  return false;
}

function generateId(prefix) {
  return `${prefix}-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
}

function atomicWriteJson(filePath, data) {
  const serialized = JSON.stringify(data, null, 2);
  const tmpPath = `${filePath}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmpPath, serialized, 'utf8');
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch {}
    fs.writeFileSync(filePath, serialized, 'utf8');
  }
}

const rateBuckets = new Map();
function checkRateLimit(ip, key, maxRequests = 15, windowMs = 5 * 60 * 1000) {
  const bucketKey = `${ip}:${key}`;
  const now = Date.now();
  const list = (rateBuckets.get(bucketKey) || []).filter(ts => now - ts < windowMs);
  if (list.length >= maxRequests) {
    rateBuckets.set(bucketKey, list);
    return false;
  }
  list.push(now);
  rateBuckets.set(bucketKey, list);
  return true;
}

// Persistent session store (survives restarts)
let sessions = {};
function loadSessions() {
  if (!fs.existsSync(SESSIONS_FILE)) {
    sessions = {};
    return;
  }
  try {
    const raw = JSON.parse(fs.readFileSync(SESSIONS_FILE, 'utf8'));
    const now = Date.now();
    sessions = {};
    for (const [tok, info] of Object.entries(raw || {})) {
      if (info && info.expiresAt > now) sessions[tok] = info;
    }
  } catch {
    sessions = {};
  }
}

function saveSessions() {
  atomicWriteJson(SESSIONS_FILE, sessions);
}

function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  sessions[token] = { userId, expiresAt: Date.now() + SESSION_TTL_MS };
  saveSessions();
  return token;
}

function destroySession(token) {
  if (token && sessions[token]) {
    delete sessions[token];
    saveSessions();
  }
}

// =========================================================================
// Domain Helpers & Initial Seed Database (dp-Net - Warnet Denis Putra)
// =========================================================================
function parseScheduledStartMs(dateStr, timeStr) {
  const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? dateStr : getWibDateKey();
  const safeTime = /^\d{2}:\d{2}$/.test(timeStr) ? timeStr : '08:00';
  const parsed = Date.parse(`${safeDate}T${safeTime}:00+07:00`);
  if (Number.isNaN(parsed)) return Date.now();
  return Math.max(Date.now(), parsed);
}

function createInitialDb() {
  const now = Date.now();
  const min = 60 * 1000;

  return {
    settings: {
      siteName: 'dp-Net',
      tagline: 'Warnet Denis Putra',
      operatingHours: '08:00 - 11:00 WIB',
      address: 'Jl. Garuda No.1757, RT.5/RW.17, Serua, Kec. Ciputat, Kota Tangerang Selatan, Banten 15414',
      phone: '08889209319',
      whatsapp: '628889209319',
      whatsappMessage: 'Halo Admin dp-Net (Warnet Denis Putra), saya ingin booking PC atau main hari ini. Apakah ada seat tersedia?',
      danaNumber: '08889209319',
      danaName: 'dp-Net (Denis Putra)',
      qrisImageUrl: '',
      instagramUrl: 'https://www.instagram.com/',
      instagramHandle: '@dpnet.official',
      tiktokUrl: 'https://www.tiktok.com/',
      tiktokHandle: '@dpnet.warnet',
      mapsUrl: 'https://maps.app.goo.gl/Hopw4gvVcw8jb64x8',
      hourlyRateRegular: 8000,
      hourlyRateVip: 12000,
      serviceFee: 0,
      cancelPolicyNote: 'Pembatalan booking diperbolehkan sebelum sesi dimulai. Dana lunas via Wallet, QRIS, atau DANA akan dikembalikan ke saldo dp-Net Wallet.'
    },
    users: [
      {
        id: 'USR-ADMIN-01',
        fullName: 'Admin dp-Net',
        username: 'admin',
        email: 'admin@dpnet.id',
        phone: '08889209319',
        passwordHash: hashPassword('admin123'),
        role: 'admin',
        status: 'active',
        points: 0,
        walletBalance: 500000,
        activePackages: [],
        createdAt: new Date(now - 30 * 24 * 60 * min).toISOString()
      },
      {
        id: 'USR-DENIS-01',
        fullName: 'Denis Putra',
        username: 'denis',
        email: 'denis@dpnet.id',
        phone: '08889209319',
        passwordHash: hashPassword('denis123'),
        role: 'customer',
        status: 'active',
        points: 520,
        walletBalance: 125000,
        activePackages: [
          {
            id: 'APKG-01',
            packageId: 'PKG-HEMAT',
            packageName: 'Paket Hemat 3 Jam',
            remainingHours: 3,
            purchasedAt: new Date(now - 2 * 60 * min).toISOString(),
            expiresAt: new Date(now + 7 * 24 * 60 * min).toISOString()
          }
        ],
        createdAt: new Date(now - 14 * 24 * 60 * min).toISOString()
      },
      {
        id: 'USR-RAKA-02',
        fullName: 'Raka Pratama',
        username: 'raka',
        email: 'raka@dpnet.id',
        phone: '085611223344',
        passwordHash: hashPassword('raka123'),
        role: 'customer',
        status: 'active',
        points: 340,
        walletBalance: 85000,
        activePackages: [],
        createdAt: new Date(now - 20 * 24 * 60 * min).toISOString()
      },
      {
        id: 'USR-FAJAR-03',
        fullName: 'Fajar Nugroho',
        username: 'fajar',
        email: 'fajar@dpnet.id',
        phone: '081344556677',
        passwordHash: hashPassword('fajar123'),
        role: 'customer',
        status: 'active',
        points: 140,
        walletBalance: 30000,
        activePackages: [],
        createdAt: new Date(now - 7 * 24 * 60 * min).toISOString()
      }
    ],
    seats: [
      { id: 'SEAT-01', code: 'PC-01', zone: 'Reguler', specs: 'Intel i5-12400F, RTX 3060, 16GB RAM, Monitor 165Hz', hourlyRate: 8000, status: 'Available', currentUser: '', currentGame: '', startedAt: null, endsAt: null, totalMinutes: 0 },
      { id: 'SEAT-02', code: 'PC-02', zone: 'Reguler', specs: 'Intel i5-12400F, RTX 3060, 16GB RAM, Monitor 165Hz', hourlyRate: 8000, status: 'Booked', currentUser: 'Denis Putra', currentGame: 'Valorant', startedAt: new Date(now).toISOString(), endsAt: new Date(now + 125 * min).toISOString(), totalMinutes: 180 },
      { id: 'SEAT-03', code: 'PC-03', zone: 'Reguler', specs: 'Intel i5-12400F, RTX 3060, 16GB RAM, Monitor 165Hz', hourlyRate: 8000, status: 'Occupied', currentUser: 'Raka Pratama', currentGame: 'Counter-Strike 2', startedAt: new Date(now - 45 * min).toISOString(), endsAt: new Date(now + 75 * min).toISOString(), totalMinutes: 120 },
      { id: 'SEAT-04', code: 'PC-04', zone: 'Reguler', specs: 'Intel i5-12400F, RTX 3060, 16GB RAM, Monitor 165Hz', hourlyRate: 8000, status: 'Maintenance', currentUser: '', currentGame: '', startedAt: null, endsAt: null, totalMinutes: 0 },
      { id: 'SEAT-05', code: 'PC-05', zone: 'Reguler', specs: 'Intel i5-12400F, RTX 3060, 16GB RAM, Monitor 165Hz', hourlyRate: 8000, status: 'Occupied', currentUser: 'Fajar Nugroho', currentGame: 'Dota 2', startedAt: new Date(now - 30 * min).toISOString(), endsAt: new Date(now + 90 * min).toISOString(), totalMinutes: 120 },
      { id: 'SEAT-06', code: 'PC-06', zone: 'Reguler', specs: 'Intel i5-12400F, RTX 3060, 16GB RAM, Monitor 165Hz', hourlyRate: 8000, status: 'Available', currentUser: '', currentGame: '', startedAt: null, endsAt: null, totalMinutes: 0 },
      { id: 'SEAT-07', code: 'PC-07', zone: 'Reguler', specs: 'Intel i5-12400F, RTX 3060, 16GB RAM, Monitor 165Hz', hourlyRate: 8000, status: 'Occupied', currentUser: 'Bagas S.', currentGame: 'Point Blank', startedAt: new Date(now - 50 * min).toISOString(), endsAt: new Date(now + 38 * min).toISOString(), totalMinutes: 90 },
      { id: 'SEAT-08', code: 'PC-08', zone: 'Reguler', specs: 'Intel i5-12400F, RTX 3060, 16GB RAM, Monitor 165Hz', hourlyRate: 8000, status: 'Available', currentUser: '', currentGame: '', startedAt: null, endsAt: null, totalMinutes: 0 },
      { id: 'SEAT-09', code: 'PC-09', zone: 'Gaming VIP', specs: 'Intel i7-13700F, RTX 4070, 32GB RAM, Monitor 240Hz', hourlyRate: 12000, status: 'Occupied', currentUser: 'Alvin K.', currentGame: 'Valorant', startedAt: new Date(now - 20 * min).toISOString(), endsAt: new Date(now + 160 * min).toISOString(), totalMinutes: 180 },
      { id: 'SEAT-10', code: 'PC-10', zone: 'Gaming VIP', specs: 'Intel i7-13700F, RTX 4070, 32GB RAM, Monitor 240Hz', hourlyRate: 12000, status: 'Available', currentUser: '', currentGame: '', startedAt: null, endsAt: null, totalMinutes: 0 },
      { id: 'SEAT-11', code: 'PC-11', zone: 'Gaming VIP', specs: 'Intel i7-13700F, RTX 4070, 32GB RAM, Monitor 240Hz', hourlyRate: 12000, status: 'Occupied', currentUser: 'Dimas W.', currentGame: 'GTA V Roleplay', startedAt: new Date(now - 70 * min).toISOString(), endsAt: new Date(now + 110 * min).toISOString(), totalMinutes: 180 },
      { id: 'SEAT-12', code: 'PC-12', zone: 'Gaming VIP', specs: 'Intel i7-13700F, RTX 4070, 32GB RAM, Monitor 240Hz', hourlyRate: 12000, status: 'Booked', currentUser: 'Nadia R.', currentGame: 'Genshin Impact', startedAt: new Date(now).toISOString(), endsAt: new Date(now + 95 * min).toISOString(), totalMinutes: 120 },
      { id: 'SEAT-13', code: 'PC-13', zone: 'Gaming VIP', specs: 'Intel i7-13700F, RTX 4070, 32GB RAM, Monitor 240Hz', hourlyRate: 12000, status: 'Available', currentUser: '', currentGame: '', startedAt: null, endsAt: null, totalMinutes: 0 },
      { id: 'SEAT-14', code: 'PC-14', zone: 'Gaming VIP', specs: 'Intel i7-13700F, RTX 4070, 32GB RAM, Monitor 240Hz', hourlyRate: 12000, status: 'Occupied', currentUser: 'Hendra M.', currentGame: 'Apex Legends', startedAt: new Date(now - 15 * min).toISOString(), endsAt: new Date(now + 105 * min).toISOString(), totalMinutes: 120 },
      { id: 'SEAT-15', code: 'PC-15', zone: 'Gaming VIP', specs: 'Intel i7-13700F, RTX 4070, 32GB RAM, Monitor 240Hz', hourlyRate: 12000, status: 'Available', currentUser: '', currentGame: '', startedAt: null, endsAt: null, totalMinutes: 0 },
      { id: 'SEAT-16', code: 'PC-16', zone: 'Gaming VIP', specs: 'Intel i7-13700F, RTX 4070, 32GB RAM, Monitor 240Hz', hourlyRate: 12000, status: 'Available', currentUser: '', currentGame: '', startedAt: null, endsAt: null, totalMinutes: 0 }
    ],
    packages: [
      { id: 'PKG-REGULER', name: 'Paket Reguler', category: 'Reguler', durationHours: 1, price: 8000, discountPercent: 0, promoLabel: '', description: 'Billing fleksibel per jam untuk zona Reguler (165Hz, RTX 3060).', featured: false },
      { id: 'PKG-VIP', name: 'Paket VIP', category: 'Gaming VIP', durationHours: 1, price: 12000, discountPercent: 0, promoLabel: 'Monitor 240Hz', description: 'Akses zona Gaming VIP (Intel i7, RTX 4070, 32GB RAM, 240Hz) per jam.', featured: false },
      { id: 'PKG-HEMAT', name: 'Paket Hemat', category: 'Durasi', durationHours: 3, price: 21000, discountPercent: 12, promoLabel: 'Hemat Rp 3.000', description: 'Durasi 3 jam penuh tanpa terputus, cocok untuk push rank.', featured: true }
    ],
    menu: [
      { id: 'MNU-01', name: 'Mie Goreng Telur Spesial', category: 'Makanan', price: 14000, image: 'images/foto-menu-mie-goreng.jpg', description: 'Mie goreng hangat dengan telur mata sapi, potongan timun, tomat, dan bawang goreng.', stock: 30, available: true },
      { id: 'MNU-02', name: 'Nasi Ayam Geprek Sambal Merah', category: 'Makanan', price: 22000, image: 'images/foto-menu-nasi-geprek.jpg', description: 'Nasi putih hangat dengan ayam crispy geprek sambal cabai segar dan lalapan.', stock: 24, available: true },
      { id: 'MNU-03', name: 'Es Teh Manis Lemon', category: 'Minuman', price: 6000, image: 'images/foto-menu-es-teh.jpg', description: 'Es teh manis dingin segar siap menemani sesi main Anda.', stock: 50, available: true },
      { id: 'MNU-04', name: 'Es Kopi Susu Gula Aren', category: 'Minuman', price: 16000, image: 'images/foto-menu-es-kopi.jpg', description: 'Espresso dengan susu segar dan sirup gula aren murni.', stock: 35, available: true },
      { id: 'MNU-05', name: 'Lemon Mint Soda Dingin', category: 'Minuman', price: 13000, image: 'images/foto-menu-soda-gembira.jpg', description: 'Minuman soda dingin dengan jeruk nipis dan daun mint segar.', stock: 28, available: true },
      { id: 'MNU-06', name: 'Kentang Goreng & Nugget Crispy', category: 'Snack', price: 18000, image: 'images/foto-menu-snack-kentang.jpg', description: 'Kentang goreng renyah dan nugget ayam hangat dengan saus sambal.', stock: 32, available: true },
      { id: 'MNU-07', name: 'Paket Combo Mabar', category: 'Paket Combo', price: 18500, image: 'images/foto-menu-paket-combo.jpg', description: 'Mie Goreng Telur Spesial ditambah Es Teh Manis dingin, langsung antar ke PC.', stock: 25, available: true }
    ],
    promos: [
      { id: 'PRM-01', code: 'DPNETPAGI', title: 'Promo Jam Pagi dp-Net', description: 'Potongan 15% untuk booking PC antara jam 08:00 sampai 10:00 WIB.', discountPercent: 15, active: true, validUntil: '2026-12-31' },
      { id: 'PRM-02', code: 'MABARDPNET', title: 'Diskon Main Ramean', description: 'Potongan 10% untuk booking kursi minimal 2 jam menggunakan kode promo.', discountPercent: 10, active: true, validUntil: '2026-12-31' }
    ],
    bookings: [
      {
        id: 'BKG-2601',
        userId: 'USR-DENIS-01',
        userName: 'Denis Putra',
        seatId: 'SEAT-02',
        seatCode: 'PC-02',
        zone: 'Reguler',
        game: 'Valorant',
        date: getWibDateKey(now),
        startTime: '08:30',
        durationHours: 3,
        basePrice: 24000,
        discountAmount: 0,
        totalPrice: 24000,
        paymentMethod: 'qris',
        paymentStatus: 'Paid',
        status: 'Booked',
        createdAt: new Date(now - 35 * min).toISOString()
      },
      {
        id: 'BKG-2602',
        userId: 'USR-RAKA-02',
        userName: 'Raka Pratama',
        seatId: 'SEAT-03',
        seatCode: 'PC-03',
        zone: 'Reguler',
        game: 'Counter-Strike 2',
        date: getWibDateKey(now),
        startTime: '08:00',
        durationHours: 2,
        basePrice: 16000,
        discountAmount: 0,
        totalPrice: 16000,
        paymentMethod: 'wallet',
        paymentStatus: 'Paid',
        status: 'Active',
        createdAt: new Date(now - 45 * min).toISOString()
      }
    ],
    orders: [
      {
        id: 'ORD-8801',
        userId: 'USR-DENIS-01',
        userName: 'Denis Putra',
        seatCode: 'PC-02',
        items: [
          { menuId: 'MNU-07', name: 'Paket Combo Mabar', qty: 1, price: 18500 },
          { menuId: 'MNU-04', name: 'Es Kopi Susu Gula Aren', qty: 1, price: 16000 }
        ],
        notes: 'Es batu agak sedikit untuk kopinya',
        totalPrice: 34500,
        paymentMethod: 'wallet',
        paymentStatus: 'Paid',
        status: 'Diproses',
        createdAt: new Date(now - 18 * min).toISOString()
      },
      {
        id: 'ORD-8802',
        userId: 'USR-RAKA-02',
        userName: 'Raka Pratama',
        seatCode: 'PC-03',
        items: [
          { menuId: 'MNU-06', name: 'Kentang Goreng & Nugget Crispy', qty: 1, price: 18000 }
        ],
        notes: 'Tambah saus sambal ekstra',
        totalPrice: 18000,
        paymentMethod: 'qris',
        paymentStatus: 'Paid',
        status: 'Selesai',
        createdAt: new Date(now - 40 * min).toISOString()
      }
    ],
    transactions: [
      {
        id: 'TRX-9001',
        userId: 'USR-DENIS-01',
        userName: 'Denis Putra',
        type: 'Booking Seat',
        referenceId: 'BKG-2601',
        description: 'Booking PC-02 (3 jam) - Valorant',
        amount: 24000,
        paymentMethod: 'qris',
        status: 'Paid',
        effectApplied: true,
        pointsAwarded: 24,
        createdAt: new Date(now - 35 * min).toISOString()
      },
      {
        id: 'TRX-9002',
        userId: 'USR-DENIS-01',
        userName: 'Denis Putra',
        type: 'Order Kantin',
        referenceId: 'ORD-8801',
        description: 'Paket Combo Mabar, Es Kopi Susu Gula Aren -> PC-02',
        amount: 34500,
        paymentMethod: 'wallet',
        status: 'Paid',
        effectApplied: true,
        pointsAwarded: 34,
        createdAt: new Date(now - 18 * min).toISOString()
      },
      {
        id: 'TRX-9003',
        userId: 'USR-RAKA-02',
        userName: 'Raka Pratama',
        type: 'Booking Seat',
        referenceId: 'BKG-2602',
        description: 'Booking PC-03 (2 jam) - Counter-Strike 2',
        amount: 16000,
        paymentMethod: 'wallet',
        status: 'Paid',
        effectApplied: true,
        pointsAwarded: 16,
        createdAt: new Date(now - 45 * min).toISOString()
      },
      {
        id: 'TRX-9004',
        userId: 'USR-RAKA-02',
        userName: 'Raka Pratama',
        type: 'Order Kantin',
        referenceId: 'ORD-8802',
        description: 'Kentang Goreng & Nugget Crispy -> PC-03',
        amount: 18000,
        paymentMethod: 'qris',
        status: 'Paid',
        effectApplied: true,
        pointsAwarded: 18,
        createdAt: new Date(now - 40 * min).toISOString()
      }
    ],
    resetRequests: []
  };
}

let db = null;

function loadDb() {
  if (!fs.existsSync(DB_FILE)) {
    db = createInitialDb();
    saveDb();
  } else {
    try {
      db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
      if (!Array.isArray(db.resetRequests)) db.resetRequests = [];
    } catch {
      db = createInitialDb();
      saveDb();
    }
  }
}

function saveDb() {
  atomicWriteJson(DB_FILE, db);
}

function syncAutomaticSeatTimers() {
  let changed = false;
  const now = Date.now();
  for (const seat of db.seats) {
    if ((seat.status === 'Occupied' || seat.status === 'Booked') && seat.endsAt) {
      const startMs = seat.startedAt ? new Date(seat.startedAt).getTime() : 0;
      const endMs = new Date(seat.endsAt).getTime();
      if (seat.status === 'Booked' && startMs > 0 && startMs <= now && endMs > now && seat.autoActivateAtStart) {
        seat.status = 'Occupied';
        changed = true;
      }
      if (!Number.isNaN(endMs) && endMs <= now) {
        seat.status = 'Available';
        seat.currentUser = '';
        seat.currentGame = '';
        seat.startedAt = null;
        seat.endsAt = null;
        seat.totalMinutes = 0;
        seat.autoActivateAtStart = false;
        changed = true;
      }
    }
  }
  if (changed) saveDb();
}

function sanitizeUser(u) {
  if (!u) return null;
  const { passwordHash, memberLevel, ...safe } = u;
  return safe;
}

function getAuthUser(req) {
  const token = req.headers['x-auth-token'];
  if (!token || !sessions[token]) return null;
  const sess = sessions[token];
  if (sess.expiresAt <= Date.now()) {
    destroySession(token);
    return null;
  }
  return db.users.find(u => u.id === sess.userId) || null;
}

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'none';"
};

function sendJson(res, statusCode, data) {
  const body = JSON.stringify(data);
  res.writeHead(statusCode, Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  }, SECURITY_HEADERS));
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', chunk => {
      raw += chunk;
      if (raw.length > 3 * 1024 * 1024) {
        reject(new Error('Payload terlalu besar'));
      }
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Format JSON tidak valid'));
      }
    });
    req.on('error', reject);
  });
}

function computeReports(dateKey = 'ALL') {
  const filterByDate = Boolean(dateKey && dateKey !== 'ALL');
  const matchDate = (item) => !filterByDate || getRecordWibDate(item) === dateKey;

  const scopedTransactions = db.transactions.filter(matchDate);
  const scopedBookings = db.bookings.filter(matchDate);
  const scopedOrders = db.orders.filter(matchDate);

  const paidTx = scopedTransactions.filter(t => t.status === 'Paid');
  const totalRevenue = paidTx.reduce((s, t) => s + Number(t.amount || 0), 0);
  const byType = {
    'Booking Seat': 0,
    'Paket Gaming': 0,
    'Order Kantin': 0,
    'Top-Up Wallet': 0
  };
  for (const t of paidTx) {
    byType[t.type] = (byType[t.type] || 0) + Number(t.amount || 0);
  }
  const seatSummary = {
    Available: db.seats.filter(s => s.status === 'Available').length,
    Occupied: db.seats.filter(s => s.status === 'Occupied').length,
    Booked: db.seats.filter(s => s.status === 'Booked').length,
    Maintenance: db.seats.filter(s => s.status === 'Maintenance').length
  };
  const pendingVerifyCount = scopedTransactions.filter(t => t.status === 'Waiting Verification' || t.status === 'Pending').length;
  const allPendingVerifyCount = db.transactions.filter(t => t.status === 'Waiting Verification' || t.status === 'Pending').length;
  const allPendingOrdersCount = db.orders.filter(o => o.status === 'Pending' || o.status === 'Diproses').length;
  return {
    dateKey: filterByDate ? dateKey : 'ALL',
    totalRevenue,
    paidTransactions: paidTx.length,
    totalTransactions: scopedTransactions.length,
    totalBookings: scopedBookings.length,
    activeBookings: scopedBookings.filter(b => b.status === 'Booked' || b.status === 'Active').length,
    totalOrders: scopedOrders.length,
    pendingOrders: scopedOrders.filter(o => o.status === 'Pending' || o.status === 'Diproses').length,
    pendingVerifyCount,
    allPendingVerifyCount,
    allPendingOrdersCount,
    totalMembers: db.users.filter(u => u.role === 'customer').length,
    revenueByType: byType,
    seatSummary
  };
}

function computeDailyHistory() {
  const todayWib = getWibDateKey();
  const dateSet = new Set([todayWib]);
  for (const t of db.transactions) {
    const k = getRecordWibDate(t);
    if (k) dateSet.add(k);
  }
  for (const b of db.bookings) {
    const k = getRecordWibDate(b);
    if (k) dateSet.add(k);
  }
  for (const o of db.orders) {
    const k = getRecordWibDate(o);
    if (k) dateSet.add(k);
  }

  return [...dateSet]
    .sort((a, b) => b.localeCompare(a))
    .map(date => {
      const r = computeReports(date);
      return {
        date,
        revenue: r.totalRevenue,
        paidTransactions: r.paidTransactions,
        totalTransactions: r.totalTransactions,
        bookingsCount: r.totalBookings,
        ordersCount: r.totalOrders,
        revenueByType: r.revenueByType
      };
    });
}

function applyPaidTransactionEffects(tx) {
  const user = db.users.find(u => u.id === tx.userId);
  if (!user) return;

  if (tx.type === 'Top-Up Wallet' && !tx.effectApplied) {
    user.walletBalance += Number(tx.amount);
    tx.effectApplied = true;
  } else if (tx.type === 'Paket Gaming' && !tx.effectApplied && tx.meta) {
    user.activePackages = user.activePackages || [];
    user.activePackages.unshift({
      id: generateId('APKG'),
      packageId: tx.meta.packageId,
      packageName: tx.meta.packageName,
      remainingHours: tx.meta.durationHours,
      purchasedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString()
    });
    tx.effectApplied = true;
  } else if (tx.type === 'Booking Seat' && !tx.effectApplied) {
    const booking = db.bookings.find(b => b.id === tx.referenceId);
    if (booking) booking.paymentStatus = 'Paid';
    tx.effectApplied = true;
  } else if (tx.type === 'Order Kantin' && !tx.effectApplied) {
    const order = db.orders.find(o => o.id === tx.referenceId);
    if (order) order.paymentStatus = 'Paid';
    tx.effectApplied = true;
  }

  if (tx.type !== 'Top-Up Wallet' && Number(tx.amount) > 0 && !tx.pointsAwarded) {
    const earned = Math.max(1, Math.floor(Number(tx.amount) / 1000));
    user.points = (user.points || 0) + earned;
    tx.pointsAwarded = earned;
  }
}

async function handleApi(req, res, pathname, parsedUrl) {
  syncAutomaticSeatTimers();
  const method = req.method;
  const user = getAuthUser(req);
  const clientIp = req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown';

  // Bootstrap endpoint
  if (pathname === '/api/bootstrap' && method === 'GET') {
    const todayWib = getWibDateKey();
    const payload = {
      serverTime: new Date().toISOString(),
      serverDateWib: todayWib,
      settings: db.settings,
      seats: db.seats,
      packages: db.packages,
      menu: db.menu,
      promos: db.promos.filter(p => p.active && (!p.validUntil || p.validUntil >= todayWib)),
      user: sanitizeUser(user)
    };
    if (user) {
      payload.myBookings = db.bookings.filter(b => b.userId === user.id);
      payload.myOrders = db.orders.filter(o => o.userId === user.id);
      payload.myTransactions = db.transactions.filter(t => t.userId === user.id);
      if (user.role === 'admin') {
        payload.admin = {
          todayDateWib: todayWib,
          bookings: db.bookings,
          orders: db.orders,
          transactions: db.transactions,
          users: db.users.map(sanitizeUser),
          promos: db.promos,
          resetRequests: db.resetRequests || [],
          reports: computeReports(todayWib),
          allTimeReports: computeReports('ALL'),
          dailyHistory: computeDailyHistory()
        };
      }
    }
    return sendJson(res, 200, payload);
  }

  // Auth: Login
  if (pathname === '/api/auth/login' && method === 'POST') {
    if (!checkRateLimit(clientIp, 'login', 15, 5 * 60 * 1000)) {
      return sendJson(res, 429, { error: 'Terlalu banyak percobaan login. Coba lagi dalam 5 menit.' });
    }
    const body = await readBody(req);
    const identifier = String(body.identifier || '').trim().toLowerCase();
    const password = String(body.password || '');
    const portal = String(body.portal || 'customer');
    const found = db.users.find(
      u => u.username.toLowerCase() === identifier || u.email.toLowerCase() === identifier
    );
    if (!found || !verifyPassword(password, found.passwordHash)) {
      return sendJson(res, 401, { error: 'Email/Username atau password tidak sesuai.' });
    }
    if (found.status !== 'active') {
      return sendJson(res, 403, { error: 'Akun ini sedang dinonaktifkan oleh admin.' });
    }
    if (portal === 'admin' && found.role !== 'admin') {
      return sendJson(res, 403, { error: 'Halaman ini khusus akun Admin dp-Net.' });
    }
    if (portal === 'customer' && found.role === 'admin') {
      return sendJson(res, 403, { error: 'Akun Admin memiliki halaman login terpisah di /admin.' });
    }
    const token = createSession(found.id);
    return sendJson(res, 200, { token, user: sanitizeUser(found) });
  }

  // Auth: Register (Unified Member dp-Net)
  if (pathname === '/api/auth/register' && method === 'POST') {
    if (!checkRateLimit(clientIp, 'register', 10, 10 * 60 * 1000)) {
      return sendJson(res, 429, { error: 'Terlalu banyak percobaan pendaftaran. Coba lagi nanti.' });
    }
    const body = await readBody(req);
    const fullName = String(body.fullName || '').trim();
    const username = String(body.username || '').trim().toLowerCase();
    const email = String(body.email || '').trim().toLowerCase();
    const phone = String(body.phone || '').trim();
    const password = String(body.password || '');

    if (!fullName || !username || !email || !phone || password.length < 6) {
      return sendJson(res, 400, { error: 'Lengkapi semua kolom pendaftaran (password minimal 6 karakter).' });
    }
    if (!/^[a-z0-9._-]{3,24}$/.test(username)) {
      return sendJson(res, 400, { error: 'Username hanya boleh huruf kecil, angka, titik, atau garis bawah (3-24 karakter).' });
    }
    if (db.users.some(u => u.username.toLowerCase() === username)) {
      return sendJson(res, 409, { error: 'Username sudah terdaftar. Gunakan username lain.' });
    }
    if (db.users.some(u => u.email.toLowerCase() === email)) {
      return sendJson(res, 409, { error: 'Email sudah digunakan akun lain.' });
    }
    const newUser = {
      id: generateId('USR'),
      fullName,
      username,
      email,
      phone,
      passwordHash: hashPassword(password),
      role: 'customer',
      status: 'active',
      points: 0,
      walletBalance: 0,
      activePackages: [],
      createdAt: new Date().toISOString()
    };
    db.users.push(newUser);
    saveDb();
    const token = createSession(newUser.id);
    return sendJson(res, 201, { token, user: sanitizeUser(newUser) });
  }

  // Auth: Secure Forgot Password Request
  if (pathname === '/api/auth/forgot-password' && method === 'POST') {
    if (!checkRateLimit(clientIp, 'forgot', 8, 10 * 60 * 1000)) {
      return sendJson(res, 429, { error: 'Terlalu banyak permintaan reset. Coba lagi nanti.' });
    }
    const body = await readBody(req);
    const identifier = String(body.identifier || '').trim().toLowerCase();
    const phone = String(body.phone || '').replace(/\D/g, '');
    const found = db.users.find(
      u => (u.username.toLowerCase() === identifier || u.email.toLowerCase() === identifier) && u.role === 'customer'
    );
    if (!found || found.phone.replace(/\D/g, '') !== phone) {
      return sendJson(res, 400, { error: 'Kombinasi Email/Username dan Nomor HP terdaftar tidak cocok.' });
    }
    const reqEntry = {
      id: generateId('RST'),
      userId: found.id,
      username: found.username,
      fullName: found.fullName,
      phone: found.phone,
      status: 'Pending',
      createdAt: new Date().toISOString()
    };
    db.resetRequests = db.resetRequests || [];
    db.resetRequests.unshift(reqEntry);
    saveDb();
    return sendJson(res, 200, {
      requestId: reqEntry.id,
      message: 'Permintaan reset password tercatat. Konfirmasikan ke Admin dp-Net via WhatsApp untuk menerima password sementara.'
    });
  }

  // Auth: Logout
  if (pathname === '/api/auth/logout' && method === 'POST') {
    destroySession(req.headers['x-auth-token']);
    return sendJson(res, 200, { ok: true });
  }

  // Protected Member routes (Wajib Login untuk Booking, Paket, Order, Wallet!)
  if (!user) {
    return sendJson(res, 401, { error: 'Wajib login akun Member dp-Net terlebih dahulu untuk bermain atau booking.' });
  }

  // Update Profile
  if (pathname === '/api/user/profile' && method === 'PUT') {
    const body = await readBody(req);
    if (body.fullName) user.fullName = String(body.fullName).trim();
    if (body.email) {
      const nextEmail = String(body.email).trim().toLowerCase();
      if (db.users.some(u => u.id !== user.id && u.email.toLowerCase() === nextEmail)) {
        return sendJson(res, 409, { error: 'Email sudah digunakan oleh akun lain.' });
      }
      user.email = nextEmail;
    }
    if (body.phone) user.phone = String(body.phone).trim();
    if (body.newPassword) {
      if (String(body.newPassword).length < 6) {
        return sendJson(res, 400, { error: 'Password baru minimal 6 karakter.' });
      }
      user.passwordHash = hashPassword(String(body.newPassword));
    }
    saveDb();
    return sendJson(res, 200, { user: sanitizeUser(user) });
  }

  // Create Booking (Exact pricing without tier auto-discount; supports promo code & active package redeem!)
  if (pathname === '/api/bookings' && method === 'POST') {
    const body = await readBody(req);
    const seat = db.seats.find(s => s.id === body.seatId);
    if (!seat) return sendJson(res, 404, { error: 'PC yang dipilih tidak ditemukan.' });
    if (seat.status !== 'Available') {
      return sendJson(res, 409, { error: `${seat.code} sedang berstatus ${seat.status}. Pilih PC yang tersedia.` });
    }
    const durationHours = Math.max(1, Math.min(12, Number(body.durationHours || 1)));
    const game = String(body.game || 'Browsing / Umum').trim();
    const date = String(body.date || getWibDateKey());
    const startTime = String(body.startTime || '08:00');
    const playNow = Boolean(body.playNow);
    let paymentMethod = String(body.paymentMethod || 'qris');
    const promoCode = String(body.promoCode || '').trim().toUpperCase();
    const usePackageId = String(body.usePackageId || '').trim();

    const basePrice = seat.hourlyRate * durationHours;
    let discountAmount = 0;
    let totalPrice = 0;
    let isInstantPaid = false;
    let usedPackageName = '';

    if (paymentMethod === 'package' || usePackageId) {
      user.activePackages = user.activePackages || [];
      const pkgEntry = usePackageId
        ? user.activePackages.find(p => p.id === usePackageId)
        : user.activePackages.find(p => Number(p.remainingHours) >= durationHours);

      if (!pkgEntry || Number(pkgEntry.remainingHours) < durationHours) {
        return sendJson(res, 400, { error: 'Sisa jam paket aktif tidak mencukupi untuk durasi booking ini.' });
      }
      pkgEntry.remainingHours -= durationHours;
      usedPackageName = pkgEntry.packageName;
      if (pkgEntry.remainingHours <= 0) {
        user.activePackages = user.activePackages.filter(p => p.id !== pkgEntry.id);
      }
      paymentMethod = 'package';
      discountAmount = basePrice;
      totalPrice = 0;
      isInstantPaid = true;
    } else {
      let promoDisc = 0;
      if (promoCode) {
        const todayWib = getWibDateKey();
        const promo = db.promos.find(p => p.code.toUpperCase() === promoCode && p.active && (!p.validUntil || p.validUntil >= todayWib));
        if (promo) {
          promoDisc = Math.round(basePrice * (promo.discountPercent / 100));
        }
      }
      discountAmount = promoDisc;
      totalPrice = Math.max(0, basePrice - discountAmount + Number(db.settings.serviceFee || 0));

      if (paymentMethod === 'wallet') {
        if (user.walletBalance < totalPrice) {
          return sendJson(res, 400, { error: 'Saldo dp-Net Wallet tidak cukup. Silakan Top-Up atau gunakan QRIS/DANA.' });
        }
        user.walletBalance -= totalPrice;
        isInstantPaid = true;
      }
    }

    const bookingId = generateId('BKG');
    const startMs = playNow ? Date.now() : parseScheduledStartMs(date, startTime);
    const endMs = startMs + durationHours * 60 * 60 * 1000;

    const booking = {
      id: bookingId,
      userId: user.id,
      userName: user.fullName,
      seatId: seat.id,
      seatCode: seat.code,
      zone: seat.zone,
      game,
      date,
      startTime,
      durationHours,
      basePrice,
      discountAmount,
      totalPrice,
      paymentMethod,
      usedPackageName,
      paymentStatus: isInstantPaid ? 'Paid' : 'Pending',
      status: playNow ? 'Active' : 'Booked',
      createdAt: new Date().toISOString()
    };

    seat.status = playNow ? 'Occupied' : 'Booked';
    seat.currentUser = user.fullName;
    seat.currentGame = game;
    seat.startedAt = new Date(startMs).toISOString();
    seat.endsAt = new Date(endMs).toISOString();
    seat.totalMinutes = durationHours * 60;
    seat.autoActivateAtStart = !playNow;

    const tx = {
      id: generateId('TRX'),
      userId: user.id,
      userName: user.fullName,
      type: 'Booking Seat',
      referenceId: bookingId,
      description: usedPackageName
        ? `Booking ${seat.code} (${durationHours} jam, pakai ${usedPackageName}) - ${game}`
        : `Booking ${seat.code} (${durationHours} jam) - ${game}`,
      amount: totalPrice,
      paymentMethod,
      status: isInstantPaid ? 'Paid' : 'Pending',
      createdAt: new Date().toISOString()
    };

    db.bookings.unshift(booking);
    db.transactions.unshift(tx);
    if (isInstantPaid) applyPaidTransactionEffects(tx);
    saveDb();

    return sendJson(res, 201, { booking, transaction: tx, seat, user: sanitizeUser(user) });
  }

  // Cancel Booking
  const cancelMatch = pathname.match(/^\/api\/bookings\/([^/]+)\/cancel$/);
  if (cancelMatch && method === 'POST') {
    const bookingId = cancelMatch[1];
    const booking = db.bookings.find(b => b.id === bookingId);
    if (!booking) return sendJson(res, 404, { error: 'Booking tidak ditemukan.' });
    if (booking.userId !== user.id && user.role !== 'admin') {
      return sendJson(res, 403, { error: 'Akses ditolak.' });
    }
    if (booking.status === 'Cancelled' || booking.status === 'Completed') {
      return sendJson(res, 400, { error: 'Booking ini sudah tidak dapat dibatalkan.' });
    }
    booking.status = 'Cancelled';
    const seat = db.seats.find(s => s.id === booking.seatId);
    if (seat && seat.currentUser === booking.userName) {
      seat.status = 'Available';
      seat.currentUser = '';
      seat.currentGame = '';
      seat.startedAt = null;
      seat.endsAt = null;
      seat.totalMinutes = 0;
      seat.autoActivateAtStart = false;
    }
    const owner = db.users.find(u => u.id === booking.userId);
    if (owner && booking.paymentStatus === 'Paid') {
      if (['wallet', 'qris', 'dana'].includes(booking.paymentMethod) && Number(booking.totalPrice) > 0) {
        owner.walletBalance += Number(booking.totalPrice);
        booking.paymentStatus = 'Refunded';
        const linkedTx = db.transactions.find(t => t.referenceId === booking.id);
        if (linkedTx) linkedTx.status = 'Refunded';
      } else if (booking.paymentMethod === 'package') {
        owner.activePackages = owner.activePackages || [];
        owner.activePackages.unshift({
          id: generateId('APKG'),
          packageId: 'REFUND',
          packageName: booking.usedPackageName || 'Pengembalian Jam Paket',
          remainingHours: booking.durationHours,
          purchasedAt: new Date().toISOString(),
          expiresAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString()
        });
        booking.paymentStatus = 'Refunded';
      }
    }
    saveDb();
    return sendJson(res, 200, { booking, user: sanitizeUser(user) });
  }

  // Purchase Gaming Package (Exact package price, Rp 8.000 = Rp 8.000!)
  if (pathname === '/api/packages/purchase' && method === 'POST') {
    const body = await readBody(req);
    const pkg = db.packages.find(p => p.id === body.packageId);
    if (!pkg) return sendJson(res, 404, { error: 'Paket tidak ditemukan.' });
    const paymentMethod = String(body.paymentMethod || 'qris');
    const totalPrice = Number(pkg.price || 0);

    if (paymentMethod === 'wallet' && user.walletBalance < totalPrice) {
      return sendJson(res, 400, { error: 'Saldo dp-Net Wallet tidak cukup. Silakan Top-Up atau pilih QRIS/DANA.' });
    }
    const isInstantPaid = paymentMethod === 'wallet';
    if (isInstantPaid) user.walletBalance -= totalPrice;

    const tx = {
      id: generateId('TRX'),
      userId: user.id,
      userName: user.fullName,
      type: 'Paket Gaming',
      referenceId: pkg.id,
      description: `Pembelian ${pkg.name} (${pkg.durationHours} jam)`,
      amount: totalPrice,
      paymentMethod,
      status: isInstantPaid ? 'Paid' : 'Pending',
      meta: { packageId: pkg.id, packageName: pkg.name, durationHours: pkg.durationHours },
      createdAt: new Date().toISOString()
    };
    db.transactions.unshift(tx);
    if (isInstantPaid) applyPaidTransactionEffects(tx);
    saveDb();
    return sendJson(res, 201, { transaction: tx, user: sanitizeUser(user) });
  }

  // Create Food & Drink Order (Validates aggregated stock & decrements atomically!)
  if (pathname === '/api/orders' && method === 'POST') {
    const body = await readBody(req);
    const items = Array.isArray(body.items) ? body.items : [];
    if (items.length === 0) {
      return sendJson(res, 400, { error: 'Keranjang belanja masih kosong.' });
    }
    const seatCode = String(body.seatCode || '').trim();
    if (!seatCode) {
      return sendJson(res, 400, { error: 'Pilih nomor PC untuk pengantaran pesanan.' });
    }
    const paymentMethod = String(body.paymentMethod || 'qris');
    const notes = String(body.notes || '').trim();

    let totalPrice = 0;
    const mergedMap = new Map();
    for (const item of items) {
      const id = String(item.menuId || '');
      const qty = Math.max(1, Math.min(20, Number(item.qty || 1)));
      mergedMap.set(id, (mergedMap.get(id) || 0) + qty);
    }
    const normalizedItems = [];
    for (const [menuId, qty] of mergedMap.entries()) {
      const m = db.menu.find(x => x.id === menuId);
      if (!m || !m.available) {
        return sendJson(res, 400, { error: 'Salah satu item menu sudah tidak tersedia.' });
      }
      if (m.stock < qty) {
        return sendJson(res, 400, { error: `Stok ${m.name} tersisa ${m.stock} porsi. Kurangi jumlah pesanan.` });
      }
      totalPrice += m.price * qty;
      normalizedItems.push({ menuRef: m, menuId: m.id, name: m.name, qty, price: m.price });
    }
    if (normalizedItems.length === 0) {
      return sendJson(res, 400, { error: 'Item menu tidak ditemukan.' });
    }

    if (paymentMethod === 'wallet' && user.walletBalance < totalPrice) {
      return sendJson(res, 400, { error: 'Saldo dp-Net Wallet tidak mencukupi. Gunakan QRIS/DANA atau Top-Up saldo.' });
    }

    for (const entry of normalizedItems) {
      entry.menuRef.stock = Math.max(0, entry.menuRef.stock - entry.qty);
    }

    const isInstantPaid = paymentMethod === 'wallet';
    if (isInstantPaid) user.walletBalance -= totalPrice;

    const cleanItems = normalizedItems.map(({ menuId, name, qty, price }) => ({ menuId, name, qty, price }));
    const orderId = generateId('ORD');
    const order = {
      id: orderId,
      userId: user.id,
      userName: user.fullName,
      seatCode,
      items: cleanItems,
      notes,
      totalPrice,
      paymentMethod,
      paymentStatus: isInstantPaid ? 'Paid' : 'Pending',
      status: 'Pending',
      createdAt: new Date().toISOString()
    };
    const tx = {
      id: generateId('TRX'),
      userId: user.id,
      userName: user.fullName,
      type: 'Order Kantin',
      referenceId: orderId,
      description: `${cleanItems.map(i => `${i.name} x${i.qty}`).join(', ')} -> ${seatCode}`,
      amount: totalPrice,
      paymentMethod,
      status: isInstantPaid ? 'Paid' : 'Pending',
      createdAt: new Date().toISOString()
    };

    db.orders.unshift(order);
    db.transactions.unshift(tx);
    if (isInstantPaid) applyPaidTransactionEffects(tx);
    saveDb();
    return sendJson(res, 201, { order, transaction: tx, user: sanitizeUser(user) });
  }

  // Top-up Wallet
  if (pathname === '/api/wallet/topup' && method === 'POST') {
    const body = await readBody(req);
    const amount = Number(body.amount || 0);
    if (amount < 10000 || amount > 5000000) {
      return sendJson(res, 400, { error: 'Nominal top-up antara Rp 10.000 sampai Rp 5.000.000.' });
    }
    const paymentMethod = String(body.paymentMethod || 'qris');
    const tx = {
      id: generateId('TRX'),
      userId: user.id,
      userName: user.fullName,
      type: 'Top-Up Wallet',
      referenceId: generateId('TOP'),
      description: `Top-Up Saldo dp-Net Wallet (${paymentMethod.toUpperCase()})`,
      amount,
      paymentMethod,
      status: 'Pending',
      createdAt: new Date().toISOString()
    };
    db.transactions.unshift(tx);
    saveDb();
    return sendJson(res, 201, { transaction: tx, user: sanitizeUser(user) });
  }

  // Customer Submits Payment Proof (SECURE: only Admin can mark Paid!)
  const proofTxMatch = pathname.match(/^\/api\/transactions\/([^/]+)\/submit-proof$/);
  if (proofTxMatch && method === 'POST') {
    const txId = proofTxMatch[1];
    const tx = db.transactions.find(t => t.id === txId);
    if (!tx) return sendJson(res, 404, { error: 'Transaksi tidak ditemukan.' });
    if (tx.userId !== user.id) return sendJson(res, 403, { error: 'Akses ditolak.' });
    if (tx.status === 'Paid') return sendJson(res, 200, { transaction: tx, user: sanitizeUser(user) });

    const body = await readBody(req);
    tx.status = 'Waiting Verification';
    tx.proofNote = String(body.proofNote || 'Member menyatakan sudah transfer via QRIS/DANA').trim();
    tx.proofSubmittedAt = new Date().toISOString();
    saveDb();
    return sendJson(res, 200, {
      transaction: tx,
      message: 'Konfirmasi bayar terkirim. Admin dp-Net akan memverifikasi mutasi DANA/QRIS Anda.'
    });
  }

  // ================= ADMIN ROUTES =================
  if (pathname.startsWith('/api/admin/')) {
    if (user.role !== 'admin') {
      return sendJson(res, 403, { error: 'Khusus akun Admin dp-Net.' });
    }

    if (pathname === '/api/admin/seats' && method === 'POST') {
      const b = await readBody(req);
      const seat = {
        id: generateId('SEAT'),
        code: String(b.code || `PC-${db.seats.length + 1}`).toUpperCase(),
        zone: String(b.zone || 'Reguler'),
        specs: String(b.specs || 'Intel i5, RTX 3060, 16GB RAM, 165Hz'),
        hourlyRate: Number(b.hourlyRate || 8000),
        status: String(b.status || 'Available'),
        currentUser: String(b.currentUser || ''),
        currentGame: String(b.currentGame || ''),
        startedAt: null,
        endsAt: null,
        totalMinutes: 0
      };
      if ((seat.status === 'Occupied' || seat.status === 'Booked') && Number(b.durationMinutes) > 0) {
        const mins = Number(b.durationMinutes);
        seat.startedAt = new Date().toISOString();
        seat.endsAt = new Date(Date.now() + mins * 60 * 1000).toISOString();
        seat.totalMinutes = mins;
      }
      db.seats.push(seat);
      saveDb();
      return sendJson(res, 201, { seat });
    }

    const adminSeatMatch = pathname.match(/^\/api\/admin\/seats\/([^/]+)$/);
    if (adminSeatMatch) {
      const idx = db.seats.findIndex(s => s.id === adminSeatMatch[1]);
      if (idx === -1) return sendJson(res, 404, { error: 'PC tidak ditemukan.' });
      if (method === 'PUT') {
        const b = await readBody(req);
        const s = db.seats[idx];
        if (b.code !== undefined) s.code = String(b.code).toUpperCase();
        if (b.zone !== undefined) s.zone = String(b.zone);
        if (b.specs !== undefined) s.specs = String(b.specs);
        if (b.hourlyRate !== undefined) s.hourlyRate = Number(b.hourlyRate);
        if (b.status !== undefined) s.status = String(b.status);
        if (s.status === 'Available' || s.status === 'Maintenance') {
          s.currentUser = '';
          s.currentGame = '';
          s.startedAt = null;
          s.endsAt = null;
          s.totalMinutes = 0;
          s.autoActivateAtStart = false;
        } else {
          if (b.currentUser !== undefined) s.currentUser = String(b.currentUser);
          if (b.currentGame !== undefined) s.currentGame = String(b.currentGame);
          if (Number(b.durationMinutes) > 0) {
            const mins = Number(b.durationMinutes);
            s.startedAt = new Date().toISOString();
            s.endsAt = new Date(Date.now() + mins * 60 * 1000).toISOString();
            s.totalMinutes = mins;
          }
        }
        saveDb();
        return sendJson(res, 200, { seat: s });
      }
      if (method === 'DELETE') {
        db.seats.splice(idx, 1);
        saveDb();
        return sendJson(res, 200, { ok: true });
      }
    }

    const adminBookingMatch = pathname.match(/^\/api\/admin\/bookings\/([^/]+)$/);
    if (adminBookingMatch) {
      const idx = db.bookings.findIndex(x => x.id === adminBookingMatch[1]);
      if (idx === -1) return sendJson(res, 404, { error: 'Booking tidak ditemukan.' });
      if (method === 'PUT') {
        const b = await readBody(req);
        const target = db.bookings[idx];
        if (b.status) target.status = String(b.status);
        if (b.paymentStatus) target.paymentStatus = String(b.paymentStatus);
        const seat = db.seats.find(s => s.id === target.seatId);
        if (seat) {
          if (target.status === 'Active') {
            seat.status = 'Occupied';
            seat.currentUser = target.userName;
            seat.currentGame = target.game;
          } else if (target.status === 'Completed' || target.status === 'Cancelled') {
            seat.status = 'Available';
            seat.currentUser = '';
            seat.currentGame = '';
            seat.startedAt = null;
            seat.endsAt = null;
            seat.totalMinutes = 0;
            seat.autoActivateAtStart = false;
          }
        }
        saveDb();
        return sendJson(res, 200, { booking: target });
      }
      if (method === 'DELETE') {
        const removed = db.bookings[idx];
        if (removed && (removed.status === 'Booked' || removed.status === 'Active')) {
          const seat = db.seats.find(s => s.id === removed.seatId);
          if (seat && seat.currentUser === removed.userName) {
            seat.status = 'Available';
            seat.currentUser = '';
            seat.currentGame = '';
            seat.startedAt = null;
            seat.endsAt = null;
            seat.totalMinutes = 0;
            seat.autoActivateAtStart = false;
          }
        }
        db.bookings.splice(idx, 1);
        saveDb();
        return sendJson(res, 200, { ok: true });
      }
    }

    if (pathname === '/api/admin/packages' && method === 'POST') {
      const b = await readBody(req);
      const pkg = {
        id: generateId('PKG'),
        name: String(b.name || 'Paket Baru'),
        category: String(b.category || 'Gaming'),
        durationHours: Number(b.durationHours || 2),
        price: Number(b.price || 15000),
        discountPercent: Number(b.discountPercent || 0),
        promoLabel: String(b.promoLabel || ''),
        description: String(b.description || ''),
        featured: Boolean(b.featured)
      };
      db.packages.push(pkg);
      saveDb();
      return sendJson(res, 201, { package: pkg });
    }
    const adminPkgMatch = pathname.match(/^\/api\/admin\/packages\/([^/]+)$/);
    if (adminPkgMatch) {
      const idx = db.packages.findIndex(p => p.id === adminPkgMatch[1]);
      if (idx === -1) return sendJson(res, 404, { error: 'Paket tidak ditemukan.' });
      if (method === 'PUT') {
        const b = await readBody(req);
        Object.assign(db.packages[idx], {
          name: b.name !== undefined ? String(b.name) : db.packages[idx].name,
          category: b.category !== undefined ? String(b.category) : db.packages[idx].category,
          durationHours: b.durationHours !== undefined ? Number(b.durationHours) : db.packages[idx].durationHours,
          price: b.price !== undefined ? Number(b.price) : db.packages[idx].price,
          discountPercent: b.discountPercent !== undefined ? Number(b.discountPercent) : db.packages[idx].discountPercent,
          promoLabel: b.promoLabel !== undefined ? String(b.promoLabel) : db.packages[idx].promoLabel,
          description: b.description !== undefined ? String(b.description) : db.packages[idx].description
        });
        saveDb();
        return sendJson(res, 200, { package: db.packages[idx] });
      }
      if (method === 'DELETE') {
        db.packages.splice(idx, 1);
        saveDb();
        return sendJson(res, 200, { ok: true });
      }
    }

    if (pathname === '/api/admin/menu' && method === 'POST') {
      const b = await readBody(req);
      const item = {
        id: generateId('MNU'),
        name: String(b.name || 'Menu Baru'),
        category: String(b.category || 'Makanan'),
        price: Number(b.price || 10000),
        image: String(b.image || 'images/foto-menu-mie-goreng.jpg'),
        description: String(b.description || ''),
        stock: Number(b.stock || 20),
        available: b.available !== false
      };
      db.menu.push(item);
      saveDb();
      return sendJson(res, 201, { item });
    }
    const adminMenuMatch = pathname.match(/^\/api\/admin\/menu\/([^/]+)$/);
    if (adminMenuMatch) {
      const idx = db.menu.findIndex(m => m.id === adminMenuMatch[1]);
      if (idx === -1) return sendJson(res, 404, { error: 'Menu tidak ditemukan.' });
      if (method === 'PUT') {
        const b = await readBody(req);
        Object.assign(db.menu[idx], {
          name: b.name !== undefined ? String(b.name) : db.menu[idx].name,
          category: b.category !== undefined ? String(b.category) : db.menu[idx].category,
          price: b.price !== undefined ? Number(b.price) : db.menu[idx].price,
          image: b.image !== undefined ? String(b.image) : db.menu[idx].image,
          description: b.description !== undefined ? String(b.description) : db.menu[idx].description,
          stock: b.stock !== undefined ? Number(b.stock) : db.menu[idx].stock,
          available: b.available !== undefined ? Boolean(b.available) : db.menu[idx].available
        });
        saveDb();
        return sendJson(res, 200, { item: db.menu[idx] });
      }
      if (method === 'DELETE') {
        db.menu.splice(idx, 1);
        saveDb();
        return sendJson(res, 200, { ok: true });
      }
    }

    const adminOrderMatch = pathname.match(/^\/api\/admin\/orders\/([^/]+)$/);
    if (adminOrderMatch && method === 'PUT') {
      const order = db.orders.find(o => o.id === adminOrderMatch[1]);
      if (!order) return sendJson(res, 404, { error: 'Pesanan tidak ditemukan.' });
      const b = await readBody(req);
      if (b.status) order.status = String(b.status);
      if (b.paymentStatus) order.paymentStatus = String(b.paymentStatus);
      saveDb();
      return sendJson(res, 200, { order });
    }

    const adminUserMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)$/);
    if (adminUserMatch) {
      const idx = db.users.findIndex(u => u.id === adminUserMatch[1]);
      if (idx === -1) return sendJson(res, 404, { error: 'Akun tidak ditemukan.' });
      if (method === 'PUT') {
        const b = await readBody(req);
        const u = db.users[idx];
        if (b.points !== undefined) u.points = Math.max(0, Number(b.points));
        if (b.walletBalance !== undefined) u.walletBalance = Math.max(0, Number(b.walletBalance));
        if (b.role !== undefined && u.id !== user.id) u.role = String(b.role);
        if (b.status !== undefined && u.id !== user.id) u.status = String(b.status);
        if (b.resetPassword && String(b.resetPassword).length >= 6) {
          u.passwordHash = hashPassword(String(b.resetPassword));
          (db.resetRequests || []).forEach(r => { if (r.userId === u.id) r.status = 'Resolved'; });
        }
        saveDb();
        return sendJson(res, 200, { user: sanitizeUser(u) });
      }
      if (method === 'DELETE') {
        if (db.users[idx].id === user.id) {
          return sendJson(res, 400, { error: 'Tidak dapat menghapus akun admin yang sedang login.' });
        }
        db.users.splice(idx, 1);
        saveDb();
        return sendJson(res, 200, { ok: true });
      }
    }

    if (pathname === '/api/admin/promos' && method === 'POST') {
      const b = await readBody(req);
      const promo = {
        id: generateId('PRM'),
        code: String(b.code || 'PROMO').toUpperCase(),
        title: String(b.title || 'Promo Baru'),
        description: String(b.description || ''),
        discountPercent: Math.max(1, Math.min(90, Number(b.discountPercent || 10))),
        active: b.active !== false,
        validUntil: String(b.validUntil || '2026-12-31')
      };
      db.promos.unshift(promo);
      saveDb();
      return sendJson(res, 201, { promo });
    }
    const adminPromoMatch = pathname.match(/^\/api\/admin\/promos\/([^/]+)$/);
    if (adminPromoMatch) {
      const idx = db.promos.findIndex(p => p.id === adminPromoMatch[1]);
      if (idx === -1) return sendJson(res, 404, { error: 'Promo tidak ditemukan.' });
      if (method === 'PUT') {
        const b = await readBody(req);
        Object.assign(db.promos[idx], {
          code: b.code !== undefined ? String(b.code).toUpperCase() : db.promos[idx].code,
          title: b.title !== undefined ? String(b.title) : db.promos[idx].title,
          description: b.description !== undefined ? String(b.description) : db.promos[idx].description,
          discountPercent: b.discountPercent !== undefined ? Number(b.discountPercent) : db.promos[idx].discountPercent,
          active: b.active !== undefined ? Boolean(b.active) : db.promos[idx].active,
          validUntil: b.validUntil !== undefined ? String(b.validUntil) : db.promos[idx].validUntil
        });
        saveDb();
        return sendJson(res, 200, { promo: db.promos[idx] });
      }
      if (method === 'DELETE') {
        db.promos.splice(idx, 1);
        saveDb();
        return sendJson(res, 200, { ok: true });
      }
    }

    const adminTxMatch = pathname.match(/^\/api\/admin\/transactions\/([^/]+)$/);
    if (adminTxMatch && method === 'PUT') {
      const tx = db.transactions.find(t => t.id === adminTxMatch[1]);
      if (!tx) return sendJson(res, 404, { error: 'Transaksi tidak ditemukan.' });
      const b = await readBody(req);
      if (b.status) tx.status = String(b.status);
      if (tx.status === 'Paid') {
        tx.paidAt = new Date().toISOString();
        tx.verifiedBy = user.username;
        applyPaidTransactionEffects(tx);
      } else if (tx.status === 'Rejected') {
        tx.rejectedAt = new Date().toISOString();
        tx.verifiedBy = user.username;
        if (tx.type === 'Booking Seat') {
          const booking = db.bookings.find(x => x.id === tx.referenceId);
          if (booking && booking.status !== 'Completed') {
            booking.paymentStatus = 'Rejected';
            booking.status = 'Cancelled';
            const seat = db.seats.find(s => s.id === booking.seatId);
            if (seat && seat.currentUser === booking.userName) {
              seat.status = 'Available';
              seat.currentUser = '';
              seat.currentGame = '';
              seat.startedAt = null;
              seat.endsAt = null;
              seat.totalMinutes = 0;
              seat.autoActivateAtStart = false;
            }
          }
        } else if (tx.type === 'Order Kantin') {
          const order = db.orders.find(x => x.id === tx.referenceId);
          if (order) {
            order.paymentStatus = 'Rejected';
            order.status = 'Dibatalkan';
            if (!order.stockRestored && Array.isArray(order.items)) {
              for (const it of order.items) {
                const m = db.menu.find(x => x.id === it.menuId);
                if (m) m.stock = Number(m.stock || 0) + Number(it.qty || 0);
              }
              order.stockRestored = true;
            }
          }
        }
      }
      saveDb();
      return sendJson(res, 200, { transaction: tx });
    }

    if (pathname === '/api/admin/settings' && method === 'PUT') {
      const b = await readBody(req);
      const allowed = [
        'siteName', 'tagline', 'operatingHours', 'address', 'phone', 'whatsapp',
        'whatsappMessage', 'danaNumber', 'danaName', 'qrisImageUrl',
        'instagramUrl', 'instagramHandle', 'tiktokUrl', 'tiktokHandle',
        'mapsUrl', 'hourlyRateRegular', 'hourlyRateVip', 'serviceFee', 'cancelPolicyNote'
      ];
      for (const key of allowed) {
        if (b[key] !== undefined) {
          db.settings[key] = typeof db.settings[key] === 'number' ? Number(b[key]) : String(b[key]);
        }
      }
      saveDb();
      return sendJson(res, 200, { settings: db.settings });
    }

    if (pathname === '/api/admin/reports/csv' && method === 'GET') {
      const rawDate = parsedUrl ? String(parsedUrl.searchParams.get('date') || '').trim() : '';
      const isDateFiltered = /^\d{4}-\d{2}-\d{2}$/.test(rawDate);
      const filteredTx = isDateFiltered
        ? db.transactions.filter(t => getRecordWibDate(t) === rawDate)
        : db.transactions;
      const totalPaid = filteredTx
        .filter(t => t.status === 'Paid')
        .reduce((sum, t) => sum + Number(t.amount || 0), 0);

      const header = '\uFEFFID Transaksi,Waktu (WIB),Pelanggan,Jenis,Keterangan,Metode,Status,Nominal\n';
      const rows = filteredTx.map(t => [
        t.id,
        `"${formatWibDateTime(t.createdAt)}"`,
        `"${String(t.userName || '').replace(/"/g, '""')}"`,
        `"${String(t.type || '').replace(/"/g, '""')}"`,
        `"${String(t.description || '').replace(/"/g, '""')}"`,
        t.paymentMethod,
        t.status,
        t.amount
      ].join(',')).join('\n');
      const footer = `\nTOTAL PENDAPATAN LUNAS,,,,,,,${totalPaid}\n`;
      const filename = isDateFiltered ? `laporan-dp-net-${rawDate}.csv` : 'laporan-dp-net-semua.csv';

      res.writeHead(200, Object.assign({
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`
      }, SECURITY_HEADERS));
      return res.end(header + rows + footer);
    }
  }

  return sendJson(res, 404, { error: 'Endpoint API tidak ditemukan.' });
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

function serveStatic(req, res, pathname) {
  let reqPath = pathname === '/' ? '/struktur-dasar-halaman-utama.html' : (pathname === '/admin' || pathname === '/admin/') ? '/struktur-dasar-admin-panel.html' : pathname;
  reqPath = decodeURIComponent(reqPath);
  const safePath = path.normalize(reqPath).replace(/^(\.\.[\/\\])+/, '');
  const fullPath = path.join(PUBLIC_DIR, safePath);

  if (!fullPath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403, SECURITY_HEADERS);
    return res.end('Forbidden');
  }

  fs.stat(fullPath, (err, stats) => {
    if (err || !stats.isFile()) {
      const extMissing = path.extname(safePath).toLowerCase();
      if (extMissing && extMissing !== '.html') {
        res.writeHead(404, SECURITY_HEADERS);
        return res.end('Not Found');
      }
      const indexFile = path.join(PUBLIC_DIR, 'struktur-dasar-halaman-utama.html');
      fs.readFile(indexFile, (e2, content) => {
        if (e2) {
          res.writeHead(404, SECURITY_HEADERS);
          return res.end('Not Found');
        }
        res.writeHead(200, Object.assign({ 'Content-Type': 'text/html; charset=utf-8' }, SECURITY_HEADERS));
        res.end(content);
      });
      return;
    }
    const ext = path.extname(fullPath).toLowerCase();
    res.writeHead(200, Object.assign({
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache'
    }, SECURITY_HEADERS));
    fs.createReadStream(fullPath).pipe(res);
  });
}

loadDb();
loadSessions();

async function requestHandler(req, res) {
  const parsed = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = parsed.pathname || '/';
  try {
    if (pathname === '/health' && req.method === 'GET') {
      return sendJson(res, 200, {
        status: 'ok',
        brand: 'dp-Net',
        serverDateWib: getWibDateKey(),
        uptimeSec: Math.round(process.uptime()),
        timestamp: new Date().toISOString()
      });
    }
    if (pathname.startsWith('/api/')) {
      await handleApi(req, res, pathname, parsed);
    } else {
      serveStatic(req, res, pathname);
    }
  } catch (err) {
    console.error('[dp-Net Error]', err);
    sendJson(res, 500, { error: err.message || 'Terjadi kesalahan pada server.' });
  }
}

function getLocalLanIp() {
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) return net.address;
    }
  }
  return null;
}

if (require.main === module) {
  const server = http.createServer(requestHandler);
  server.listen(PORT, HOST, () => {
    const lanIp = getLocalLanIp();
    console.log('dp-Net (Warnet Denis Putra) Server aktif:');
    console.log(`  PC Web     : http://localhost:${PORT}`);
    console.log(`  Admin Web  : http://localhost:${PORT}/admin`);
    console.log(`  Health     : http://localhost:${PORT}/health`);
    if (lanIp) {
      console.log(`  Mobile Web : http://${lanIp}:${PORT} (buka di HP pada Wi-Fi yang sama)`);
    }
  });
}

module.exports = requestHandler;
