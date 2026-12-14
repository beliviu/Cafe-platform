# UI rapi + wallpaper & glass — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Web owner tampil rapi dengan satu pola halaman, menu 6 grup, dashboard ringkas, dan Pengaturan 5 bagian, ditambah latar per kafe (otomatis/satu warna/gradasi/gambar) dan mode glass.

**Architecture:** Logika murni (registry Pengaturan, model latar, kontras overlay) ditaruh di modul JS tanpa React dan diuji dengan skrip `node` gaya `web-dashboard/scripts/appcode.test.mjs`. UI memakai `shared/ui` dan token yang sudah ada. Latar dipasang sebagai lapisan `.app-backdrop` di belakang `AppShell` lewat variabel CSS, dan glass sebagai atribut `<html data-glass="on">`. Data latar disimpan di `cafes.background` (SQL 24), dengan fallback localStorage sampai SQL dijalankan.

**Tech Stack:** React 19, react-router 7, Vite 8, CSS token (`shared/ui/styles`), Supabase JS, PGlite untuk uji SQL.

**Spec:** `docs/superpowers/specs/2026-12-14-ui-rapi-wallpaper-design.md`

**Pembagian kerja (permintaan user):** tugas bertanda **[Logika → Sonnet]** didelegasikan ke subagen `model: sonnet`. Tugas bertanda **[Desain]** dikerjakan agen utama.

## Global Constraints

- Jangan commit atau push. Langkah "Commit" di setiap tugas diganti dengan "catat file yang diubah" (aturan user).
- Database hanya-baca: SQL hanya ditulis di `supabase/usulan/24-tampilan-latar.sql` + `USULAN-DATABASE.md`, diuji di PGlite, dan user yang menjalankannya.
- Tidak ada warna hex di komponen atau CSS halaman; selalu pakai token (DESIGN.md §1). Hex hanya boleh di `shared/ui/theme/*.js`.
- Teks minimal 12px. Kontras teks ≥ 4,5:1, termasuk di atas wallpaper dan glass.
- Semua animasi baru menghormati `data-motion="off"` dan `prefers-reduced-motion`.
- Semua teks UI berbahasa Indonesia, ramah, dan singkat.
- Route dan fitur yang ada tidak boleh hilang; route lama Pengaturan dialihkan.
- Kerja yang belum di-commit (`AppCustomerSettings.jsx`, `appCode.js`, perubahan di `SettingsLayout.jsx`) dipertahankan.
- Web staff (`.is-staff`): glass selalu mati, dan tidak ada animasi baru.
- Setiap tugas wajib lulus: `cd web-dashboard && npm run lint && npm run build`. Jika `shared/ui` diubah, `cd platform-admin && npm run lint && npm run build` juga wajib lulus.

## Review Focus

1. **Gambar terang + glass + mode terang/gelap**: teks redup harus tetap ≥ 4,5:1. Diuji oleh `minOverlay` (Tugas 7).
2. **Tautan lama** (`/settings/charges`, `/settings/appearance`, `/settings/app`, dll.) harus membuka bagian baru yang benar, bukan halaman kosong. Diuji oleh `legacySettingsPath` (Tugas 5).
3. **SQL 24 belum dijalankan**: select `cafes` tidak boleh error (kolom `background` hanya dipilih bila terdeteksi), dan latar tersimpan lokal disertai catatan. Diuji di Tugas 8 (mock tanpa kolom).
4. **File gambar bermasalah** (HEIC, > 15 MB, bukan gambar) harus menampilkan pesan jelas tanpa menyimpan apa pun. Diuji oleh `validateBackgroundFile` (Tugas 8).
5. **Browser tanpa `backdrop-filter`** dan web staff: panel tetap solid. Diperiksa lewat `@supports` di Tugas 9 dan screenshot staff di Tugas 11.

---

### Task 1: Grid KPI bersama (perbaiki `.dash-stats`) [Desain]

**Files:**
- Modify: `shared/ui/styles/ui.css` (setelah `.ui-kpi-grid`, baris ±98 dan media ±461)
- Modify: `web-dashboard/src/styles/inventory.css:5,177` jika perlu

