-- =====================================================================
-- 0002: Fungsi bantu, trigger, perhitungan tagihan, denda, pembayaran
-- =====================================================================

-- ---------------------------------------------------------------------
-- Fungsi bantu
-- ---------------------------------------------------------------------
create or replace function public.today_wita() returns date
language sql stable as $$ select (now() at time zone 'Asia/Makassar')::date $$;

-- 0823-5002-0776 / +62823... / 823... → 628235020776
create or replace function public.normalize_hp(p text) returns text
language plpgsql immutable as $$
declare d text := regexp_replace(coalesce(p, ''), '\D', '', 'g');
begin
  if d = '' then return null; end if;
  if left(d, 1) = '0' then d := '62' || substr(d, 2);
  elsif left(d, 1) = '8' then d := '62' || d; end if;
  return d;
end $$;

-- Login memakai nomor HP yang dipetakan ke email sintetis (lihat src/lib/config.ts)
create or replace function public.hp_to_email(p text) returns text
language sql immutable as $$ select public.normalize_hp(p) || '@pams.local' $$;

create or replace function public.has_role(p_role public.app_role) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from user_roles ur join profiles p on p.id = ur.user_id
    where ur.user_id = auth.uid() and ur.role = p_role and p.aktif
  );
$$;

create or replace function public.has_any_role(p_roles public.app_role[]) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from user_roles ur join profiles p on p.id = ur.user_id
    where ur.user_id = auth.uid() and ur.role = any(p_roles) and p.aktif
  );
$$;

create or replace function public.is_admin() returns boolean
language sql stable as $$ select public.has_role('administrator') $$;

create or replace function public.is_active_user() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and aktif);
$$;

-- Apakah user saat ini petugas catat meter untuk pelanggan ini?
create or replace function public.is_petugas_pelanggan(p_pelanggan uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from pelanggan pl join area_petugas ap on ap.area_id = pl.area_id
    where pl.id = p_pelanggan and ap.user_id = auth.uid()
  );
$$;

create or replace function public.hitung_jatuh_tempo(p_tahun int, p_bulan int) returns date
language plpgsql stable security definer set search_path = public as $$
declare s settings; v_awal date;
begin
  select * into s from settings where id = 1;
  v_awal := make_date(p_tahun, p_bulan, 1);
  if s.jatuh_tempo_bulan = 'bulan_depan' then v_awal := v_awal + interval '1 month'; end if;
  return least(
    v_awal + (s.jatuh_tempo_tgl - 1),
    (date_trunc('month', v_awal) + interval '1 month - 1 day')::date
  );
end $$;

-- ---------------------------------------------------------------------
-- Pelanggan: nomor otomatis
-- ---------------------------------------------------------------------
create or replace function public.trg_pelanggan_before() returns trigger
language plpgsql security definer set search_path = public as $$
declare v text; v_prefix text;
begin
  if new.no_pelanggan is null or btrim(new.no_pelanggan) = '' then
    select prefix_pelanggan into v_prefix from settings where id = 1;
    loop
      v := v_prefix || '-' || lpad(nextval('pelanggan_seq')::text, 4, '0');
      exit when not exists (select 1 from pelanggan where no_pelanggan = v);
    end loop;
    new.no_pelanggan := v;
  end if;
  new.no_pelanggan := upper(btrim(new.no_pelanggan));
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists pelanggan_before on public.pelanggan;
create trigger pelanggan_before before insert or update on public.pelanggan
for each row execute function public.trg_pelanggan_before();

-- ---------------------------------------------------------------------
-- Profil: hanya admin yang boleh mengubah status aktif & nomor HP
-- ---------------------------------------------------------------------
create or replace function public.trg_profiles_guard() returns trigger
language plpgsql as $$
begin
  if coalesce(current_setting('app.bypass_profile_guard', true), '') = 'on' then return new; end if;
  if not public.is_admin() and (new.aktif is distinct from old.aktif or new.no_hp is distinct from old.no_hp) then
    raise exception 'Hanya administrator yang dapat mengubah status atau nomor HP akun';
  end if;
  return new;
end $$;

drop trigger if exists profiles_guard on public.profiles;
create trigger profiles_guard before update on public.profiles
for each row execute function public.trg_profiles_guard();

-- ---------------------------------------------------------------------
-- Perhitungan tagihan (dari satu catatan meter)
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

-- ---------------------------------------------------------------------
-- Catat meter: validasi, meter awal otomatis, deteksi anomali
-- ---------------------------------------------------------------------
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

