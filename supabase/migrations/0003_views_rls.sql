-- =====================================================================
-- 0003: View, Row Level Security, hak akses
-- =====================================================================

-- ---------------------------------------------------------------------
-- View (security_invoker → tetap tunduk pada RLS pemanggil)
-- ---------------------------------------------------------------------
create or replace view public.v_users with (security_invoker = true) as
select p.*, coalesce(array_agg(ur.role order by ur.role) filter (where ur.role is not null), '{}') as roles
  from public.profiles p left join public.user_roles ur on ur.user_id = p.id
 group by p.id;

drop view if exists public.v_pelanggan;
create view public.v_pelanggan with (security_invoker = true) as
select pl.*, a.nama as area_nama, g.nama as golongan_nama, g.kode as golongan_kode
  from public.pelanggan pl
  join public.areas a on a.id = pl.area_id
  join public.golongan g on g.id = pl.golongan_id;

create or replace view public.v_areas with (security_invoker = true) as
select a.*,
       (select count(*) from public.pelanggan pl where pl.area_id = a.id and pl.status = 'aktif') as jumlah_pelanggan,
       (select coalesce(json_agg(json_build_object('id', p.id, 'nama', p.nama) order by p.nama), '[]'::json)
          from public.area_petugas ap join public.profiles p on p.id = ap.user_id where ap.area_id = a.id) as petugas
  from public.areas a;

create or replace view public.v_golongan with (security_invoker = true) as
select g.*,
       (select count(*) from public.tarif_level t where t.golongan_id = g.id) as jumlah_level,
       (select count(*) from public.biaya_non_air b where b.golongan_id = g.id and b.aktif) as jumlah_bna,
       (select count(*) from public.pelanggan pl where pl.golongan_id = g.id and pl.status = 'aktif') as jumlah_pelanggan
  from public.golongan g;

create or replace view public.v_catat_meter with (security_invoker = true) as
select cm.*, pl.no_pelanggan, pl.nama as pelanggan_nama, pl.alamat, pl.area_id, a.nama as area_nama,
       p.tahun, p.bulan, pr.nama as petugas_nama
  from public.catat_meter cm
  join public.pelanggan pl on pl.id = cm.pelanggan_id
  join public.areas a on a.id = pl.area_id
  join public.periode p on p.id = cm.periode_id
  left join public.profiles pr on pr.id = cm.petugas_id;

drop view if exists public.v_tagihan;
create view public.v_tagihan with (security_invoker = true) as
select t.*, t.total - t.terbayar as sisa, pl.no_pelanggan, pl.nama as pelanggan_nama, pl.alamat, pl.no_hp, pl.area_id,
       a.nama as area_nama, p.tahun, p.bulan
  from public.tagihan t
  join public.pelanggan pl on pl.id = t.pelanggan_id
  join public.areas a on a.id = pl.area_id
  join public.periode p on p.id = t.periode_id;

drop view if exists public.v_rekap_periode;
create view public.v_rekap_periode with (security_invoker = true) as
select p.*,
       greatest(count(distinct cm.id) filter (where cm.status <> 'ditolak'),
                (select count(*) from public.pelanggan pl where pl.status = 'aktif'
                  and pl.created_at < (make_date(p.tahun, p.bulan, 1) + interval '1 month'))) as pelanggan_aktif,
       count(distinct cm.id) filter (where cm.status <> 'ditolak') as tercatat,
       count(distinct cm.id) filter (where cm.status = 'perlu_konfirmasi') as perlu_konfirmasi,
       coalesce(sum(cm.pemakaian) filter (where cm.status <> 'ditolak'), 0) as total_m3,
       (select coalesce(sum(total), 0) from public.tagihan t where t.periode_id = p.id and t.status <> 'batal' and t.jenis = 'air') as total_tagihan,
       (select count(*) from public.tagihan t where t.periode_id = p.id and t.status = 'lunas' and t.jenis = 'air') as jumlah_lunas,
       (select coalesce(sum(total), 0) from public.tagihan t where t.periode_id = p.id and t.status = 'lunas' and t.jenis = 'air') as total_lunas,
       (select count(*) from public.tagihan t where t.periode_id = p.id and t.jenis = 'saldo_awal' and t.status <> 'batal') as jumlah_saldo_awal
  from public.periode p
  left join public.catat_meter cm on cm.periode_id = p.id
 group by p.id;

drop view if exists public.v_tunggakan;
create view public.v_tunggakan with (security_invoker = true) as
select pl.id as pelanggan_id, pl.no_pelanggan, pl.nama, pl.alamat, pl.no_hp, pl.area_id, a.nama as area_nama,
       count(t.id) as jumlah_bulan, sum(t.total - t.terbayar) as total_tunggakan, min(t.jatuh_tempo) as jatuh_tempo_tertua,
       (select pg.status from public.penagihan_log pg where pg.pelanggan_id = pl.id order by pg.created_at desc limit 1) as status_penagihan,
       (select pg.created_at from public.penagihan_log pg where pg.pelanggan_id = pl.id order by pg.created_at desc limit 1) as terakhir_ditagih
  from public.tagihan t
  join public.pelanggan pl on pl.id = t.pelanggan_id
  join public.areas a on a.id = pl.area_id
 where t.status = 'belum_lunas' and t.jatuh_tempo < public.today_wita()
 group by pl.id, a.nama;