**Interfaces:**
- Produces: kelas `.dash-stats` berperilaku sama dengan `.ui-kpi-grid` (auto-fit, `minmax(220px,1fr)`, maksimal 4 kolom, 2 kolom di ≤ 640px).

- [ ] **Step 1: Screenshot sebelum.** Jalankan `npx vite --port 5173` di web-dashboard, lalu `node shot.mjs sebelum-t1 owner-keuangan` dari `tools/screenshots`. Yang diharapkan: 4 kartu menumpuk selebar layar.
- [ ] **Step 2: Implementasi.** Tambahkan `.dash-stats` ke selektor `.ui-kpi-grid` (grid + media query), dan batasi maksimal 4 kolom dengan `grid-template-columns: repeat(auto-fit, minmax(max(220px, calc((100% - 3*var(--space-4))/4)), 1fr))`.
- [ ] **Step 3: Verifikasi.** Ambil screenshot Keuangan, Beban, Pembelian, dan Ulasan di 1440 dan 390. Yang diharapkan: 4 kolom di desktop dan 2 kolom di HP. Lalu jalankan lint dan build.

### Task 2: Pola halaman: `PageHeader` satu aksi + `Disclosure` [Desain]

**Files:**
- Modify: `shared/ui/components/Misc.jsx` (`PageHeader`), `shared/ui/styles/ui.css`
- Create: `shared/ui/components/Disclosure.jsx`
- Modify: `shared/ui/index.js` (ekspor `Disclosure`), `DESIGN.md` (§4 baris komponen, §5 pola halaman)

**Interfaces:**
- Produces: `PageHeader({ eyebrow, title, description, primaryAction, moreActions })`, dengan `moreActions: Array<{ label, icon, onClick }>` yang dirender sebagai `Menu` di tombol "⋯" (`IconButton label="Aksi lain"`). Prop lama `actions` tetap diterima.
- Produces: `Disclosure({ id, title, summary, defaultOpen=false, children })`. Status buka disimpan di `localStorage['dailybrew.disclosure.'+id]`; memakai `<details>`/`<summary>`, sehingga keyboard ikut bawaan browser.

- [ ] **Step 1:** Implementasikan kedua komponen. Jarak antarblok halaman dinaikkan ke `--space-8` lewat `.page > * + *`, deskripsi `CardHeader` dibatasi satu baris (`-webkit-line-clamp: 1`, teks penuh di `title`), dan ikon judul kartu dihapus dari `CardHeader` (prop `icon` diabaikan secara visual).
- [ ] **Step 2: Verifikasi.** Tambahkan contoh ke `/design` (`DesignSystemPage.jsx`), screenshot, lalu jalankan lint dan build di kedua aplikasi.

### Task 3: Menu owner 6 grup + bagian bawah sidebar [Logika → Sonnet]

**Files:**
- Modify: `web-dashboard/src/config/ownerNavigation.js`
- Modify: `shared/ui/shell/AppShell.jsx` (prop baru `footerNavigation`)
- Modify: pemanggil `AppShell` di `web-dashboard/src/components/shell/AppShell.jsx`
- Create: `web-dashboard/scripts/navigation.test.mjs`

**Interfaces:**
- Produces: `OWNER_NAVIGATION` (6 grup sesuai tabel spec §2) dan `OWNER_FOOTER_NAVIGATION` = `[{ label: 'Lanjutan', icon: Sparkles, items: [advisor, sales-forecast, customer-analytics] }, { items: [Tim, Pengaturan, Bantuan Dailybrew] }]`.
- Produces: `AppShell({ ..., footerNavigation })`, dirender di atas kaki sidebar dengan gaya link yang sama. Grup "Lanjutan" bisa dibuka-tutup dan tertutup secara default; jika route aktif ada di dalamnya, grup terbuka. Saat sidebar ciut, ikon-ikonnya muncul di rail.
- Label: "Bantuan" di grup Pelanggan menjadi **"Pesan pelanggan"**, "Keuangan" (item) menjadi **"Ringkasan keuangan"**, dan grup "Katalog" menjadi **"Menu"**, berisi Produk, Kategori, serta Resep & HPP yang dipindah dari Inventori.

