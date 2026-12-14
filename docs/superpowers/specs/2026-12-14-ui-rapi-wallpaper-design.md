# UI rapi + wallpaper & glass (web owner) — desain

Disetujui user 2026-12-14 ("gua ikut saran dari lu, gas").

## Maksud

Fitur web owner sudah lengkap, tapi semuanya tampil bersamaan dengan bobot yang sama, jadi owner baru tidak tahu harus mulai dari mana. Tujuannya: owner melihat satu halaman lalu langsung paham alurnya ("oh ini buat ini"), tanpa diajari. Patokan rasa: NEXUS (github.com/beliviu/Nexus_App), yang lega, tenang, dan ringan dilihat.

## Tujuan

- Setiap halaman owner punya urutan yang sama, jadi sekali paham satu halaman, owner paham semuanya.
- Menu owner lebih sedikit dan bernama jelas.
- Dashboard hanya menjawab: hari ini dapat berapa, apa yang perlu diurus, dan trennya.
- Pengaturan sederhana di permukaan, tetapi semua fitur tetap ada.
- Latar bisa diatur ala NEXUS: otomatis, satu warna, gradasi, atau gambar sendiri, ditambah mode glass.

## Bukan tujuan

- Tidak ada fitur atau logika bisnis yang dihapus atau diubah.
- Web staff (papan pesanan, kasir) tidak dirombak. Staff hanya ikut wallpaper kafe, dan defaultnya solid.
- platform-admin tidak disentuh, kecuali `shared/ui` yang dipakai bersama tetap harus lulus build di sana.
- Wallpaper video/GIF ala NEXUS tidak dibuat.
- Aplikasi HP pelanggan tidak disentuh.

## Anti-tujuan (gagal walau jalan)

- Ada fitur yang tadinya bisa diakses jadi hilang atau tidak bisa ditemukan.
- Teks di atas wallpaper atau glass jadi sulit dibaca. Kontras teks harus tetap ≥ 4,5:1.
- Halaman kasir atau pesanan jadi lebih lambat atau lebih ramai.
- Ada warna hex di komponen (aturan DESIGN.md tetap berlaku).

## Batasan

- Database hanya-baca. SQL baru ditulis di `supabase/usulan/24-tampilan-latar.sql` dan `USULAN-DATABASE.md`, lalu user yang menjalankan. UI harus punya fallback (latar Otomatis) sampai SQL dijalankan, dideteksi lewat `detectDbFeatures`.
- Tidak commit atau push sampai user bilang.
- Ada kerja lain yang belum di-commit di Pengaturan: tab "App pelanggan" (`AppCustomerSettings.jsx`, `SettingsLayout.jsx`). Kerja itu dipertahankan dan dimasukkan ke struktur baru, bukan ditimpa.
- Pakai `shared/ui` dan token yang sudah ada (DESIGN.md). Semua animasi baru menghormati `data-motion` dan `prefers-reduced-motion`.

## Pendekatan yang dipertimbangkan

**Pengaturan:**
1. **Daftar ringkas + panel detail (dipilih).** Kiri ada 5 bagian dan kotak cari. Kanan berisi baris yang menampilkan nilai saat ini; form baru terbuka saat baris diklik. Paling sederhana di permukaan, semua fitur tetap terjangkau, dan pola yang sama dipakai iOS/Android sehingga familiar.
2. Kotak-kotak menu (grid kartu). Cantik, tapi menambah satu klik dan tetap tidak menunjukkan nilai saat ini.
3. Satu halaman panjang bersection. Tidak ada tab, tetapi tetap terasa menumpuk, jadi bertentangan dengan tujuan.

**Wallpaper:**
1. **Per kafe (dipilih).** Owner memasang sekali dan semua perangkat ikut, karena wallpaper bagian dari brand. Butuh SQL 24.
2. Per perangkat (localStorage). Tanpa SQL, tetapi tiap perangkat berbeda dan staff tidak ikut.

## Desain

### 1. Pola halaman (semua halaman owner)

Urutan tetap: **judul + satu tombol utama → paling banyak 4 angka ringkas → isi utama → sisanya di tab atau lipatan ("Lihat lainnya").**

- `PageHeader` hanya membawa satu aksi utama; aksi lain masuk menu "⋯".
- Kartu angka memakai satu grid bersama. Perbaiki bug `.dash-stats` yang aturannya hilang di commit d2eebe3 dan dipakai 13 halaman: jadikan grid KPI bersama, maksimal 4 kolom, 2 kolom di HP.
- Lebih banyak ruang kosong antar-blok, judul kartu tanpa ikon, dan deskripsi kartu maksimal satu baris.

### 2. Menu owner: 21 item → 6 grup + bawah

| Grup | Isi |
|---|---|
| Beranda | Dashboard |
| Penjualan | Transaksi, Kasir & refund |
| Menu | Produk, Kategori, Resep & HPP |
| Stok | Stok bahan, Pembelian, Supplier |
| Keuangan | Ringkasan keuangan, Beban |
| Pelanggan | Loyalti & voucher, Banner promosi, Ulasan, Pesan pelanggan (dulu "Bantuan") |

Bagian bawah sidebar berisi **Lanjutan** (Advisor bisnis, Prediksi penjualan, Analitik pelanggan, dalam satu grup yang terlipat), **Tim**, **Pengaturan**, dan **Bantuan Dailybrew**. Semua route tetap sama; yang berubah hanya `config/ownerNavigation.js` dan labelnya. Istilah teknis (HPP, stok opname, jurnal) tetap dipakai, tetapi diberi deskripsi satu baris di header halamannya.

### 3. Dashboard owner