drop trigger if exists catat_meter_before on public.catat_meter;
create trigger catat_meter_before before insert or update or delete on public.catat_meter
for each row execute function public.trg_catat_meter_before();

drop trigger if exists catat_meter_after on public.catat_meter;
create trigger catat_meter_after after insert or update on public.catat_meter
for each row execute function public.trg_catat_meter_after();

-- Biaya lain ditambahkan / diubah → hitung ulang tagihan periode itu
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

drop trigger if exists biaya_lain_after on public.biaya_lain_pelanggan;
create trigger biaya_lain_after after insert or update or delete on public.biaya_lain_pelanggan
for each row execute function public.trg_biaya_lain_after();

-- ---------------------------------------------------------------------
-- Periode
-- ---------------------------------------------------------------------
create or replace function public.buat_periode(p_tahun int, p_bulan int, p_status text default 'publish')
returns public.periode
language plpgsql security definer set search_path = public as $$
declare v periode;
begin
  if not public.is_admin() then raise exception 'Hanya administrator'; end if;
  if exists (select 1 from periode where tahun = p_tahun and bulan = p_bulan) then
    raise exception 'Periode %/% sudah ada', p_bulan, p_tahun;
  end if;
  insert into periode (tahun, bulan, jatuh_tempo, status)
  values (p_tahun, p_bulan, public.hitung_jatuh_tempo(p_tahun, p_bulan), p_status)
  returning * into v;
  return v;
end $$;

create or replace function public.ubah_jatuh_tempo(p_periode uuid, p_tanggal date) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Hanya administrator'; end if;
  update periode set jatuh_tempo = p_tanggal where id = p_periode;
  update tagihan set jatuh_tempo = p_tanggal, updated_at = now()
   where periode_id = p_periode and status = 'belum_lunas';
end $$;

create or replace function public.terbitkan_tagihan(p_periode uuid) returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  if not public.is_admin() then raise exception 'Hanya administrator'; end if;
  update periode set status = 'publish' where id = p_periode and status <> 'ditutup';
  if not found then raise exception 'Periode tidak ditemukan atau sudah ditutup'; end if;
  for r in select id from catat_meter where periode_id = p_periode and status in ('ok', 'dikonfirmasi') loop
    perform public.upsert_tagihan(r.id); n := n + 1;
  end loop;
  return n;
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

create or replace function public.tutup_periode(p_periode uuid, p_tutup boolean default true) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Hanya administrator'; end if;
  update periode set status = case when p_tutup then 'ditutup' else 'publish' end where id = p_periode;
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
-- Denda
--   harian : denda_nominal × jumlah hari terlambat
--   bulanan: denda_nominal × jumlah bulan terlambat (jika "Denda × bulan" aktif), selain itu flat 1×
-- ---------------------------------------------------------------------
create or replace function public.hitung_denda_tanggal(p_jatuh_tempo date, p_tanggal date) returns numeric
language plpgsql stable security definer set search_path = public as $$
declare s settings; v_bulan int; v_age interval;
begin
  select * into s from settings where id = 1;
  if s.denda_nominal = 0 or p_tanggal <= p_jatuh_tempo then return 0; end if;
  if s.denda_mode = 'harian' then return s.denda_nominal * (p_tanggal - p_jatuh_tempo); end if;
  v_age := age(p_tanggal::timestamp, p_jatuh_tempo::timestamp);
  v_bulan := (extract(year from v_age) * 12 + extract(month from v_age))::int + 1;
  return s.denda_nominal * case when s.denda_kali_bulan then v_bulan else 1 end;
end $$;

create or replace function public.hitung_denda(p_tagihan uuid, p_tanggal date default null) returns numeric
language plpgsql stable security definer set search_path = public as $$
declare t tagihan;
begin
  select * into t from tagihan where id = p_tagihan;
  if not found or t.status <> 'belum_lunas' or t.tanpa_denda then return 0; end if;
  return greatest(0, public.hitung_denda_tanggal(t.jatuh_tempo, coalesce(p_tanggal, public.today_wita())) - t.denda_terbayar);
end $$;