- [ ] **Step 1: Tes gagal** `navigation.test.mjs`:
```js
const all = [...OWNER_NAVIGATION, ...OWNER_FOOTER_NAVIGATION].flatMap((g) => g.items.map((i) => i.to))
eq('jumlah grup utama', OWNER_NAVIGATION.map((g) => g.label), ['Beranda','Penjualan','Menu','Stok','Keuangan','Pelanggan'])
eq('semua route lama masih ada', ['/','/orders','/cashier','/products','/categories','/inventory','/recipes','/purchases','/suppliers','/loyalty','/promotions','/reviews','/support','/finance','/expenses','/advisor','/sales-forecast','/customer-analytics','/team','/settings','/bantuan'].filter((to) => !all.includes(to)), [])
eq('tidak ada duplikat', all.length, new Set(all).size)
```
- [ ] **Step 2:** `node web-dashboard/scripts/navigation.test.mjs`. Hasil yang diharapkan: GAGAL.
- [ ] **Step 3:** Ubah config dan `AppShell`.
- [ ] **Step 4:** Jalankan tes sampai lulus, lalu lint dan build di kedua aplikasi (platform-admin tidak mengirim `footerNavigation`, jadi tampilannya tidak berubah).

### Task 4: Dashboard ringkas [Desain]

**Files:**
- Modify: `web-dashboard/src/pages/DashboardPage.jsx` (`AttentionCard` baris 101, layout baris 394–470), `web-dashboard/src/styles/owner.css`
- Modify: `SetupCard` (lokasinya dicari dengan grep) supaya tampil ringkas satu baris

**Interfaces:**
- Consumes: `Disclosure` (Tugas 2).
- Produces: `AttentionCard` menampilkan paling banyak 3 item, diurutkan dari Mendesak → Perlu dicek → Info. Tombol `Lihat semua (n)` membuka `Drawer` berisi semua item. Di bawah grafik tren ada `Disclosure id="dash-detail" title="Detail lainnya"` yang berisi Payment, PeakHours, Popular, dan Recent.

- [ ] **Step 1:** Ubah urutan menjadi sapaan → Perlu diurus → KPI → Tren → Disclosure. `SetupCard` tampil sebagai satu baris (judul, progres, tombol) dan hilang saat setup 8/8.
- [ ] **Step 2: Verifikasi.** Screenshot `owner-dashboard` 1440/390 gelap/terang (`node shot.mjs t4 owner-dashboard`). Di 1440, bagian pertama layar harus memuat Perlu diurus, KPI, dan awal grafik. Lalu jalankan lint dan build.

### Task 5: Registry Pengaturan (data + cari + alihan) [Logika → Sonnet]

**Files:**
- Create: `web-dashboard/src/pages/settings/settingsRegistry.js`
- Create: `web-dashboard/scripts/settings-registry.test.mjs`

**Interfaces:**
- Produces: `SETTINGS_SECTIONS: Array<{ id, label, icon, rows: Array<{ id, label, keywords: string[], summary: (ctx) => string, requires?: string }> }>`, dengan id bagian `kafe`, `tampilan`, `pesanan`, `pembayaran`, `akun`, dan baris sesuai tabel spec §4. `requires` adalah nama flag `features` (misalnya `'phase3'`, `'payments'`, `'appCode'`). Baris dengan flag mati tetap tampil dengan ringkasan "Belum tersedia".
- Produces: `filterSettings(query: string): Array<{ sectionId, rowId, label }>`. Pencarian tidak peka huruf besar dan aksen, mencocokkan label dan `keywords`.
- Produces: `legacySettingsPath(segment: string): string | null`, yang memetakan `''→'/settings/kafe'`, `operations→/settings/kafe/jam-buka`, `charges→/settings/pembayaran/pajak`, `ordering→/settings/pesanan`, `app→/settings/kafe/app-pelanggan`, `payments→/settings/pembayaran`, `tables→/settings/kafe/meja`, `receipt→/settings/pembayaran/struk`, `appearance→/settings/tampilan`, dan `subscription→/settings/akun/langganan`.
- `ctx` untuk `summary` = `{ cafe, settings, features }`. Jika data belum ada, `summary` mengembalikan `''`.

