-- =====================================================================
-- MeterPAMS Web — KPSPAMS Senggigi
-- 0001: Skema tabel
-- Jalankan berurutan: 0001 → 0002 → 0003 → 0004 → 0005 di Supabase SQL Editor
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

do $$ begin
  create type public.app_role as enum (
    'administrator','keuangan','laporan','mitra_loket',
    'kelola_pelanggan','catat_meter','penagihan'
  );
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------
-- Organisasi & pengaturan (1 baris)
-- ---------------------------------------------------------------------
create table if not exists public.organization (
  id          int primary key default 1 check (id = 1),
  nama        text not null default 'KPSPAMS Senggigi',
  area_desa   text not null default 'Dusun Senggigi',
  alamat      text,
  logo_url    text,
  kontak_wa   text,            -- WhatsApp bantuan
  grup_url    text,            -- link grup diskusi (Telegram/WA)
  panduan_url text,            -- link video panduan
  ketua       text,
  bendahara   text,
  sekretaris  text,
  info        text,            -- pengumuman untuk pelanggan
  updated_at  timestamptz not null default now()
);
insert into public.organization (id) values (1) on conflict do nothing;

create table if not exists public.settings (
  id                 int primary key default 1 check (id = 1),
  denda_nominal      numeric(14,2) not null default 0 check (denda_nominal >= 0),
  denda_mode         text not null default 'bulanan' check (denda_mode in ('harian','bulanan')),
  denda_kali_bulan   boolean not null default true,
  jatuh_tempo_tgl    int not null default 25 check (jatuh_tempo_tgl between 1 and 31),
  jatuh_tempo_bulan  text not null default 'bulan_ini' check (jatuh_tempo_bulan in ('bulan_ini','bulan_depan')),
  satuan             text not null default 'm³',
  publik_cek_tagihan boolean not null default false,
  wajib_foto         boolean not null default false,
  cetak_belum_lunas  boolean not null default true,
  ppn_persen         numeric(5,2) not null default 0 check (ppn_persen >= 0),
  fee_loket          numeric(14,2) not null default 0 check (fee_loket >= 0),
  no_aduan           text,
  anomali_faktor     numeric(5,2) not null default 3 check (anomali_faktor >= 1),
  prefix_pelanggan   text not null default 'SGG',
  template_wa        text not null default
'Yth. Bapak/Ibu {nama} ({no_pelanggan}),
Tagihan air {organisasi} periode {periode}:
Pemakaian: {pemakaian} m³
Total: {total}
Jatuh tempo: {jatuh_tempo}
{tunggakan}
Terima kasih.',
  updated_at         timestamptz not null default now()
);
insert into public.settings (id) values (1) on conflict do nothing;

