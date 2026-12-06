# dp-Net (Warnet Denis Putra)

Aplikasi web fullstack manajemen operasional warnet & pemesanan pelanggan (booking PC real-time, paket durasi, kantin antar ke meja, dompet member, QRIS/DANA, dan panel admin dengan rekap harian otomatis per 00:00 WIB).

## Struktur Folder

```text
Warnet dp-Net/
├── api/
│   └── index.js                          # Entrypoint serverless (Vercel)
├── data/
│   ├── database-warnet.json              # Database lokal aplikasi
│   └── sesi-login-pengguna.json          # Sesi login (diabaikan oleh git)
├── public/
│   ├── css/
│   │   └── tampilan-desain-frontend.css  # Stylesheet utama & admin panel
│   ├── images/
│   │   ├── foto-interior-warnet.jpg      # Foto interior hero & latar
│   │   ├── foto-menu-*.jpg               # Foto katalog menu kantin
│   │   └── logo-warnet-dpnet.png         # Logo dp-Net
│   ├── js/
│   │   ├── generator-kode-qris.js        # Generator fallback SVG QRIS
│   │   ├── logika-interaksi-pelanggan.js # Logika halaman publik & member
│   │   ├── logika-operasional-admin.js   # Logika panel admin & rekap harian
│   │   └── penghubung-frontend-ke-server.js # Klien HTTP API
│   ├── struktur-dasar-admin-panel.html   # Halaman Panel Admin (/admin)
│   └── struktur-dasar-halaman-utama.html # Halaman Publik & Member (/)
├── jalankan-server-web.bat               # Launcher cepat Windows
├── package.json
├── server-backend-utama.js               # Server HTTP & REST API (Node.js)
└── vercel.json                           # Konfigurasi routing deployment
```

## Menjalankan Secara Lokal

1. Pastikan Node.js `>= 18` sudah terpasang.
2. Jalankan salah satu perintah:
   - Klik dua kali `jalankan-server-web.bat`, atau
   - Jalankan di terminal:
     ```bash
     npm start
     ```
3. Akses di browser:
   - Web Pelanggan: `http://localhost:3000`
   - Panel Admin: `http://localhost:3000/admin`
   - Health Check: `http://localhost:3000/health`