- [ ] **Step 1: Tes gagal**, berisi minimal:
```js
eq('5 bagian', SETTINGS_SECTIONS.map((s) => s.id), ['kafe','tampilan','pesanan','pembayaran','akun'])
eq('cari "pajak"', filterSettings('PAJAK').map((r) => r.rowId), ['pajak'])
eq('cari "qris" ketemu dua', filterSettings('qris').map((r) => r.rowId).sort(), ['qris-kafe','qris-online'])
eq('cari "wallpaper" → latar', filterSettings('wallpaper').map((r) => r.rowId), ['latar'])
eq('alihan charges', legacySettingsPath('charges'), '/settings/pembayaran/pajak')
eq('alihan tak dikenal', legacySettingsPath('xyz'), null)
eq('ringkasan pajak', rowById('pajak').summary({ settings: { tax_enabled: true, tax_name: 'PB1', tax_rate: 10 } }), 'PB1 10%')
eq('ringkasan pajak mati', rowById('pajak').summary({ settings: { tax_enabled: false } }), 'Mati')
eq('ringkasan tanpa data', rowById('pajak').summary({}), '')
```
- [ ] **Step 2:** Jalankan tes; hasil yang diharapkan: GAGAL. **Step 3:** Implementasikan. **Step 4:** Jalankan tes sampai lulus.

### Task 6: Halaman Pengaturan baru (list + detail, route, alihan) [Logika → Sonnet, lalu Desain]

**Files:**
- Modify: `web-dashboard/src/pages/settings/SettingsLayout.jsx` (ditulis ulang, dengan tetap memuat `useCafeSettings`)
- Create: `web-dashboard/src/pages/settings/SettingsRow.jsx`, `web-dashboard/src/pages/settings/SettingsDetail.jsx`
- Modify: `web-dashboard/src/App.jsx` (route `settings`, baris 141–152)
- Modify: `web-dashboard/src/pages/settings/SettingsPages.jsx` (pecah `GeneralSettings`/`OperationsSettings`/`ChargesForm` menjadi ekspor per baris)
- Modify: `web-dashboard/src/components/settings/BrandingSection.jsx` (hapus pemilih warna dan mode yang duplikat, baris ±88 dan ±276–345; warna sekarang hanya di Tampilan)
- Modify: halaman Tim (`pages/team/TeamPages.jsx`, tab Absensi) untuk memuat `AttendanceGraceSection`
- Modify: `web-dashboard/src/styles/owner.css` (gaya `.settings-*`)

**Interfaces:**
- Consumes: `SETTINGS_SECTIONS`, `filterSettings`, `legacySettingsPath` (Tugas 5).
- Route: `/settings` → alihkan ke `/settings/kafe`; `/settings/:section` → daftar baris; `/settings/:section/:row` → form baris tersebut. Segmen lama ditangani oleh `<LegacySettingsRedirect>`, yang memanggil `legacySettingsPath` dan menghasilkan `<Navigate replace>`.
- `SETTINGS_ROW_COMPONENTS: Record<rowId, ReactComponent>` di `SettingsDetail.jsx`. Setiap komponen form lama dipakai ulang tanpa mengubah logika simpan.
- Desktop ≥ 1024px: kiri berisi kolom bagian + cari (lebar 240px), kanan berisi daftar baris; jika ada `:row`, panel kanan diganti form-nya dan muncul tombol "← Kembali ke {bagian}". Di HP, daftar bagian, daftar baris, dan form tampil sebagai halaman bertingkat.
- `ResetTransactionsCard` ditaruh di bagian Akun & paket, di bawah, dipisahkan judul "Zona berbahaya".

