# MMORPG Web 2.5D (Isometrik)

Game MMORPG online berbasis browser. Server Node.js + WebSocket, database MySQL/MariaDB.

## Fitur
- 4 class: Warrior, Mage, Archer, Priest
- PvE (monster) dan boss raid dengan respawn otomatis
- PvP dan sistem PK (karma, nama merah, penalti gold)
- Trade item dan gold antar player (dengan log audit)
- Guild (buat, undang, kick, atur rank)
- Chat: global, lokal, guild, private
- Inventori, equipment, toko NPC, stat point
- Aset gambar dan suara (efek + musik latar) dibuat otomatis lewat generator

## Struktur
```
database/database.sql   skema + data awal (import ke MySQL)
server/                 server game (Node.js)
public/                 klien web (HTML/JS/CSS + aset)
tools/                  generator aset gambar & suara
package.json
```

## 1. Siapkan database (cPanel)
1. cPanel > **MySQL Databases**: buat database dan user, lalu beri user itu **ALL PRIVILEGES** pada database.
2. cPanel > **phpMyAdmin** > pilih database > tab **Import** > pilih `database/database.sql` > **Go**.
3. Catat nama database, user, dan password. Di cPanel biasanya berawalan `namauser_`.

## 2. Jalankan di cPanel (Setup Node.js App)
1. Upload dan ekstrak zip ke folder, misalnya `mmorpg_web`.
2. cPanel > **Setup Node.js App** > **Create Application**:
   - Node.js version: 18 atau lebih baru
   - Application root: `mmorpg_web`
   - Startup file: `server/index.js`
3. Tambahkan environment variable:
   - `DB_HOST` (biasanya `localhost`)
   - `DB_USER`
   - `DB_PASS`
   - `DB_NAME`
   - `SESSION_SECRET` (isi teks acak panjang)
4. Klik **Run NPM Install**, lalu **Restart**.
5. Buka domain aplikasi Anda.

Catatan: game memakai WebSocket. Sebagian hosting bersama tidak meneruskan WebSocket lewat proxy Node.js. Jika koneksi selalu terputus, gunakan VPS (langkah 3).

## 3. Jalankan di VPS (disarankan)
```bash
# Node.js 18+ dan MySQL/MariaDB harus terpasang
mysql -u USER -p NAMA_DB < database/database.sql
npm install --omit=dev

export DB_HOST=localhost DB_USER=USER DB_PASS=PASSWORD DB_NAME=NAMA_DB
export SESSION_SECRET=teks-acak-panjang
export PORT=3000

npm install -g pm2
pm2 start server/index.js --name mmorpg
pm2 save && pm2 startup
```

Contoh konfigurasi Nginx (HTTPS + WebSocket):
```nginx
location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_read_timeout 86400;
}
```
Klien otomatis memakai `wss://` saat halaman dibuka lewat HTTPS.

## Menjalankan lokal
```bash
npm install
npm run build   # buat ulang aset gambar & suara (opsional, sudah disertakan)
npm start       # http://localhost:3000
```

## Pengaturan game
Semua angka (tick rate, harga guild, batas inventori, respawn boss, ambang PK, dll.) ada di `server/config.js`.

## Pemeriksaan
- `GET /health` mengembalikan `ok` jika server hidup.
- Jika server gagal start dengan pesan database, periksa kredensial dan pastikan `database.sql` sudah diimport.

## Keamanan sebelum rilis
- Ganti `SESSION_SECRET` dan password database default.
- Gunakan HTTPS.
- Untuk menjadikan akun admin/ban, ubah kolom `is_admin` / `banned` di tabel `accounts`.