-- Tagihan belum lunas seorang pelanggan beserta denda hari ini (untuk loket)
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
-- Pembayaran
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
-- Dashboard
-- ---------------------------------------------------------------------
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
-- Akses publik (tanpa login)
-- ---------------------------------------------------------------------
create or replace function public.info_publik() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('nama', o.nama, 'area_desa', o.area_desa, 'kontak_wa', o.kontak_wa,
           'grup_url', o.grup_url, 'panduan_url', o.panduan_url, 'logo_url', o.logo_url, 'info', o.info,
           'publik_cek_tagihan', s.publik_cek_tagihan, 'no_aduan', s.no_aduan)
    from organization o, settings s where o.id = 1 and s.id = 1;
$$;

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

-- ---------------------------------------------------------------------
-- Manajemen akun (tanpa Edge Function / service_role key)
-- ---------------------------------------------------------------------
create or replace function public._buat_auth_user(p_nama text, p_no_hp text, p_password text,
                                                  p_roles public.app_role[], p_email text) returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare v_id uuid := gen_random_uuid(); v_hp text := public.normalize_hp(p_no_hp);
        v_email text := public.hp_to_email(p_no_hp);
begin
  if coalesce(btrim(p_nama), '') = '' then raise exception 'Nama wajib diisi'; end if;
  if v_hp is null or length(v_hp) < 10 then raise exception 'Nomor HP tidak valid'; end if;
  if length(coalesce(p_password, '')) < 6 then raise exception 'Password minimal 6 karakter'; end if;
  if exists (select 1 from profiles where no_hp = v_hp) or exists (select 1 from auth.users where email = v_email) then
    raise exception 'Nomor HP % sudah terdaftar', p_no_hp;
  end if;

  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                          confirmation_token, email_change, email_change_token_new, recovery_token)
  values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', v_email,
          extensions.crypt(p_password, extensions.gen_salt('bf')), now(),
          '{"provider":"email","providers":["email"]}'::jsonb, jsonb_build_object('nama', p_nama),
          now(), now(), '', '', '', '');

  insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), v_id, v_id::text,
          jsonb_build_object('sub', v_id::text, 'email', v_email, 'email_verified', true),
          'email', now(), now(), now());

  insert into profiles (id, nama, no_hp, email) values (v_id, btrim(p_nama), v_hp, nullif(btrim(p_email), ''));
  insert into user_roles (user_id, role) select v_id, r from unnest(coalesce(p_roles, '{}')) r on conflict do nothing;
  return v_id;
end $$;

-- Dipanggil SEKALI dari SQL Editor Supabase untuk membuat administrator pertama
create or replace function public.bootstrap_admin(p_nama text, p_no_hp text, p_password text) returns uuid
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from user_roles where role = 'administrator') then
    raise exception 'Administrator sudah ada. Tambah user lewat menu Admin → User.';
  end if;
  return public._buat_auth_user(p_nama, p_no_hp, p_password,
    array['administrator','keuangan','laporan','mitra_loket','kelola_pelanggan','catat_meter','penagihan']::app_role[], null);
end $$;

create or replace function public.admin_create_user(p_nama text, p_no_hp text, p_password text,
                                                    p_roles public.app_role[], p_email text default null) returns uuid
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Hanya administrator'; end if;
  return public._buat_auth_user(p_nama, p_no_hp, p_password, p_roles, p_email);
end $$;

create or replace function public.admin_update_user(p_user uuid, p_nama text, p_no_hp text, p_email text,
                                                    p_roles public.app_role[], p_aktif boolean) returns void
language plpgsql security definer set search_path = public as $$
declare v_hp text := public.normalize_hp(p_no_hp);
begin
  if not public.is_admin() then raise exception 'Hanya administrator'; end if;
  if p_user = auth.uid() and (not p_aktif or not ('administrator' = any(p_roles))) then
    raise exception 'Anda tidak bisa menonaktifkan atau mencabut role administrator akun sendiri';
  end if;
  if v_hp is null or length(v_hp) < 10 then raise exception 'Nomor HP tidak valid'; end if;
  if exists (select 1 from profiles where no_hp = v_hp and id <> p_user) then
    raise exception 'Nomor HP sudah dipakai akun lain';
  end if;
  update profiles set nama = btrim(p_nama), no_hp = v_hp, email = nullif(btrim(p_email), ''), aktif = p_aktif
   where id = p_user;
  update auth.users set email = public.hp_to_email(v_hp),
         banned_until = case when p_aktif then null else 'infinity'::timestamptz end, updated_at = now()
   where id = p_user;
  update auth.identities set identity_data = identity_data || jsonb_build_object('email', public.hp_to_email(v_hp))
   where user_id = p_user and provider = 'email';
  delete from user_roles where user_id = p_user;
  insert into user_roles (user_id, role) select p_user, r from unnest(coalesce(p_roles, '{}')) r on conflict do nothing;
