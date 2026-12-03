# MeterPAMS Web — KPSPAMS Senggigi

Aplikasi web (bisa di-install di HP sebagai PWA) untuk pengelolaan air bersih swadaya masyarakat:
data pelanggan, golongan & tarif bertingkat, **catat meter (bisa offline)**, penerbitan tagihan,
**loket pembayaran + struk thermal 58 mm**, keuangan/kas, penagihan tunggakan, laporan Excel/PDF,
log perubahan, dan halaman publik **Cek Tagihan** untuk pelanggan.

- Frontend: React + Vite + TypeScript, di-hosting gratis di **GitHub Pages**
- Database & login: **Supabase** (PostgreSQL + Row Level Security)
- Tanpa server tambahan & tanpa Edge Function. Semua logika uang (tagihan, denda, pembayaran) ada di fungsi database.

---

## 1. Siapkan Supabase (±10 menit)

1. Buat akun di <https://supabase.com>, lalu **New project** (region: *Southeast Asia (Singapore)*).
2. Buka **SQL Editor → New query**, lalu salin-tempel dan **Run** isi file berikut **berurutan**:
   1. `supabase/migrations/0001_schema.sql`
   2. `supabase/migrations/0002_functions.sql`
   3. `supabase/migrations/0003_views_rls.sql`
   4. `supabase/migrations/0004_storage.sql`
   5. `supabase/migrations/0005_perbaikan.sql`
   6. `supabase/migrations/0006_fitur_lanjutan.sql`
   7. `supabase/seed.sql` (area *Dusun Senggigi*, golongan *Rumah Tangga*, tarif **contoh**)

   > **Sudah memasang versi sebelumnya?** Cukup jalankan file yang belum pernah dijalankan (mis. `0005` lalu `0006`).
   > Semua file aman dijalankan ulang.
3. Buat **administrator pertama** (ganti nama, nomor HP, password):
   ```sql
   select public.bootstrap_admin('Dodiy Fahmeyzan', '082350020776', 'GantiPasswordIni');
   ```
   Fungsi ini hanya bisa dipakai sekali (selama belum ada administrator).
4. **Authentication → Sign In / Providers**: matikan **Allow new users to sign up**.
   Akun petugas dibuat oleh admin dari dalam aplikasi.
5. **Project Settings → API**: catat **Project URL** dan **anon public key**.
   > Jangan pernah memakai `service_role` key di aplikasi atau menaruhnya di GitHub.

## 2. Publikasikan di GitHub Pages

1. Buat repository baru di GitHub (boleh *private* bila akun Anda mendukung Pages untuk private repo, atau *public*).
2. Upload/push semua file proyek ini ke branch `main`.
3. **Settings → Secrets and variables → Actions → New repository secret**, tambahkan:
   - `VITE_SUPABASE_URL` = Project URL
   - `VITE_SUPABASE_ANON_KEY` = anon public key
4. **Settings → Pages → Build and deployment → Source: GitHub Actions**.
5. Buka tab **Actions**. Workflow *Deploy ke GitHub Pages* berjalan otomatis setiap ada push ke `main`.
   Setelah hijau, aplikasi tersedia di `https://<username>.github.io/<nama-repo>/`.
6. Di Supabase **Authentication → URL Configuration**, isi *Site URL* dengan alamat tersebut.

Di HP (Chrome Android): buka alamatnya → menu ⋮ → **Tambahkan ke layar utama**.

## 3. Menjalankan di komputer (opsional, untuk pengembangan)

```bash
npm install
cp .env.example .env      # isi URL & anon key
npm run dev               # http://localhost:5173
npm test                  # uji perhitungan tarif & denda
npm run typecheck
npm run build
```

## 4. Langkah awal setelah login sebagai admin

1. **Admin → Setting**: denda, jatuh tempo (default tgl 25), PPN, fee loket, nomor aduan, template WhatsApp.
   Tab *Pengelola*: nama pengurus (dipakai di kop laporan). Tab *Informasi*: logo, WA bantuan, link panduan.
2. **Admin → Golongan & Tarif**: ganti tarif contoh dengan tarif sebenarnya (ada simulasi), atur Biaya Non Air.
3. **Admin → User**: tambah petugas (login = nomor HP + password), centang hak aksesnya.
4. **Admin → Area**: tugaskan petugas catat meter ke area.
5. **Admin → Import Data**: unggah pelanggan dari Excel (ada template), lalu riwayat angka meter terakhir
   supaya pencatatan berikutnya langsung menyambung.
6. **Admin → Data Meter → +**: buat periode bulan berjalan. Petugas mulai mencatat dari menu **Catat Meter**.

## 4b. Pindah dari aplikasi lama (urutan yang disarankan)

1. **Tentukan bulan pindah**, mis. Januari 2027. Mulai bulan itu catat meter & pembayaran **hanya** di aplikasi ini.
2. **Admin → Import Data → Pelanggan**: isi `meter_awal` dengan angka meter **terakhir** di aplikasi lama, dan `urutan` bila ingin langsung sesuai rute.
3. **Admin → Data Meter → +**: buat periode bulan pindah.
4. **Admin → Import Data → Tunggakan**: unggah sisa utang tiap pelanggan dari aplikasi lama (no_pelanggan, nominal, keterangan),
   pilih periode tadi, centang *Tanpa denda* bila utang lama tidak didenda. Muncul di loket sebagai **"Tunggakan lama"**.