create or replace view public.v_pembayaran with (security_invoker = true) as
select b.*, pl.no_pelanggan, pl.nama as pelanggan_nama, pl.area_id, pr.nama as petugas_nama,
       extract(year from b.dibayar_at at time zone 'Asia/Makassar')::int as tahun,
       extract(month from b.dibayar_at at time zone 'Asia/Makassar')::int as bulan,
       (b.dibayar_at at time zone 'Asia/Makassar')::date as tanggal,
       (select string_agg(lpad(p.bulan::text, 2, '0') || '/' || p.tahun, ', ' order by p.tahun, p.bulan)
          from public.pembayaran_detail d join public.tagihan t on t.id = d.tagihan_id
          join public.periode p on p.id = t.periode_id where d.pembayaran_id = b.id) as periode_dibayar
  from public.pembayaran b
  join public.pelanggan pl on pl.id = b.pelanggan_id
  left join public.profiles pr on pr.id = b.petugas_id;

create or replace view public.v_rekap_pembayaran_bulanan with (security_invoker = true) as
select extract(year from dibayar_at at time zone 'Asia/Makassar')::int as tahun,
       extract(month from dibayar_at at time zone 'Asia/Makassar')::int as bulan,
       count(*) as jumlah, sum(total_bayar) as total, sum(denda) as denda, sum(fee_loket) as fee_loket
  from public.pembayaran where not batal
 group by 1, 2;

-- Kas = input manual + pembayaran pelanggan (otomatis)
create or replace view public.v_kas with (security_invoker = true) as
select k.id, k.tanggal, k.jenis, k.kategori, k.uraian, k.nominal, k.nota_path, false as otomatis, k.created_at
  from public.kas k
union all
select b.id, (b.dibayar_at at time zone 'Asia/Makassar')::date, 'masuk', 'Pembayaran air',
       pl.no_pelanggan || ' · ' || pl.nama || ' · ' || b.no_struk, b.total_bayar, null, true, b.dibayar_at
  from public.pembayaran b join public.pelanggan pl on pl.id = b.pelanggan_id
 where not b.batal;

create or replace view public.v_setoran_petugas with (security_invoker = true) as
select pr.id as petugas_id, pr.nama,
       coalesce((select sum(total_bayar) from public.pembayaran b where b.petugas_id = pr.id and not b.batal), 0) as diterima,
       coalesce((select sum(nominal) from public.setoran s where s.petugas_id = pr.id), 0) as disetor
  from public.profiles pr
 where exists (select 1 from public.pembayaran b where b.petugas_id = pr.id)
    or exists (select 1 from public.setoran s where s.petugas_id = pr.id);

create or replace view public.v_kehilangan_air with (security_invoker = true) as
select p.id as periode_id, p.tahun, p.bulan, mi.angka_awal, mi.angka_akhir, mi.volume as produksi,
       coalesce((select sum(cm.pemakaian) from public.catat_meter cm where cm.periode_id = p.id and cm.status <> 'ditolak'), 0) as terjual,
       (select count(*) from public.catat_meter cm where cm.periode_id = p.id and cm.status <> 'ditolak') as tercatat
  from public.periode p join public.meter_induk mi on mi.periode_id = p.id;

create or replace view public.v_audit_logs with (security_invoker = true) as
select l.*, p.nama as user_nama from public.audit_logs l left join public.profiles p on p.id = l.user_id;

-- ---------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['organization','settings','profiles','user_roles','areas','area_petugas','golongan',
                           'tarif_level','biaya_non_air','biaya_lain_master','pelanggan','periode','catat_meter',
                           'biaya_lain_pelanggan','tagihan','pembayaran','pembayaran_detail','kas','setoran',
                           'penagihan_log','audit_logs','meter_induk','rekap_historis'] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- helper untuk membuat ulang policy dengan aman
create or replace function pg_temp.reset_policies(p_table text) returns void language plpgsql as $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname = 'public' and tablename = p_table loop
    execute format('drop policy %I on public.%I', r.policyname, p_table);
  end loop;
end $$;

-- Tabel yang boleh DIBACA semua pengguna aktif, DIUBAH hanya administrator
do $$
declare t text;
begin
  foreach t in array array['organization','settings','user_roles','areas','area_petugas','golongan',
                           'tarif_level','biaya_non_air','biaya_lain_master','periode',
                           'meter_induk','rekap_historis'] loop
    perform pg_temp.reset_policies(t);
    execute format('create policy baca on public.%I for select to authenticated using (public.is_active_user())', t);
    execute format('create policy tulis_admin on public.%I for all to authenticated using (public.is_admin()) with check (public.is_admin())', t);
  end loop;