- [ ] **Step 1 (Sonnet):** Kerjakan route, alihan, layout fungsional dengan markup minimal, pemecahan form, pemindahan absensi, dan penghapusan duplikat warna. Verifikasi dengan lint, build, dan tes Tugas 5.
- [ ] **Step 2 (Desain):** Tata gaya baris (tinggi ≥ 56px, label kiri, ringkasan `--text-2` di kanan, tanda ›, garis `--line`), kolom bagian, kotak cari, dan transisi panel (geser 12px + fade `--dur-2`, mati saat motion off).
- [ ] **Step 3: Verifikasi.** Buka `/preview/owner/settings/charges` dan pastikan ia mendarat di Pajak. Ketik "struk" di kotak cari; hasil yang diharapkan: satu baris. Ambil screenshot setiap bagian di 1440 dan 390, lalu jalankan `interaksi.mjs`.

### Task 7: Model latar + kontras (murni) [Logika → Sonnet]

**Files:**
- Create: `shared/ui/theme/background.js`
- Modify: `shared/ui/index.js` (ekspor)
- Create: `web-dashboard/scripts/background.test.mjs`

**Interfaces:**
- Produces: `normalizeBackground(raw): Background`, dengan `Background = { type: 'auto'|'solid'|'gradient'|'image', color: hex|null, color2: hex|null, angle: number, imagePath: string|null, overlay: number, blur: number, luma: number|null, glass: boolean }`. Nilai default: `{ type:'auto', angle:135, overlay:0.35, blur:0, glass:false }`. Input yang tidak valid dikembalikan ke default; `overlay` dijepit ke 0–0,8, `blur` ke 0–20, dan `angle` ke 0–360.
- Produces: `backgroundVars(bg: Background, mode: 'dark'|'light', imageUrl?: string): Record<string,string>`, yang mengisi `--app-bg-image`, `--app-bg-overlay` (warna rgba sesuai mode), dan `--app-bg-blur`. Untuk `auto`: `--app-bg-image: var(--page-gradient)`. Untuk `solid`: warna yang sudah digeser ke lightness `--bg` mode tersebut lewat `mix`/`deriveBase`. Untuk `gradient`: `linear-gradient(angle, c1, c2)` setelah kedua warna digeser dengan cara yang sama.
- Produces: `minOverlay(luma: number, mode): number`, yaitu overlay terkecil (langkah 0,05) yang membuat `--text-3` di atas panel glass memenuhi kontras ≥ 4,5:1. Panel glass dimodelkan sebagai `mix(latar_efektif, panel, 0.72)`.
- Produces: `glassVars(mode)`, yang mengisi `--glass-panel` (panel dengan alpha 0,72), `--glass-line` (putih/hitam dengan alpha 0,12), dan `--glass-blur: 18px`.

- [ ] **Step 1: Tes gagal**, berisi minimal:
```js
eq('default', normalizeBackground(null).type, 'auto')
eq('overlay dijepit', normalizeBackground({ type:'image', overlay: 5 }).overlay, 0.8)
eq('tipe aneh → auto', normalizeBackground({ type:'video' }).type, 'auto')
eq('gambar putih di mode gelap butuh overlay', minOverlay(1, 'dark') >= 0.4, true)
eq('gambar gelap di mode gelap', minOverlay(0.05, 'dark'), 0)
eq('auto memakai page-gradient', backgroundVars(normalizeBackground({}), 'dark')['--app-bg-image'], 'var(--page-gradient)')
// kontras nyata: untuk setiap luma 0..1 step .1 dan mode, teks redup di atas panel glass ≥ 4.5
```
- [ ] **Step 2–4:** Pastikan tes gagal, implementasikan, lalu jalankan tes sampai lulus. Lint di kedua aplikasi.

### Task 8: SQL 24 + simpan/muat latar + unggah gambar [Logika → Sonnet]

**Files:**
- Create: `supabase/usulan/24-tampilan-latar.sql`, `supabase/tests/test-24-tampilan-latar.mjs`
- Modify: `supabase/tests/package.json` (tambahkan test-24 ke skrip), `USULAN-DATABASE.md` (bagian baru "24 — Latar & glass")
- Modify: `web-dashboard/src/lib/db.js` (probe `cafes.background` → `features.background`; `cafeColumns` menambahkan `, background` hanya bila flag-nya aktif)
- Create: `web-dashboard/src/lib/background.js`
- Modify: `web-dashboard/src/dev/mockSupabase.js` (kolom `background` pada kafe mock, plus varian tanpa kolom)

