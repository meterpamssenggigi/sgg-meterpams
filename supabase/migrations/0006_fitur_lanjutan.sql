-- =====================================================================
-- 0006: Fitur lanjutan
--   - tunggakan awal dari aplikasi lama (tagihan jenis "saldo_awal")
--   - pembayaran sebagian (cicilan)
--   - urutan rute catat meter
--   - meter induk & laporan kehilangan air
--   - rekap pembayaran dari aplikasi lama (laporan tahunan)
-- Aman dijalankan berkali-kali. Jalankan setelah 0001–0005.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Kolom & tabel baru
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

-- isi kolom terbayar untuk data yang sudah ada (dari rincian pembayaran yang sah)
update public.tagihan t set
  terbayar = coalesce(x.pokok, 0), denda_terbayar = coalesce(x.denda, 0)
from (select d.tagihan_id, sum(d.nominal) pokok, sum(d.denda) denda
        from public.pembayaran_detail d join public.pembayaran b on b.id = d.pembayaran_id
       where not b.batal group by d.tagihan_id) x
where x.tagihan_id = t.id and t.terbayar = 0 and t.denda_terbayar = 0;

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

alter table public.meter_induk enable row level security;
alter table public.rekap_historis enable row level security;
drop policy if exists baca on public.meter_induk;
drop policy if exists tulis_admin on public.meter_induk;
create policy baca on public.meter_induk for select to authenticated using (public.is_active_user());
create policy tulis_admin on public.meter_induk for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists baca on public.rekap_historis;
drop policy if exists tulis_admin on public.rekap_historis;
create policy baca on public.rekap_historis for select to authenticated using (public.is_active_user());
create policy tulis_admin on public.rekap_historis for all to authenticated using (public.is_admin()) with check (public.is_admin());