end $$;

create or replace function public.admin_reset_password(p_user uuid, p_password text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not public.is_admin() then raise exception 'Hanya administrator'; end if;
  if length(coalesce(p_password, '')) < 6 then raise exception 'Password minimal 6 karakter'; end if;
  update auth.users set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf')), updated_at = now()
   where id = p_user;
end $$;

create or replace function public.ubah_no_hp_saya(p_no_hp text) returns void
language plpgsql security definer set search_path = public as $$
declare v_hp text := public.normalize_hp(p_no_hp);
begin
  if auth.uid() is null then raise exception 'Belum login'; end if;
  if v_hp is null or length(v_hp) < 10 then raise exception 'Nomor HP tidak valid'; end if;
  if exists (select 1 from profiles where no_hp = v_hp and id <> auth.uid()) then
    raise exception 'Nomor HP sudah dipakai akun lain';
  end if;
  perform set_config('app.bypass_profile_guard', 'on', true);
  update profiles set no_hp = v_hp where id = auth.uid();
  perform set_config('app.bypass_profile_guard', 'off', true);
  update auth.users set email = public.hp_to_email(v_hp), updated_at = now() where id = auth.uid();
  update auth.identities set identity_data = identity_data || jsonb_build_object('email', public.hp_to_email(v_hp))
   where user_id = auth.uid() and provider = 'email';
end $$;


-- ---------------------------------------------------------------------
-- Daftar pelanggan untuk dicatat pada satu periode (dipakai halaman Catat Meter)
-- ---------------------------------------------------------------------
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


-- Simpan seluruh level tarif satu golongan sekaligus (atomik: gagal = tidak ada yang berubah)
create or replace function public.simpan_tarif(p_golongan uuid, p_levels jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare r jsonb; i int := 0; v_bawah numeric := 0; n int := jsonb_array_length(p_levels);
begin
  if not public.is_admin() then raise exception 'Hanya administrator'; end if;
  if n = 0 then raise exception 'Minimal satu level tarif'; end if;
  delete from tarif_level where golongan_id = p_golongan;
  for r in select * from jsonb_array_elements(p_levels) loop
    i := i + 1;
    if (r->>'harga_per_m3') is null then raise exception 'Isi harga level %', i; end if;
    if i < n and ((r->>'batas_atas') is null or (r->>'batas_atas')::numeric <= v_bawah) then
      raise exception 'Batas atas level % harus lebih besar dari %', i, v_bawah;
    end if;
    insert into tarif_level (golongan_id, urutan, batas_bawah, batas_atas, harga_per_m3)
    values (p_golongan, i, v_bawah, case when i = n then null else (r->>'batas_atas')::numeric end, (r->>'harga_per_m3')::numeric);
    v_bawah := coalesce((r->>'batas_atas')::numeric, v_bawah);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Tunggakan awal & urutan rute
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

create or replace function public.simpan_urutan(p_ids uuid[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.has_any_role(array['administrator','kelola_pelanggan']::app_role[]) then
    raise exception 'Tidak punya akses';
  end if;
  update pelanggan pl set urutan = x.i from unnest(p_ids) with ordinality as x(id, i) where pl.id = x.id;
end $$;

-- ---------------------------------------------------------------------
-- Log perubahan
-- ---------------------------------------------------------------------
create or replace function public.trg_audit() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_row jsonb := to_jsonb(coalesce(new, old));
begin
  if tg_op = 'UPDATE' and to_jsonb(new) = to_jsonb(old) then return new; end if;
  insert into audit_logs (user_id, tabel, aksi, record_id, data_lama, data_baru)
  values (auth.uid(), tg_table_name, lower(tg_op),
          coalesce(v_row->>'id', v_row->>'user_id', ''),
          case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
          case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end);
  return coalesce(new, old);
end $$;

do $$
declare t text;
begin
  foreach t in array array['pelanggan','catat_meter','pembayaran','tarif_level','biaya_non_air','golongan',
                           'areas','area_petugas','settings','organization','user_roles','profiles','kas',
                           'periode','biaya_lain_pelanggan','setoran','meter_induk','rekap_historis'] loop
    execute format('drop trigger if exists audit_%1$s on public.%1$I', t);
    execute format('create trigger audit_%1$s after insert or update or delete on public.%1$I
                    for each row execute function public.trg_audit()', t);
  end loop;
end $$;