**Interfaces:**
- SQL: `alter table cafes add column if not exists background jsonb not null default '{}'::jsonb`. Tambahkan check constraint ukuran (`pg_column_size(background) < 4096`). Gambar disimpan di bucket `cafe-assets` yang sudah ada (dicek dari `uploadCafeAsset` di `lib/branding.js`) dengan prefix `background/`; jika policy bucket itu sudah membatasi tulis ke owner kafe, tidak perlu policy baru (diverifikasi di tes). Hanya owner kafe yang boleh mengubah `background` (ikut policy update `cafes` yang ada; dibuktikan di tes: staff dan anon gagal).
- Produces (`lib/background.js`):
  - `validateBackgroundFile(file): string`, yang mengembalikan pesan error atau `''`. Jenis yang diterima `image/jpeg|png|webp`, maksimal 15 MB. Pesan HEIC: "Format HEIC belum didukung. Simpan sebagai JPG dulu, lalu unggah lagi."
  - `prepareBackgroundImage(file): Promise<{ blob, luma }>`, yang mengecilkan gambar ke sisi terpanjang 2400px, mengubahnya ke JPEG 0,8, dan menghitung luma rata-rata dari kanvas 32×32.
  - `saveBackground(supabase, cafe, features, bg, imageFile?): Promise<Background>`. Jika `features.background` aktif, unggah gambar (`uploadCafeAsset(..., 'background')`), simpan ke `cafes.background`, lalu hapus gambar lama. Jika tidak aktif, simpan ke `localStorage['dailybrew.background.'+cafe.id]` (gambar sebagai data URL ≤ 1600px), dan kembalikan `{ ...bg, localOnly: true }`.
  - `useCafeBackground(cafe, features): { background, imageUrl, localOnly }`.

- [ ] **Step 1:** Tulis test-24 yang gagal (kolom ada, owner bisa update, staff dan anon ditolak, jsonb > 4 KB ditolak). Jalankan `cd supabase/tests && node test-24-tampilan-latar.mjs`; hasil yang diharapkan: GAGAL.
- [ ] **Step 2:** Tulis SQL 24, lalu jalankan tes sampai LULUS, kemudian `npm test` penuh.
- [ ] **Step 3:** Tambahkan tes murni di `background.test.mjs` untuk `validateBackgroundFile` (heic, 16 MB, pdf, jpg ok).
- [ ] **Step 4:** Implementasikan `lib/background.js` dan probe di `db.js`. Lint dan build. Pastikan `/preview/owner` dengan mock tanpa kolom tidak menampilkan error di console.

### Task 9: Lapisan latar + glass di shell [Desain]

**Files:**
- Modify: `shared/ui/styles/base.css` (pindahkan `background-image: var(--page-gradient)` dari body ke `.app-backdrop`), `shared/ui/styles/shell.css`, `shared/ui/styles/ui.css`
- Create: `shared/ui/styles/glass.css`, lalu impor di `shared/ui/styles.css`
- Modify: `web-dashboard/src/components/OwnerLayout.jsx` dan `StaffLayout.jsx` (pasang `useCafeBackground`, set variabel di `<html>`, dan `data-glass` hanya untuk owner)

**Interfaces:**
- Consumes: `backgroundVars`, `glassVars`, `minOverlay` (Tugas 7) dan `useCafeBackground` (Tugas 8).
- `.app-backdrop`: `position: fixed; inset: 0; z-index: -1`, dengan `background: var(--app-bg-image)` cover/center. Lapisan `::after` memakai `--app-bg-overlay`, dan `filter: blur(var(--app-bg-blur))` dengan `inset: -40px` agar tepi tidak bocor.
- `[data-glass="on"]` memengaruhi `.sb`, `.ui-card`, `.shell-topbar`, `.ui-dialog`, `.ui-menu`: latar memakai `var(--glass-panel)`, garis `var(--glass-line)`, dan `backdrop-filter: blur(var(--glass-blur)) saturate(1.2)`. Semua aturan ini dibungkus `@supports (backdrop-filter: blur(1px))`, dan `@media (prefers-reduced-transparency: reduce)` mematikannya. `.is-staff` tidak pernah mendapat `data-glass`.
- Overlay efektif = `max(bg.overlay, minOverlay(bg.luma, mode))`.