do $$
declare t text;
begin
  foreach t in array array['meter_induk', 'rekap_historis'] loop
    execute format('drop trigger if exists audit_%1$s on public.%1$I', t);
    execute format('create trigger audit_%1$s after insert or update or delete on public.%1$I
                    for each row execute function public.trg_audit()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Perhitungan tagihan air (hanya jenis 'air'; tidak menimpa tagihan yang sudah dibayar)
-- ---------------------------------------------------------------------
create or replace function public.upsert_tagihan(p_catat uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  c catat_meter; pel pelanggan; g golongan; per periode; s settings; r record; ex tagihan;
  v_tagih numeric; v_q numeric; v_air numeric := 0; v_levels jsonb := '[]'::jsonb;
  v_bna numeric; v_bna_items jsonb; v_lain numeric; v_lain_items jsonb;
  v_sub numeric; v_ppn numeric; v_id uuid;
begin
  select * into c from catat_meter where id = p_catat;
  if not found then return null; end if;
  select * into pel from pelanggan where id = c.pelanggan_id;
  select * into g from golongan where id = pel.golongan_id;
  select * into per from periode where id = c.periode_id;
  select * into s from settings where id = 1;

  select * into ex from tagihan where periode_id = c.periode_id and pelanggan_id = c.pelanggan_id and jenis = 'air';
  if found and (ex.status = 'lunas' or ex.terbayar > 0) then return ex.id; end if;

  v_tagih := greatest(c.pemakaian, g.min_pakai);
  for r in select * from tarif_level where golongan_id = g.id order by batas_bawah loop
    v_q := greatest(0, least(v_tagih, coalesce(r.batas_atas, v_tagih)) - r.batas_bawah);
    if v_q > 0 then
      v_air := v_air + v_q * r.harga_per_m3;
      v_levels := v_levels || jsonb_build_object(
        'urutan', r.urutan, 'dari', r.batas_bawah, 'sampai', r.batas_atas,
        'harga', r.harga_per_m3, 'volume', v_q, 'subtotal', round(v_q * r.harga_per_m3));
    end if;
  end loop;
  v_air := round(v_air);

  select coalesce(sum(nominal), 0), coalesce(jsonb_agg(jsonb_build_object('nama', nama, 'nominal', nominal)), '[]'::jsonb)
    into v_bna, v_bna_items
    from biaya_non_air where aktif and (golongan_id = pel.golongan_id or area_id = pel.area_id);

  select coalesce(sum(nominal), 0), coalesce(jsonb_agg(jsonb_build_object('nama', nama, 'nominal', nominal)), '[]'::jsonb)
    into v_lain, v_lain_items
    from biaya_lain_pelanggan where pelanggan_id = c.pelanggan_id and periode_id = c.periode_id;

  v_sub := v_air + v_bna + v_lain;
  v_ppn := round(v_sub * s.ppn_persen / 100);

  insert into tagihan as t (periode_id, pelanggan_id, jenis, catat_meter_id, pemakaian, pemakaian_tagih,
                            biaya_air, biaya_non_air, biaya_lain, ppn, total, rincian, jatuh_tempo, status)
  values (c.periode_id, c.pelanggan_id, 'air', c.id, c.pemakaian, v_tagih, v_air, v_bna, v_lain, v_ppn, v_sub + v_ppn,
          jsonb_build_object('golongan', g.nama, 'min_pakai', g.min_pakai, 'tarif', v_levels,
                             'non_air', v_bna_items, 'lain', v_lain_items, 'ppn_persen', s.ppn_persen,
                             'meter_awal', c.meter_awal, 'meter_akhir', c.meter_akhir, 'ganti_meter', c.ganti_meter),
          per.jatuh_tempo, 'belum_lunas')
  on conflict (periode_id, pelanggan_id, jenis) do update set
    catat_meter_id = excluded.catat_meter_id, pemakaian = excluded.pemakaian,
    pemakaian_tagih = excluded.pemakaian_tagih, biaya_air = excluded.biaya_air,
    biaya_non_air = excluded.biaya_non_air, biaya_lain = excluded.biaya_lain,
    ppn = excluded.ppn, total = excluded.total, rincian = excluded.rincian,
    jatuh_tempo = excluded.jatuh_tempo, status = 'belum_lunas', updated_at = now()
  returning t.id into v_id;
  return v_id;
end $$;

create or replace function public.trg_catat_meter_before() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_per periode; s settings; v_admin boolean := public.is_admin();
  v_prev numeric; v_avg numeric; v_pakai numeric; v_key int;
begin
  select * into s from settings where id = 1;

  if tg_op = 'DELETE' then
    if exists (select 1 from tagihan where catat_meter_id = old.id and (status = 'lunas' or terbayar > 0)) then
      raise exception 'Tagihan untuk catatan ini sudah (sebagian) dibayar; batalkan pembayaran terlebih dahulu';
    end if;
    update tagihan set status = 'batal', updated_at = now()
     where catat_meter_id = old.id and status = 'belum_lunas';
    return old;
  end if;

  select * into v_per from periode where id = new.periode_id;
  if v_per.status = 'ditutup' then
    raise exception 'Periode %/% sudah ditutup', v_per.bulan, v_per.tahun;
  end if;
  v_key := v_per.tahun * 12 + v_per.bulan;

  if tg_op = 'UPDATE' then
    new.periode_id := old.periode_id;
    new.pelanggan_id := old.pelanggan_id;
    if exists (select 1 from tagihan where catat_meter_id = old.id and (status = 'lunas' or terbayar > 0))
       and (new.meter_akhir is distinct from old.meter_akhir or new.meter_awal is distinct from old.meter_awal
            or new.ganti_meter is distinct from old.ganti_meter) then
      raise exception 'Tagihan untuk catatan ini sudah (sebagian) dibayar; batalkan pembayaran terlebih dahulu';
    end if;
    if not v_admin then
      new.meter_awal := old.meter_awal;
      new.petugas_id := old.petugas_id;
      if new.status is distinct from old.status and new.status in ('dikonfirmasi', 'ditolak') then
        raise exception 'Hanya administrator yang dapat mengonfirmasi atau menolak catatan';
      end if;
      -- angka berubah → status dievaluasi ulang; selain itu petugas tidak boleh mengubah status
      if new.meter_akhir is distinct from old.meter_akhir or new.ganti_meter is distinct from old.ganti_meter
         or new.meter_lama_akhir is distinct from old.meter_lama_akhir
         or new.meter_baru_awal is distinct from old.meter_baru_awal then
        new.status := 'ok';
      else
        new.status := old.status;
      end if;
    end if;
  else
    select cm.meter_akhir into v_prev
      from catat_meter cm join periode p on p.id = cm.periode_id
     where cm.pelanggan_id = new.pelanggan_id and cm.status <> 'ditolak'
       and (p.tahun * 12 + p.bulan) < v_key
     order by p.tahun * 12 + p.bulan desc limit 1;
    if not v_admin or new.meter_awal is null then
      new.meter_awal := coalesce(v_prev, (select meter_awal from pelanggan where id = new.pelanggan_id));
    end if;
    if not v_admin or new.petugas_id is null then new.petugas_id := auth.uid(); end if;
    if not v_admin then new.status := 'ok'; end if;
  end if;

  if s.wajib_foto and new.foto_path is null and not v_admin then
    raise exception 'Foto meter wajib diunggah (pengaturan "Wajib foto saat catat meter" aktif)';
  end if;

  if not new.ganti_meter and new.meter_akhir < new.meter_awal then
    raise exception 'Angka meter (%) lebih kecil dari angka bulan lalu (%). Centang "Ganti meter / meter reset" bila meter diganti.',
      new.meter_akhir, new.meter_awal;
  end if;
  if new.ganti_meter and (new.meter_lama_akhir is null or new.meter_baru_awal is null) then
    raise exception 'Isi angka terakhir meter lama dan angka awal meter baru';
  end if;

  if new.status in ('ok', 'perlu_konfirmasi')
     and (tg_op = 'INSERT' or new.meter_akhir is distinct from old.meter_akhir
          or new.ganti_meter is distinct from old.ganti_meter
          or new.meter_lama_akhir is distinct from old.meter_lama_akhir
          or new.meter_baru_awal is distinct from old.meter_baru_awal) then
    v_pakai := case when new.ganti_meter
      then (new.meter_lama_akhir - new.meter_awal) + (new.meter_akhir - new.meter_baru_awal)
      else new.meter_akhir - new.meter_awal end;
    select avg(x.pemakaian) into v_avg from (
      select cm.pemakaian from catat_meter cm join periode p on p.id = cm.periode_id
       where cm.pelanggan_id = new.pelanggan_id and cm.status <> 'ditolak'
         and (p.tahun * 12 + p.bulan) < v_key
       order by p.tahun * 12 + p.bulan desc limit 3) x;

    if new.ganti_meter then
      new.status := 'perlu_konfirmasi'; new.alasan_status := 'Ganti meter / meter reset';
    elsif v_avg > 0 and v_pakai > v_avg * s.anomali_faktor and v_pakai - v_avg >= 5 then
      new.status := 'perlu_konfirmasi';
      new.alasan_status := format('Pemakaian %s m³ jauh di atas rata-rata 3 bulan (%s m³)',
                                  round(v_pakai, 1), round(v_avg, 1));
    elsif v_pakai = 0 and coalesce(v_avg, 0) > 0 then
      new.status := 'perlu_konfirmasi'; new.alasan_status := 'Pemakaian 0 m³ (biasanya ada pemakaian)';
    else
      new.status := 'ok'; new.alasan_status := null;
    end if;
  end if;
  return new;
end $$;

create or replace function public.trg_catat_meter_after() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_status text;
begin
  select status into v_status from periode where id = new.periode_id;
  if new.status in ('ok', 'dikonfirmasi') then
    if v_status = 'publish' then perform public.upsert_tagihan(new.id); end if;
  else
    update tagihan set status = 'batal', updated_at = now()
     where catat_meter_id = new.id and status = 'belum_lunas' and terbayar = 0;
  end if;
  return new;
end $$;

create or replace function public.trg_biaya_lain_after() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_pel uuid := coalesce(new.pelanggan_id, old.pelanggan_id);
        v_per uuid := coalesce(new.periode_id, old.periode_id); v_catat uuid;
begin
  if exists (select 1 from tagihan where pelanggan_id = v_pel and periode_id = v_per and jenis = 'air'
              and (status = 'lunas' or terbayar > 0)) then
    raise exception 'Tagihan pelanggan pada periode ini sudah (sebagian) dibayar';
  end if;
  select cm.id into v_catat from catat_meter cm join periode p on p.id = cm.periode_id
   where cm.pelanggan_id = v_pel and cm.periode_id = v_per
     and cm.status in ('ok', 'dikonfirmasi') and p.status = 'publish';
  if v_catat is not null then perform public.upsert_tagihan(v_catat); end if;
  return null;
end $$;

create or replace function public.batalkan_terbit(p_periode uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Hanya administrator'; end if;
  if exists (select 1 from tagihan where periode_id = p_periode and jenis = 'air' and (status = 'lunas' or terbayar > 0)) then
    raise exception 'Sudah ada tagihan yang (sebagian) dibayar pada periode ini; batalkan pembayarannya terlebih dahulu';
  end if;
  delete from tagihan t where t.periode_id = p_periode and t.jenis = 'air'
     and not exists (select 1 from pembayaran_detail d where d.tagihan_id = t.id);
  update tagihan set status = 'batal', updated_at = now() where periode_id = p_periode and jenis = 'air';
  update periode set status = 'draft' where id = p_periode;
end $$;

create or replace function public.hapus_periode(p_periode uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Hanya administrator'; end if;
  if exists (select 1 from pembayaran_detail d join tagihan t on t.id = d.tagihan_id where t.periode_id = p_periode) then
    raise exception 'Periode ini sudah memiliki pembayaran sehingga tidak bisa dihapus';
  end if;
  if exists (select 1 from tagihan where periode_id = p_periode and jenis = 'saldo_awal') then
    raise exception 'Periode ini berisi tunggakan awal dari aplikasi lama; hapus tunggakan awal tersebut terlebih dahulu';
  end if;
  delete from tagihan where periode_id = p_periode;
  delete from catat_meter where periode_id = p_periode;
  delete from periode where id = p_periode;
end $$;

-- ---------------------------------------------------------------------
-- Denda: dikurangi denda yang sudah dibayar; 0 untuk tagihan "tanpa denda"
-- ---------------------------------------------------------------------
create or replace function public.hitung_denda(p_tagihan uuid, p_tanggal date default null) returns numeric
language plpgsql stable security definer set search_path = public as $$
declare t tagihan;
begin
  select * into t from tagihan where id = p_tagihan;
  if not found or t.status <> 'belum_lunas' or t.tanpa_denda then return 0; end if;
  return greatest(0, public.hitung_denda_tanggal(t.jatuh_tempo, coalesce(p_tanggal, public.today_wita())) - t.denda_terbayar);
end $$;

drop function if exists public.tagihan_terbuka(uuid);
create function public.tagihan_terbuka(p_pelanggan uuid)
returns table (id uuid, periode_id uuid, tahun int, bulan int, jenis text, keterangan text, pemakaian numeric,
               meter_awal numeric, meter_akhir numeric, biaya_air numeric, biaya_non_air numeric, biaya_lain numeric,
               ppn numeric, total numeric, terbayar numeric, sisa numeric, jatuh_tempo date, denda numeric, rincian jsonb)
language sql stable as $$
  select t.id, t.periode_id, p.tahun, p.bulan, t.jenis, t.keterangan, t.pemakaian,
         (t.rincian->>'meter_awal')::numeric, (t.rincian->>'meter_akhir')::numeric,
         t.biaya_air, t.biaya_non_air, t.biaya_lain, t.ppn, t.total, t.terbayar, t.total - t.terbayar,
         t.jatuh_tempo, public.hitung_denda(t.id), t.rincian
    from public.tagihan t join public.periode p on p.id = t.periode_id
   where t.pelanggan_id = p_pelanggan and t.status = 'belum_lunas'
   order by p.tahun, p.bulan, (t.jenis = 'air');
$$;

-- ---------------------------------------------------------------------
-- Pembayaran (penuh atau sebagian)
-- ---------------------------------------------------------------------
create or replace function public.struk_json(p_pembayaran uuid) returns json
language plpgsql stable security definer set search_path = public as $$
declare b pembayaran; v json;
begin
  select * into b from pembayaran where id = p_pembayaran;
  if not found then raise exception 'Pembayaran tidak ditemukan'; end if;
  if not (public.has_any_role(array['administrator','keuangan','mitra_loket','laporan','penagihan']::app_role[])
          or b.petugas_id = auth.uid()) then
    raise exception 'Tidak punya akses';
  end if;
  select json_build_object(
    'pembayaran', to_json(b),
    'pelanggan', (select json_build_object('no_pelanggan', pl.no_pelanggan, 'nama', pl.nama, 'alamat', pl.alamat,
                    'no_hp', pl.no_hp, 'area', a.nama, 'golongan', g.nama)
                  from pelanggan pl join areas a on a.id = pl.area_id join golongan g on g.id = pl.golongan_id
                  where pl.id = b.pelanggan_id),
    'petugas', (select nama from profiles where id = b.petugas_id),
    'detail', (select coalesce(json_agg(json_build_object(
                  'tahun', p.tahun, 'bulan', p.bulan, 'jenis', t.jenis, 'keterangan', t.keterangan,
                  'pemakaian', t.pemakaian, 'meter_awal', t.rincian->'meter_awal', 'meter_akhir', t.rincian->'meter_akhir',
                  'biaya_air', t.biaya_air, 'biaya_non_air', t.biaya_non_air, 'biaya_lain', t.biaya_lain,
                  'ppn', t.ppn, 'total_tagihan', t.total, 'total', d.nominal, 'denda', d.denda,
                  'sisa', t.total - t.terbayar) order by p.tahun, p.bulan, (t.jenis = 'air')), '[]'::json)
               from pembayaran_detail d join tagihan t on t.id = d.tagihan_id join periode p on p.id = t.periode_id
               where d.pembayaran_id = b.id),
    'organisasi', (select json_build_object('nama', o.nama, 'area_desa', o.area_desa, 'alamat', o.alamat,
                     'kontak_wa', o.kontak_wa) from organization o where o.id = 1),
    'no_aduan', (select no_aduan from settings where id = 1)
  ) into v;
  return v;
end $$;

drop function if exists public.bayar_tagihan(uuid[], text, text);
create or replace function public.bayar_tagihan(p_tagihan_ids uuid[], p_metode text default 'tunai',
                                                p_bukti_path text default null, p_jumlah numeric default null) returns json
language plpgsql security definer set search_path = public as $$
declare
  s settings; v_ids uuid[]; v_n int; v_npel int; v_pel uuid; v_tgl date := public.today_wita();
  v_no text; v_id uuid; r record; v_denda numeric; v_pokok numeric; a_denda numeric; a_pokok numeric;
  v_sisa numeric; v_total_due numeric; v_sum_pokok numeric := 0; v_sum_denda numeric := 0;
begin
  if not public.has_any_role(array['administrator','keuangan','mitra_loket']::app_role[]) then
    raise exception 'Anda tidak memiliki akses loket pembayaran';
  end if;
  select array_agg(distinct x) into v_ids from unnest(p_tagihan_ids) x;
  if v_ids is null then raise exception 'Pilih minimal satu tagihan'; end if;
  if p_metode not in ('tunai', 'transfer') then raise exception 'Metode pembayaran tidak dikenal'; end if;

  perform 1 from tagihan where id = any(v_ids) for update;
  select count(*), count(distinct pelanggan_id), min(pelanggan_id::text)::uuid
    into v_n, v_npel, v_pel from tagihan where id = any(v_ids);
  if v_n <> cardinality(v_ids) then raise exception 'Ada tagihan yang tidak ditemukan'; end if;
  if v_npel > 1 then raise exception 'Semua tagihan harus milik satu pelanggan'; end if;
  if exists (select 1 from tagihan where id = any(v_ids) and status <> 'belum_lunas') then
    raise exception 'Ada tagihan yang sudah lunas atau dibatalkan. Muat ulang data.';
  end if;

  select * into s from settings where id = 1;
  select sum(total - terbayar + public.hitung_denda(id, v_tgl)) into v_total_due from tagihan where id = any(v_ids);
  if p_jumlah is not null then
    if p_jumlah <= 0 then raise exception 'Jumlah pembayaran harus lebih dari 0'; end if;
    if p_jumlah > v_total_due then raise exception 'Jumlah pembayaran melebihi total tagihan (%)', v_total_due; end if;
    if p_jumlah < v_total_due and not s.izinkan_cicilan then
      raise exception 'Pembayaran sebagian tidak diizinkan (aktifkan di Setting)';
    end if;
  end if;
  v_sisa := coalesce(p_jumlah, v_total_due);

  v_no := s.prefix_pelanggan || '/' || to_char(now() at time zone 'Asia/Makassar', 'YYYYMM') || '/'
          || lpad(nextval('struk_seq')::text, 6, '0');
  insert into pembayaran (no_struk, pelanggan_id, total_tagihan, denda, fee_loket, total_bayar, metode, bukti_path, petugas_id)
  values (v_no, v_pel, 0, 0, s.fee_loket, 0, p_metode, p_bukti_path, auth.uid())
  returning id into v_id;

  -- alokasi dari tagihan terlama; di tiap tagihan denda dibayar lebih dulu
  for r in select t.* from tagihan t join periode p on p.id = t.periode_id
            where t.id = any(v_ids) order by p.tahun, p.bulan, (t.jenis = 'air') loop
    exit when v_sisa <= 0;
    v_denda := public.hitung_denda(r.id, v_tgl);
    v_pokok := r.total - r.terbayar;
    a_denda := least(v_denda, v_sisa); v_sisa := v_sisa - a_denda;
    a_pokok := least(v_pokok, v_sisa); v_sisa := v_sisa - a_pokok;
    if a_denda + a_pokok > 0 then
      insert into pembayaran_detail (pembayaran_id, tagihan_id, nominal, denda) values (v_id, r.id, a_pokok, a_denda);
      update tagihan set terbayar = terbayar + a_pokok, denda_terbayar = denda_terbayar + a_denda,
             status = case when terbayar + a_pokok >= total then 'lunas' else 'belum_lunas' end,
             lunas_at = case when terbayar + a_pokok >= total then now() else null end, updated_at = now()
       where id = r.id;
      v_sum_pokok := v_sum_pokok + a_pokok; v_sum_denda := v_sum_denda + a_denda;
    end if;
  end loop;

  update pembayaran set total_tagihan = v_sum_pokok, denda = v_sum_denda,
         total_bayar = v_sum_pokok + v_sum_denda + fee_loket where id = v_id;
  return public.struk_json(v_id);
end $$;

create or replace function public.batal_pembayaran(p_pembayaran uuid, p_alasan text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Hanya administrator yang dapat membatalkan pembayaran'; end if;
  if coalesce(btrim(p_alasan), '') = '' then raise exception 'Alasan pembatalan wajib diisi'; end if;
  update pembayaran set batal = true, dibatalkan_at = now(), dibatalkan_oleh = auth.uid(), alasan_batal = p_alasan
   where id = p_pembayaran and not batal;
  if not found then raise exception 'Pembayaran tidak ditemukan atau sudah dibatalkan'; end if;
  update tagihan t set terbayar = greatest(0, t.terbayar - d.nominal),
         denda_terbayar = greatest(0, t.denda_terbayar - d.denda),
         status = case when t.terbayar - d.nominal >= t.total then 'lunas' else 'belum_lunas' end,
         lunas_at = case when t.terbayar - d.nominal >= t.total then t.lunas_at else null end, updated_at = now()
    from pembayaran_detail d
   where d.pembayaran_id = p_pembayaran and d.tagihan_id = t.id;
end $$;

-- ---------------------------------------------------------------------
-- Tunggakan awal dari aplikasi lama
--   p_rows: [{"no_pelanggan":"SGG-0001","nominal":45000,"keterangan":"Okt–Nov 2026"}, ...]
-- ---------------------------------------------------------------------
create or replace function public.import_tunggakan_awal(p_periode uuid, p_jatuh_tempo date, p_tanpa_denda boolean,
                                                        p_rows jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare r jsonb; v_pel uuid; v_nom numeric; n int := 0;
begin
  if not public.is_admin() then raise exception 'Hanya administrator'; end if;
  if not exists (select 1 from periode where id = p_periode) then raise exception 'Periode tidak ditemukan'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    select id into v_pel from pelanggan where no_pelanggan = upper(btrim(r->>'no_pelanggan'));
    if v_pel is null then raise exception 'No. pelanggan % tidak ditemukan', r->>'no_pelanggan'; end if;
    v_nom := (r->>'nominal')::numeric;
    if v_nom is null or v_nom <= 0 then raise exception 'Nominal untuk % harus lebih dari 0', r->>'no_pelanggan'; end if;
    if exists (select 1 from tagihan where periode_id = p_periode and pelanggan_id = v_pel and jenis = 'saldo_awal' and terbayar > 0) then
      raise exception 'Tunggakan awal % sudah (sebagian) dibayar sehingga tidak bisa ditimpa', r->>'no_pelanggan';
    end if;
    insert into tagihan (periode_id, pelanggan_id, jenis, pemakaian, pemakaian_tagih, biaya_air, biaya_non_air,
                         biaya_lain, ppn, total, rincian, jatuh_tempo, status, tanpa_denda, keterangan)
    values (p_periode, v_pel, 'saldo_awal', 0, 0, 0, 0, v_nom, 0, v_nom, jsonb_build_object('saldo_awal', true),
            p_jatuh_tempo, 'belum_lunas', p_tanpa_denda, nullif(btrim(r->>'keterangan'), ''))
    on conflict (periode_id, pelanggan_id, jenis) do update set
      biaya_lain = excluded.biaya_lain, total = excluded.total, jatuh_tempo = excluded.jatuh_tempo,
      tanpa_denda = excluded.tanpa_denda, keterangan = excluded.keterangan, status = 'belum_lunas', updated_at = now();
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function public.hapus_tunggakan_awal(p_tagihan uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Hanya administrator'; end if;
  if exists (select 1 from tagihan where id = p_tagihan and terbayar > 0) then
    raise exception 'Tunggakan ini sudah (sebagian) dibayar; batalkan pembayarannya terlebih dahulu';
  end if;
  delete from tagihan t where t.id = p_tagihan and t.jenis = 'saldo_awal'
     and not exists (select 1 from pembayaran_detail d where d.tagihan_id = t.id);
  if not found then
    update tagihan set status = 'batal', updated_at = now() where id = p_tagihan and jenis = 'saldo_awal';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Urutan rute catat meter
-- ---------------------------------------------------------------------
create or replace function public.simpan_urutan(p_ids uuid[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.has_any_role(array['administrator','kelola_pelanggan']::app_role[]) then
    raise exception 'Tidak punya akses';
  end if;
  update pelanggan pl set urutan = x.i from unnest(p_ids) with ordinality as x(id, i) where pl.id = x.id;
end $$;

create or replace function public.daftar_catat(p_periode uuid)
returns table (pelanggan_id uuid, no_pelanggan text, nama text, alamat text, area_id uuid, area_nama text,
               golongan_id uuid, status_pelanggan text, meter_lalu numeric, rata3 numeric,
               catat_id uuid, meter_awal numeric, meter_akhir numeric, pemakaian numeric, status text,
               alasan_status text, foto_path text, catatan text, ganti_meter boolean,
               meter_lama_akhir numeric, meter_baru_awal numeric, petugas_nama text, dicatat_at timestamptz,
               boleh_catat boolean)
language sql stable as $$
  with per as (select tahun * 12 + bulan as k from public.periode where id = p_periode)
  select pl.id, pl.no_pelanggan, pl.nama, pl.alamat, pl.area_id, a.nama, pl.golongan_id, pl.status,
         coalesce(prev.meter_akhir, pl.meter_awal), avg3.rata,
         cm.id, cm.meter_awal, cm.meter_akhir, cm.pemakaian, cm.status, cm.alasan_status, cm.foto_path, cm.catatan,
         cm.ganti_meter, cm.meter_lama_akhir, cm.meter_baru_awal, pr.nama, cm.dicatat_at,
         public.is_admin() or (public.has_role('catat_meter') and public.is_petugas_pelanggan(pl.id))
    from public.pelanggan pl
    join public.areas a on a.id = pl.area_id
    cross join per
    left join public.catat_meter cm on cm.pelanggan_id = pl.id and cm.periode_id = p_periode
    left join public.profiles pr on pr.id = cm.petugas_id
    left join lateral (
      select c.meter_akhir from public.catat_meter c join public.periode p on p.id = c.periode_id
       where c.pelanggan_id = pl.id and c.status <> 'ditolak' and p.tahun * 12 + p.bulan < per.k
       order by p.tahun * 12 + p.bulan desc limit 1) prev on true
    left join lateral (
      select avg(x.pemakaian) as rata from (
        select c.pemakaian from public.catat_meter c join public.periode p on p.id = c.periode_id
         where c.pelanggan_id = pl.id and c.status <> 'ditolak' and p.tahun * 12 + p.bulan < per.k
         order by p.tahun * 12 + p.bulan desc limit 3) x) avg3 on true
   where pl.status = 'aktif' or cm.id is not null
   order by a.nama, pl.urutan nulls last, pl.no_pelanggan;
$$;

-- ---------------------------------------------------------------------
-- Publik & dashboard
-- ---------------------------------------------------------------------
create or replace function public.cek_tagihan_publik(p_no text, p_hp4 text) returns json
language plpgsql stable security definer set search_path = public as $$
declare pel pelanggan; v json;
begin
  if not (select publik_cek_tagihan from settings where id = 1) then
    raise exception 'Layanan cek tagihan sedang tidak diaktifkan oleh pengelola';
  end if;
  select * into pel from pelanggan
   where no_pelanggan = upper(btrim(p_no))
     and right(regexp_replace(coalesce(no_hp, ''), '\D', '', 'g'), 4) = btrim(p_hp4);
  if not found then raise exception 'Data tidak ditemukan. Periksa nomor pelanggan dan 4 digit akhir nomor HP.'; end if;
  select json_build_object(
    'no_pelanggan', pel.no_pelanggan, 'nama', pel.nama,
    'area', (select nama from areas where id = pel.area_id),
    'tagihan', (select coalesce(json_agg(x order by x.tahun desc, x.bulan desc), '[]'::json) from (
        select p.tahun, p.bulan, t.jenis, t.keterangan, t.pemakaian, t.total, t.total - t.terbayar as sisa,
               t.status, t.jatuh_tempo, public.hitung_denda(t.id) as denda
          from tagihan t join periode p on p.id = t.periode_id
         where t.pelanggan_id = pel.id and t.status <> 'batal'
         order by p.tahun desc, p.bulan desc limit 12) x),
    'tunggakan', (select coalesce(sum(total - terbayar + public.hitung_denda(id)), 0) from tagihan
                   where pelanggan_id = pel.id and status = 'belum_lunas'),
    'no_aduan', (select no_aduan from settings where id = 1)
  ) into v;
  return v;
end $$;

create or replace function public.dashboard_ringkas() returns json
language plpgsql stable as $$
declare v_per periode; v_bulan_awal timestamptz; v json;
begin
  select * into v_per from public.periode order by tahun desc, bulan desc limit 1;
  v_bulan_awal := date_trunc('month', now() at time zone 'Asia/Makassar') at time zone 'Asia/Makassar';
  select json_build_object(
    'periode', case when v_per.id is null then null else json_build_object(
                 'id', v_per.id, 'tahun', v_per.tahun, 'bulan', v_per.bulan,
                 'status', v_per.status, 'jatuh_tempo', v_per.jatuh_tempo) end,
    'pelanggan_aktif', (select count(*) from public.pelanggan where status = 'aktif'),
    'tercatat', (select count(*) from public.catat_meter where periode_id = v_per.id and status <> 'ditolak'),
    'total_m3', (select coalesce(sum(pemakaian), 0) from public.catat_meter where periode_id = v_per.id and status <> 'ditolak'),
    'tagihan_periode', (select coalesce(sum(total), 0) from public.tagihan
                         where periode_id = v_per.id and status <> 'batal' and jenis = 'air'),
    'bayar_bulan_ini', (select coalesce(sum(total_bayar), 0) from public.pembayaran where not batal and dibayar_at >= v_bulan_awal),
    'transaksi_bulan_ini', (select count(*) from public.pembayaran where not batal and dibayar_at >= v_bulan_awal),
    'menunggak', (select count(distinct pelanggan_id) from public.tagihan
                   where status = 'belum_lunas' and jatuh_tempo < public.today_wita()),
    'perlu_konfirmasi', (select count(*) from public.catat_meter where status = 'perlu_konfirmasi')
  ) into v;
  return v;
end $$;

-- ---------------------------------------------------------------------
-- View (dibuat ulang karena kolom tabel bertambah)
-- ---------------------------------------------------------------------
drop view if exists public.v_pelanggan;
create view public.v_pelanggan with (security_invoker = true) as
select pl.*, a.nama as area_nama, g.nama as golongan_nama, g.kode as golongan_kode
  from public.pelanggan pl
  join public.areas a on a.id = pl.area_id
  join public.golongan g on g.id = pl.golongan_id;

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

create or replace view public.v_kehilangan_air with (security_invoker = true) as
select p.id as periode_id, p.tahun, p.bulan, mi.angka_awal, mi.angka_akhir, mi.volume as produksi,
       coalesce((select sum(cm.pemakaian) from public.catat_meter cm where cm.periode_id = p.id and cm.status <> 'ditolak'), 0) as terjual,
       (select count(*) from public.catat_meter cm where cm.periode_id = p.id and cm.status <> 'ditolak') as tercatat
  from public.periode p join public.meter_induk mi on mi.periode_id = p.id;

-- hak akses objek baru
grant select, insert, update, delete on all tables in schema public to authenticated;
revoke all on all tables in schema public from anon;
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
revoke execute on function public._buat_auth_user(text, text, text, public.app_role[], text) from authenticated;
revoke execute on function public.bootstrap_admin(text, text, text) from authenticated;
revoke execute on function public.upsert_tagihan(uuid) from authenticated;
grant execute on function public.info_publik() to anon;
grant execute on function public.cek_tagihan_publik(text, text) to anon;
