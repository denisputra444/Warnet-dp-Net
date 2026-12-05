# dp-Net (Warnet Denis Putra) - Panduan & Struktur File Web

Aplikasi web layanan warnet dan gaming center modern berbasis Node.js (tanpa database eksternal) dengan halaman pelanggan, pembayaran QRIS All Payment & DANA, kantin online, dan portal Admin Panel.

## Cara Menjalankan Website
1. Pastikan **Node.js** sudah terpasang di komputer.
2. Pilih salah satu cara:
   - Klik ganda file `jalankan-server-web.bat`, **atau**
   - Jalankan di terminal dari folder ini:
     ```powershell
     npm start
     ```
     (atau `node server-backend-utama.js`)
3. Buka di browser:
   - **Web Pelanggan:** `http://localhost:3000`
   - **Portal Admin:** `http://localhost:3000/admin`

## Penjelasan Fungsi Setiap File (Untuk Orang Awam)

### File Utama (Backend & Jalankan Server)
- `server-backend-utama.js` : Mesin utama server (backend) yang mengatur login, booking PC, stok kantin, transaksi, keamanan, dan menyimpan data.
- `jalankan-server-web.bat` : Tombol pintas Windows (klik 2x) untuk langsung menyalakan server web.
- `package.json` : File pengaturan proyek Node.js agar perintah `npm start` tahu file server mana yang harus dijalankan.
- `.gitignore` : Daftar file sementara yang tidak ikut diunggah jika proyek disimpan ke Git.
- `panduan-dan-struktur-web.md` : File panduan yang sedang Anda baca ini.

### Folder `data/` (Penyimpanan Data)
- `data/database-warnet.json` : Tempat menyimpan seluruh data warnet (daftar PC, akun member, paket, menu kantin, riwayat transaksi, dan gambar QRIS).
- `data/sesi-login-pengguna.json` : Menyimpan sesi login member dan admin agar tidak otomatis keluar saat server dinyalakan ulang.

### Folder `public/` (Frontend / Tampilan yang Dilihat Pengunjung)
- `public/struktur-dasar-halaman-utama.html` : Kerangka dasar (HTML) halaman utama untuk pelanggan warnet.
- `public/struktur-dasar-admin-panel.html` : Kerangka dasar (HTML) halaman kasir/admin (`/admin`).
- `public/css/tampilan-desain-frontend.css` : Pengatur desain visual (warna navy gelap & putih, tata letak, responsif HP, dan animasi pop-up).
- `public/js/logika-interaksi-pelanggan.js` : Otak interaksi halaman pelanggan (klik booking PC, pilih menu, keranjang, pop-up pembayaran QRIS, dashboard member).
- `public/js/logika-operasional-admin.js` : Otak interaksi halaman admin (pantau kursi, bunyi notifikasi kasir, verifikasi lunas, grafik & laporan).
- `public/js/penghubung-frontend-ke-server.js` : Jembatan komunikasi (API) yang mengirim dan mengambil data antara browser dan `server-backend-utama.js`.
- `public/js/generator-kode-qris.js` : Pembuat tampilan kode QR pembayaran cadangan jika gambar QRIS belum diunggah.

### Folder `public/images/` (Aset Gambar & Logo)
- `logo-warnet-dpnet.png` : Logo resmi dp-Net.
- `foto-interior-warnet.jpg` : Foto ruang warnet untuk hero dan latar belakang transparan.
- `foto-menu-*.jpg` : Foto makanan, minuman, snack, dan paket combo untuk menu kantin online.