-- ---------------------------------------------------------------------
-- Pengguna & role
-- ---------------------------------------------------------------------
create table if not exists public.profiles (
  id         uuid primary key references auth.users(id) on delete cascade,
  nama       text not null,
  no_hp      text not null unique,
  email      text,
  foto_url   text,
  aktif      boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.user_roles (
  user_id uuid not null references public.profiles(id) on delete cascade,
  role    public.app_role not null,
  primary key (user_id, role)
);

-- ---------------------------------------------------------------------
-- Master data
-- ---------------------------------------------------------------------
create table if not exists public.areas (
  id         uuid primary key default gen_random_uuid(),
  nama       text not null unique,
  kode       text,
  keterangan text,
  created_at timestamptz not null default now()
);

create table if not exists public.area_petugas (
  area_id uuid not null references public.areas(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  primary key (area_id, user_id)
);

create table if not exists public.golongan (
  id         uuid primary key default gen_random_uuid(),
  kode       text not null unique,
  nama       text not null,
  min_pakai  numeric(12,3) not null default 0 check (min_pakai >= 0),
  aktif      boolean not null default true,
  created_at timestamptz not null default now()
);

-- Tarif progresif: pemakaian di rentang (batas_bawah, batas_atas] dikenai harga_per_m3
create table if not exists public.tarif_level (
  id           uuid primary key default gen_random_uuid(),
  golongan_id  uuid not null references public.golongan(id) on delete cascade,
  urutan       int not null,
  batas_bawah  numeric(12,3) not null default 0 check (batas_bawah >= 0),
  batas_atas   numeric(12,3) check (batas_atas is null or batas_atas > batas_bawah),
  harga_per_m3 numeric(14,2) not null check (harga_per_m3 >= 0),
  unique (golongan_id, urutan)
);

-- Biaya Non Air (abonemen/beban tetap) per golongan atau per area
create table if not exists public.biaya_non_air (
  id          uuid primary key default gen_random_uuid(),
  golongan_id uuid references public.golongan(id) on delete cascade,
  area_id     uuid references public.areas(id) on delete cascade,
  nama        text not null,
  nominal     numeric(14,2) not null check (nominal >= 0),
  aktif       boolean not null default true,
  check (golongan_id is not null or area_id is not null)
);

-- Daftar jenis biaya lain (pasang baru, ganti meter, sambung kembali, ...)
create table if not exists public.biaya_lain_master (
  id              uuid primary key default gen_random_uuid(),
  nama            text not null unique,
  nominal_default numeric(14,2) not null default 0
);

-- ---------------------------------------------------------------------
-- Pelanggan
-- ---------------------------------------------------------------------
create sequence if not exists public.pelanggan_seq;

create table if not exists public.pelanggan (
  id            uuid primary key default gen_random_uuid(),
  no_pelanggan  text not null unique,
  nama          text not null,
  alamat        text,
  no_hp         text,
  area_id       uuid not null references public.areas(id),
  golongan_id   uuid not null references public.golongan(id),
  no_seri_meter text,
  meter_awal    numeric(12,3) not null default 0 check (meter_awal >= 0),
  tgl_pasang    date,
  lat           double precision,
  lng           double precision,
  status        text not null default 'aktif' check (status in ('aktif','nonaktif','putus')),
  catatan       text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists pelanggan_area_idx on public.pelanggan(area_id);

-- ---------------------------------------------------------------------
-- Periode & catat meter
-- ---------------------------------------------------------------------
create table if not exists public.periode (
  id           uuid primary key default gen_random_uuid(),
  tahun        int not null check (tahun between 2000 and 2100),
  bulan        int not null check (bulan between 1 and 12),
  jatuh_tempo  date not null,
  status       text not null default 'publish' check (status in ('draft','publish','ditutup')),
  created_at   timestamptz not null default now(),
  unique (tahun, bulan)
);

create table if not exists public.catat_meter (
  id               uuid primary key default gen_random_uuid(),
  periode_id       uuid not null references public.periode(id) on delete cascade,
  pelanggan_id     uuid not null references public.pelanggan(id),
  meter_awal       numeric(12,3) not null,
  meter_akhir      numeric(12,3) not null check (meter_akhir >= 0),
  ganti_meter      boolean not null default false,
  meter_lama_akhir numeric(12,3),   -- angka terakhir meter lama (jika ganti meter)
  meter_baru_awal  numeric(12,3),   -- angka awal meter baru (jika ganti meter)
  pemakaian        numeric(12,3) generated always as (
    case when ganti_meter
      then (coalesce(meter_lama_akhir, meter_awal) - meter_awal) + (meter_akhir - coalesce(meter_baru_awal, 0))
      else meter_akhir - meter_awal end
  ) stored,
  foto_path        text,
  catatan          text,
  petugas_id       uuid references public.profiles(id),
  dicatat_at       timestamptz not null default now(),
  status           text not null default 'ok' check (status in ('ok','perlu_konfirmasi','dikonfirmasi','ditolak')),
  alasan_status    text,
  client_id        uuid unique,      -- id dari HP, mencegah data ganda saat sinkron offline
  unique (periode_id, pelanggan_id),
  constraint pemakaian_tidak_negatif check (
    case when ganti_meter
      then (coalesce(meter_lama_akhir, meter_awal) - meter_awal) >= 0 and (meter_akhir - coalesce(meter_baru_awal, 0)) >= 0
      else meter_akhir >= meter_awal end
  )
);
create index if not exists catat_meter_pelanggan_idx on public.catat_meter(pelanggan_id);

-- ---------------------------------------------------------------------
-- Tagihan & pembayaran
-- ---------------------------------------------------------------------
create table if not exists public.biaya_lain_pelanggan (
  id           uuid primary key default gen_random_uuid(),
  pelanggan_id uuid not null references public.pelanggan(id) on delete cascade,
  periode_id   uuid not null references public.periode(id) on delete cascade,
  nama         text not null,
  nominal      numeric(14,2) not null check (nominal >= 0),
  created_by   uuid references public.profiles(id) default auth.uid(),
  created_at   timestamptz not null default now()
);

create table if not exists public.tagihan (
  id              uuid primary key default gen_random_uuid(),
  periode_id      uuid not null references public.periode(id) on delete cascade,
  pelanggan_id    uuid not null references public.pelanggan(id),
  catat_meter_id  uuid references public.catat_meter(id) on delete set null,
  pemakaian       numeric(12,3) not null,
  pemakaian_tagih numeric(12,3) not null,
  biaya_air       numeric(14,2) not null,
  biaya_non_air   numeric(14,2) not null,
  biaya_lain      numeric(14,2) not null default 0,
  ppn             numeric(14,2) not null default 0,
  total           numeric(14,2) not null,
  rincian         jsonb not null default '{}'::jsonb,   -- snapshot tarif yang dipakai
  jatuh_tempo     date not null,
  status          text not null default 'belum_lunas' check (status in ('belum_lunas','lunas','batal')),
  lunas_at        timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (periode_id, pelanggan_id)
);
create index if not exists tagihan_pelanggan_idx on public.tagihan(pelanggan_id, status);

create sequence if not exists public.struk_seq;

create table if not exists public.pembayaran (
  id              uuid primary key default gen_random_uuid(),
  no_struk        text not null unique,
  pelanggan_id    uuid not null references public.pelanggan(id),
  total_tagihan   numeric(14,2) not null,
  denda           numeric(14,2) not null default 0,
  fee_loket       numeric(14,2) not null default 0,
  total_bayar     numeric(14,2) not null,
  metode          text not null default 'tunai' check (metode in ('tunai','transfer')),
  bukti_path      text,
  petugas_id      uuid references public.profiles(id),
  dibayar_at      timestamptz not null default now(),
  batal           boolean not null default false,
  dibatalkan_at   timestamptz,
  dibatalkan_oleh uuid references public.profiles(id),
  alasan_batal    text
);
create index if not exists pembayaran_waktu_idx on public.pembayaran(dibayar_at);

create table if not exists public.pembayaran_detail (
  pembayaran_id uuid not null references public.pembayaran(id) on delete cascade,
  tagihan_id    uuid not null references public.tagihan(id),
  nominal       numeric(14,2) not null,
  denda         numeric(14,2) not null default 0,
  primary key (pembayaran_id, tagihan_id)
);

-- ---------------------------------------------------------------------
-- Keuangan
-- ---------------------------------------------------------------------
create table if not exists public.kas (
  id         uuid primary key default gen_random_uuid(),
  tanggal    date not null default ((now() at time zone 'Asia/Makassar')::date),
  jenis      text not null check (jenis in ('masuk','keluar')),
  kategori   text not null,
  uraian     text,
  nominal    numeric(14,2) not null check (nominal > 0),
  nota_path  text,
  dibuat_oleh uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now()
);

create table if not exists public.setoran (
  id           uuid primary key default gen_random_uuid(),
  petugas_id   uuid not null references public.profiles(id),
  tanggal      date not null default ((now() at time zone 'Asia/Makassar')::date),
  nominal      numeric(14,2) not null check (nominal > 0),
  diterima_oleh uuid references public.profiles(id) default auth.uid(),
  catatan      text,
  created_at   timestamptz not null default now()
);

create table if not exists public.penagihan_log (
  id           uuid primary key default gen_random_uuid(),
  pelanggan_id uuid not null references public.pelanggan(id) on delete cascade,
  status       text not null check (status in ('diingatkan','janji_bayar','putus_sementara','lainnya')),
  catatan      text,
  petugas_id   uuid references public.profiles(id) default auth.uid(),
  created_at   timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Log perubahan
-- ---------------------------------------------------------------------
create table if not exists public.audit_logs (
  id         bigserial primary key,
  user_id    uuid,
  tabel      text not null,
  aksi       text not null,
  record_id  text,
  data_lama  jsonb,
  data_baru  jsonb,
  created_at timestamptz not null default now()
);
create index if not exists audit_logs_waktu_idx on public.audit_logs(created_at desc);

-- ---------------------------------------------------------------------
-- Tambahan v1.1 (tunggakan awal, cicilan, rute, meter induk, rekap lama)
-- ---------------------------------------------------------------------
alter table public.tagihan add column if not exists jenis text not null default 'air';
alter table public.tagihan add column if not exists terbayar numeric(14,2) not null default 0;
alter table public.tagihan add column if not exists denda_terbayar numeric(14,2) not null default 0;
alter table public.tagihan add column if not exists tanpa_denda boolean not null default false;
alter table public.tagihan add column if not exists keterangan text;
do $$ begin
  alter table public.tagihan add constraint tagihan_jenis_check check (jenis in ('air', 'saldo_awal'));
exception when duplicate_object then null; end $$;
alter table public.tagihan drop constraint if exists tagihan_periode_id_pelanggan_id_key;
create unique index if not exists tagihan_periode_pelanggan_jenis_key on public.tagihan (periode_id, pelanggan_id, jenis);


alter table public.pelanggan add column if not exists urutan int;
alter table public.settings add column if not exists izinkan_cicilan boolean not null default false;

create table if not exists public.meter_induk (
  periode_id  uuid primary key references public.periode(id) on delete cascade,
  angka_awal  numeric(14,3) not null,
  angka_akhir numeric(14,3) not null,
  volume      numeric(14,3) generated always as (angka_akhir - angka_awal) stored,
  catatan     text,
  updated_at  timestamptz not null default now(),
  check (angka_akhir >= angka_awal)
);

create table if not exists public.rekap_historis (
  tahun         int not null check (tahun between 2000 and 2100),
  bulan         int not null check (bulan between 1 and 12),
  transaksi     int not null default 0,
  total_bayar   numeric(14,2) not null default 0,
  total_tagihan numeric(14,2) not null default 0,
  total_m3      numeric(14,3) not null default 0,
  catatan       text,
  primary key (tahun, bulan)
);