- [ ] **Step 1:** Implementasikan, lalu periksa 4 tipe × glass nyala/mati × gelap/terang lewat localStorage dev. Ambil screenshot dashboard dan dialog.
- [ ] **Step 2: Verifikasi.** Lint dan build di kedua aplikasi. Hasil yang diharapkan: platform-admin tampak sama seperti sebelumnya (latar auto, glass mati).

### Task 10: Tampilan → Latar & glass (UI) [Desain]

**Files:**
- Create: `web-dashboard/src/components/settings/BackgroundSection.jsx`
- Modify: `shared/ui/shell/AppearancePanel.jsx` (preview menerima `background` agar memakai latar pilihan), `shared/ui/styles/appearance.css`
- Modify: `web-dashboard/src/pages/settings/AppearanceSettings.jsx` atau komponen baris `latar` di `SettingsDetail.jsx`

**Interfaces:**
- Consumes: `saveBackground`, `validateBackgroundFile`, `prepareBackgroundImage`, `useCafeBackground` (Tugas 8); `THEME_GRADIENTS`, `ACCENT_PRESETS`.
- UI berisi: `SegmentedControl` dengan pilihan Otomatis · Satu warna · Gradasi · Gambar. Panel isi berubah mengikuti tipe: swatch + "Warna bebas"; atau preset gradasi + dua warna + arah (4 tombol sudut); atau area unggah/ganti/hapus + slider "Gelapkan/terangkan" dan "Blur". Ada `Switch` "Efek kaca (glass)", tombol Simpan/Batalkan dengan penanda "Belum disimpan", dan catatan saat `localOnly`: "Berlaku di perangkat ini sampai pembaruan database (SQL 24) diterapkan." Slider overlay tidak bisa digeser di bawah `minOverlay`, disertai keterangan "Dijaga agar teks tetap terbaca".
- Preview langsung menampilkan mini-sidebar, kartu, dan teks di atas latar pilihan.

- [ ] **Step 1:** Implementasikan. **Step 2: Verifikasi:** unggah JPG terang lalu simpan; muat ulang dan pastikan latar bertahan. Unggah HEIC dan pastikan pesan error muncul. Screenshot 1440/390 gelap/terang, lalu jalankan `interaksi.mjs` (target sentuh, teks ≥ 12px), lint, dan build.

### Task 11: Sapuan halaman owner lain + verifikasi akhir [Desain]

**Files:**
- Modify: halaman owner di `web-dashboard/src/pages/**` dan `web-dashboard/src/styles/*.css`, sebatas pola halaman (header satu aksi, ≤ 4 angka, lipatan untuk bagian sekunder).
- Modify: `DESIGN.md` (§2 token latar/glass, §4 `Disclosure`/`PageHeader`, §5 pola halaman dan Pengaturan)
- Modify: `tools/screenshots/shot.mjs` (target `owner-pengaturan-*` baru, staff dengan latar gambar)

- [ ] **Step 1:** Sapu halaman Transaksi, Produk, Stok, Keuangan, Pelanggan, Analitik, dan Tim. Header dengan lebih dari 1 tombol dipindah ke `moreActions`; tabel di HP untuk Transaksi menjadi daftar kartu (≤ 640px).
- [ ] **Step 2: Verifikasi akhir.** Jalankan `node shot.mjs sesudah`, `node shot.mjs sesudah lain`, dan `node interaksi.mjs`, lalu lint dan build di kedua aplikasi serta `cd supabase/tests && npm test`. Bandingkan dengan screenshot sebelum. Hasil yang diharapkan: tidak ada overflow horizontal, tidak ada error di console, dan staff tetap solid.
- [ ] **Step 3:** Laporkan ke user: daftar file yang diubah, SQL 24 yang perlu dijalankan, dan screenshot sebelum/sesudah. Jangan commit.
