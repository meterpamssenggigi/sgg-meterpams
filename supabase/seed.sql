-- =====================================================================
-- Data awal (jalankan setelah semua migrasi)
-- Tarif di bawah hanya CONTOH — sesuaikan di menu Admin → Golongan → Tarif.
-- =====================================================================

update public.organization set nama = 'KPSPAMS Senggigi', area_desa = 'Dusun Senggigi' where id = 1;

insert into public.areas (nama, kode) values ('Dusun Senggigi', 'DS') on conflict (nama) do nothing;

insert into public.golongan (kode, nama, min_pakai) values ('RT', 'Rumah Tangga', 0) on conflict (kode) do nothing;

insert into public.tarif_level (golongan_id, urutan, batas_bawah, batas_atas, harga_per_m3)
select g.id, x.urutan, x.bawah, x.atas, x.harga
  from public.golongan g,
       (values (1, 0::numeric, 10::numeric, 3000::numeric), (2, 10, null, 4000)) as x(urutan, bawah, atas, harga)
 where g.kode = 'RT'
on conflict (golongan_id, urutan) do nothing;

insert into public.biaya_non_air (golongan_id, nama, nominal)
select g.id, 'Abonemen / pemeliharaan', 5000 from public.golongan g
 where g.kode = 'RT' and not exists (select 1 from public.biaya_non_air b where b.golongan_id = g.id);

insert into public.biaya_lain_master (nama, nominal_default) values
  ('Pasang baru', 500000), ('Ganti meter', 150000), ('Sambung kembali', 50000)
on conflict (nama) do nothing;