5. (Opsional) **Import Data → Rekap lama**: ringkasan per bulan 2024–2026 dari aplikasi lama, supaya **Laporan → Tahunan** lengkap.
6. **Admin → Area → Atur rute**: susun urutan rumah sesuai jalur petugas.
7. Cetak **kartu pelanggan** (Data Pelanggan → ikon kartu) dan bagikan; QR-nya untuk cek tagihan & mempercepat loket.
8. **Admin → Backup Data** setiap akhir bulan.

## 5. Cara kerja

| Hal | Aturan |
|---|---|
| Login | Nomor HP dipetakan ke email sintetis `62xxxx@pams.local` (tidak perlu SMS berbayar). Reset password oleh admin. |
| Hak akses | Administrator, Keuangan, Laporan, Mitra Loket, Kelola Pelanggan, Catat Meter, Penagihan. Satu user bisa punya beberapa hak akses. Dibatasi di database (RLS), bukan hanya disembunyikan di tampilan. |
| Periode | Status **Publish**: setiap meter yang dicatat langsung jadi tagihan. **Draft**: tagihan dibuat saat admin menekan *Terbitkan*. **Ditutup**: catatan terkunci. |
| Tagihan | `pemakaian_tagih = max(pemakaian, min. pakai)` → tarif progresif per level + Biaya Non Air (golongan & area) + biaya lain + PPN. Rincian tarif disimpan di setiap tagihan, jadi perubahan tarif tidak mengubah tagihan lama. |
| Denda | Dihitung saat bayar. *Bulanan*: nominal × jumlah bulan terlambat (telat 1 hari = 1 bulan) bila "Denda × bulan" aktif, selain itu flat sekali. *Harian*: nominal × jumlah hari terlambat. |
| Validasi meter | Angka lebih kecil dari bulan lalu ditolak, kecuali dicentang **Ganti meter**. Pemakaian > 3× rata-rata 3 bulan (bisa diatur), pemakaian 0, atau ganti meter masuk menu **Konfirmasi** dan belum ditagih sampai disetujui admin. |
| Offline | Catatan meter disimpan di HP (IndexedDB) saat tidak ada sinyal dan terkirim otomatis begitu online. |
| Loket | Bisa bayar beberapa bulan sekaligus (berurutan dari yang terlama). Nomor struk unik. Pembatalan hanya oleh admin dan wajib beralasan. Pembayaran tidak pernah dihapus. Bisa cari dengan scan QR kartu (kamera Chrome Android atau alat scanner USB). |
| Cicilan | Bila diaktifkan di Setting, pelanggan bisa membayar sebagian. Uang dipakai untuk tagihan terlama dulu (denda dulu, lalu pokok). Struk bertanda **CICILAN** dan menampilkan sisa. |
| Tunggakan lama | Utang dari aplikasi sebelumnya, diimpor per pelanggan. Tidak masuk total tagihan periode, tapi ikut di loket, penagihan, cek tagihan, dan laporan. Bisa tanpa denda. |
| Rute | Urutan rumah di halaman Catat Meter mengikuti **Area → Atur rute**. |
| Meter induk | Isi angka meter sumber per periode (Data Meter → Meter induk) → **Laporan → Hilang** menampilkan air yang hilang (bocor/sambungan liar). |
| Backup | **Admin → Backup Data** mengunduh semua tabel ke satu file Excel. Ada pengingat bila lebih dari 30 hari belum backup. |
| Struk | Format thermal 58 mm lewat dialog Cetak browser. Untuk printer Bluetooth di Android, pakai aplikasi layanan cetak (mis. RawBT). Ada menu Tes Cetak. |
| Kas | Pembayaran pelanggan masuk kas otomatis. Pengeluaran/pemasukan lain dicatat manual (bisa dengan foto nota). |
| Cek tagihan publik | `…/#/cek`. Pelanggan memasukkan no. pelanggan + 4 digit akhir no. HP. Bisa dimatikan di Setting. |
| Log | Semua perubahan pada data penting tercatat di **Log Perubahan** (siapa, kapan, sebelum/sesudah). |

## 6. Backup

- **Admin → Backup Data**: satu klik, semua tabel ke satu file Excel. Lakukan minimal sebulan sekali dan simpan di Google Drive/flashdisk.
- Supabase **Database → Backups** tersedia di paket berbayar.
- Proyek Supabase gratis akan di-*pause* bila lama tidak dipakai. Cukup buka dashboard Supabase dan klik *Restore*.

## 7. Struktur proyek

```
supabase/migrations/   skema, fungsi (tagihan, denda, bayar, akun), view + RLS, storage
supabase/seed.sql      data awal
supabase/tests/        uji skenario SQL untuk Postgres lokal (bukan untuk dijalankan di Supabase)
src/lib/               koneksi Supabase, perhitungan tarif (+ unit test), antrean offline, WhatsApp, Excel
src/pages/             halaman aplikasi
src/components/        komponen tampilan
.github/workflows/     deploy otomatis ke GitHub Pages
```

### Uji database lokal (opsional, untuk pengembang)

```bash
createdb pams
psql -d pams -f supabase/tests/00_supabase_shim.sql
for f in supabase/migrations/*.sql supabase/seed.sql; do psql -d pams -f $f; done
psql -d pams -f supabase/tests/01_skenario.sql   # harus berakhir "SEMUA UJI LULUS"
```