Urutan: sapaan + rentang tanggal → **Perlu diurus** (paling banyak 3 item, sisanya "Lihat semua (n)" yang membuka daftar lengkap) → 4 KPI → **satu** grafik tren. Kartu setup tampil hanya selama setup belum selesai, dalam bentuk ringkas satu baris. Metode pembayaran, jam ramai, produk populer, dan transaksi terbaru dipindah ke bawah dalam lipatan "Detail lainnya" (tertutup secara default; status buka/tutup diingat per perangkat).

### 4. Pengaturan: 10 tab → 5 bagian

```
┌ Pengaturan ─────┬─ Pembayaran & struk ──────────────┐
│ [Cari…]         │ Metode bayar    Tunai, QRIS     › │
│ Kafe saya       │ QRIS online     Nonaktif        › │
│ Tampilan        │ Pajak           PB1 10%         › │
│ Pesanan         │ Service charge  Mati            › │
│ Pembayaran    ◄ │ Struk           58 mm           › │
│ Akun & paket    │                                   │
└─────────────────┴───────────────────────────────────┘
```

| Bagian | Baris (form lama dipakai ulang) |
|---|---|
| Kafe saya | Info kafe, Jam buka, Brand (logo, nama app, tagline), Meja & QR, App pelanggan (kode & QR) |
| Tampilan | Mode gelap/terang, Warna brand (satu tempat saja; duplikat di Brand dihapus), Latar & glass, Sudut kartu, Animasi |
| Pesanan | Terima pesanan dari app (jeda), Aturan pesanan, Jenis pesanan |
| Pembayaran | Metode bayar, QRIS kafe, QRIS online (Midtrans), Pajak, Service charge, Diskon kasir, Pembulatan, Struk |
| Akun & paket | Profil, Langganan & tagihan, Referral, Kontak Dailybrew, Zona berbahaya (reset transaksi, paling bawah dan terpisah) |

- **Absensi staff** (toleransi telat) dipindah ke halaman Tim.
- Tiap baris menampilkan label, nilai saat ini (ringkas), dan tanda ›. Klik membuka form-nya: di desktop sebagai panel di kanan menggantikan daftar (dengan tombol kembali), di HP sebagai halaman penuh. URL ikut berubah (`/settings/pembayaran/pajak`) supaya bisa ditautkan dan tombol Back bekerja.
- Kotak cari menyaring baris berdasarkan label dan kata kunci.
- Route lama (`/settings/charges`, `/settings/appearance`, dll.) dialihkan ke tempat barunya.
- Preview pajak dan struk yang sudah ada tetap ditampilkan di dalam form-nya.

### 5. Latar & glass

Di **Tampilan → Latar**, tipenya ada empat:
- **Otomatis**: gradasi dari warna brand, sama dengan `--page-gradient` sekarang (default dan fallback).
- **Satu warna**: memakai swatch preset dan color picker. Lightness dijaga oleh mesin tema supaya teks tetap terbaca.
- **Gradasi**: dua warna dan arah (preset + bebas).
- **Gambar**: unggah JPG/PNG/WebP. Gambar dikecilkan di browser (sisi terpanjang 2400px, JPEG ±0,8), lalu disimpan di Storage kafe. Ada pengatur **lapisan gelap/terang** (0–80%) dan **blur** (0–20px) supaya teks terbaca.

**Glass** punya sakelar terpisah. Saat nyala, sidebar, kartu, dialog, dan bar atas memakai panel semi-transparan + `backdrop-filter: blur()`, dengan garis tipis terang. Saat mati, panel tetap solid seperti sekarang. Glass otomatis mati di web staff (`.is-staff`) dan saat `prefers-reduced-transparency`. Untuk browser tanpa dukungan `backdrop-filter`, panel jatuh ke versi solid.

Kontras: lapisan overlay dihitung supaya `--text-3` di atas panel glass tetap ≥ 4,5:1. Untuk gambar, kecerahan rata-rata diambil sekali saat unggah dan disimpan, lalu dipakai untuk memilih overlay minimum.

Penyimpanan (SQL 24, per kafe): kolom `cafes.background` jsonb, misalnya `{ "type": "image", "color": "#…", "color2": "#…", "angle": 135, "image_path": "…", "overlay": 0.4, "blur": 8, "luma": 0.62, "glass": true }`, ditambah bucket/policy Storage untuk gambar latar dengan izin tulis hanya untuk owner kafe itu. Sebelum SQL dijalankan, pilihan disimpan lokal di perangkat, dengan catatan "berlaku di perangkat ini sampai pembaruan database diterapkan".

Preview langsung di panel Tampilan menampilkan contoh kartu, sidebar, dan teks di atas latar pilihan.

## Urutan kerja (tiap tahap dilihat user sebelum lanjut)

1. Pola halaman + grid KPI bersama (memperbaiki `.dash-stats`)
2. Menu 6 grup + dashboard ringkas
3. Pengaturan baru
4. Latar & glass (+ SQL 24)
5. Halaman owner lain disesuaikan ke pola

Pembagian kerja: desain visual dan CSS dikerjakan agen utama; logika (penyimpanan latar, SQL 24, routing/alihan Pengaturan, pencarian, deteksi fitur) dikerjakan subagen Sonnet.

## Diserahkan ke pembuat

- Nama route baru Pengaturan dan detail animasi panel.
- Ringkasan nilai per baris (format teks).
- Daftar preset gradasi (memakai `THEME_GRADIENTS` yang ada).
- Cara mengukur kecerahan gambar.

## Pemeriksaan

`npm run lint && npm run build` di web-dashboard dan platform-admin; screenshot `tools/screenshots` sebelum/sesudah (1440 dan 390, gelap dan terang); `interaksi.mjs` lulus; tidak ada teks < 12px; tidak ada halaman yang bisa digeser horizontal.