end $$;

-- profiles
select pg_temp.reset_policies('profiles');
create policy baca on public.profiles for select to authenticated using (public.is_active_user() or id = auth.uid());
create policy ubah_sendiri on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
create policy admin on public.profiles for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- pelanggan
select pg_temp.reset_policies('pelanggan');
create policy baca on public.pelanggan for select to authenticated using (public.is_active_user());
create policy tambah on public.pelanggan for insert to authenticated
  with check (public.has_any_role(array['administrator','kelola_pelanggan']::public.app_role[]));
create policy ubah on public.pelanggan for update to authenticated
  using (public.has_any_role(array['administrator','kelola_pelanggan']::public.app_role[]))
  with check (public.has_any_role(array['administrator','kelola_pelanggan']::public.app_role[]));
create policy hapus on public.pelanggan for delete to authenticated using (public.is_admin());

-- catat_meter: petugas hanya untuk pelanggan di area yang ditugaskan
select pg_temp.reset_policies('catat_meter');
create policy baca on public.catat_meter for select to authenticated using (public.is_active_user());
create policy tambah on public.catat_meter for insert to authenticated
  with check (public.is_admin() or (public.has_role('catat_meter') and public.is_petugas_pelanggan(pelanggan_id)));
create policy ubah on public.catat_meter for update to authenticated
  using (public.is_admin() or (public.has_role('catat_meter') and public.is_petugas_pelanggan(pelanggan_id)))
  with check (public.is_admin() or (public.has_role('catat_meter') and public.is_petugas_pelanggan(pelanggan_id)));
create policy hapus on public.catat_meter for delete to authenticated using (public.is_admin());

-- biaya lain per pelanggan
select pg_temp.reset_policies('biaya_lain_pelanggan');
create policy baca on public.biaya_lain_pelanggan for select to authenticated using (public.is_active_user());
create policy tulis on public.biaya_lain_pelanggan for all to authenticated
  using (public.has_any_role(array['administrator','kelola_pelanggan','keuangan']::public.app_role[]))
  with check (public.has_any_role(array['administrator','kelola_pelanggan','keuangan']::public.app_role[]));

-- tagihan: hanya dibaca; ditulis lewat fungsi (security definer)
select pg_temp.reset_policies('tagihan');
create policy baca on public.tagihan for select to authenticated using (public.is_active_user());

-- pembayaran
select pg_temp.reset_policies('pembayaran');
create policy baca on public.pembayaran for select to authenticated
  using (public.has_any_role(array['administrator','keuangan','laporan','mitra_loket','penagihan']::public.app_role[]));
select pg_temp.reset_policies('pembayaran_detail');
create policy baca on public.pembayaran_detail for select to authenticated
  using (public.has_any_role(array['administrator','keuangan','laporan','mitra_loket','penagihan']::public.app_role[]));

-- kas & setoran
select pg_temp.reset_policies('kas');
create policy baca on public.kas for select to authenticated
  using (public.has_any_role(array['administrator','keuangan','laporan']::public.app_role[]));
create policy tulis on public.kas for all to authenticated
  using (public.has_any_role(array['administrator','keuangan']::public.app_role[]))
  with check (public.has_any_role(array['administrator','keuangan']::public.app_role[]));

select pg_temp.reset_policies('setoran');
create policy baca on public.setoran for select to authenticated
  using (public.has_any_role(array['administrator','keuangan','laporan']::public.app_role[]) or petugas_id = auth.uid());
create policy tulis on public.setoran for all to authenticated
  using (public.has_any_role(array['administrator','keuangan']::public.app_role[]))
  with check (public.has_any_role(array['administrator','keuangan']::public.app_role[]));

-- penagihan
select pg_temp.reset_policies('penagihan_log');
create policy baca on public.penagihan_log for select to authenticated using (public.is_active_user());
create policy tambah on public.penagihan_log for insert to authenticated
  with check (public.has_any_role(array['administrator','penagihan','keuangan']::public.app_role[]));
create policy hapus on public.penagihan_log for delete to authenticated using (public.is_admin());

-- audit: hanya admin yang membaca, tidak ada yang boleh mengubah
select pg_temp.reset_policies('audit_logs');
create policy baca on public.audit_logs for select to authenticated using (public.is_admin());

-- ---------------------------------------------------------------------
-- Hak akses objek
-- ---------------------------------------------------------------------
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
revoke all on all tables in schema public from anon;

-- Fungsi: cabut dari publik, lalu buka satu per satu
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
revoke execute on function public._buat_auth_user(text, text, text, public.app_role[], text) from authenticated;
revoke execute on function public.bootstrap_admin(text, text, text) from authenticated;
revoke execute on function public.upsert_tagihan(uuid) from authenticated;
grant execute on function public.info_publik() to anon;
grant execute on function public.cek_tagihan_publik(text, text) to anon;
