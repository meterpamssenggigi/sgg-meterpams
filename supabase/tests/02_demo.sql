-- Data demo untuk uji lokal (20 pelanggan, 4 bulan). Jalankan setelah 01_skenario.sql atau sesudah bootstrap_admin.
\set ON_ERROR_STOP 1
select id as aid from profiles where nama = 'Admin Uji' \gset
set role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :'aid')::text, false);
update settings set publik_cek_tagihan = true, no_aduan = '081700000000', denda_nominal = 2000;
update organization set kontak_wa = '082133009900', alamat = 'Senggigi, Lombok Barat', ketua = 'Bapak Ketua', bendahara = 'Ibu Bendahara';
insert into area_petugas select a.id, p.id from areas a, profiles p where a.nama = 'Dusun Senggigi' and p.nama = 'Admin Uji' on conflict do nothing;
insert into pelanggan (nama, alamat, no_hp, area_id, golongan_id, meter_awal)
select 'Warga ' || chr(64 + g), 'RT 0' || (g % 3 + 1), '0819' || lpad(g::text, 8, '0'),
       (select id from areas where nama = 'Dusun Senggigi'), (select id from golongan where kode = 'RT'), 100 + g * 10
  from generate_series(1, 20) g;
do $$
declare per record; pl record; i int := 0;
begin
  for per in select * from periode where tahun = 2026 and bulan in (10, 11) order by bulan loop null; end loop;
  perform public.buat_periode(2026, 11);
  perform public.buat_periode(2026, 12);
  for pl in select * from pelanggan where nama like 'Warga %' order by no_pelanggan loop
    i := i + 1;
    insert into catat_meter (periode_id, pelanggan_id, meter_akhir, status)
      select id, pl.id, pl.meter_awal + 8 + (i % 7), 'dikonfirmasi' from periode where tahun = 2026 and bulan = 10;
    insert into catat_meter (periode_id, pelanggan_id, meter_akhir, status)
      select id, pl.id, pl.meter_awal + 17 + (i % 5), 'dikonfirmasi' from periode where tahun = 2026 and bulan = 11;
    if i <= 12 then
      insert into catat_meter (periode_id, pelanggan_id, meter_akhir)
        select id, pl.id, pl.meter_awal + 26 + (i % 4) + case when i = 3 then 60 else 0 end from periode where tahun = 2026 and bulan = 12;
    end if;
  end loop;
end $$;
-- bayar sebagian tagihan Oktober
select public.bayar_tagihan(array[t.id]) from tagihan t join periode p on p.id = t.periode_id join pelanggan pl on pl.id = t.pelanggan_id
 where p.bulan = 10 and pl.nama in ('Warga A','Warga B','Warga C','Warga D','Warga E','Warga F','Warga G','Warga H') and t.status = 'belum_lunas';
insert into kas (tanggal, jenis, kategori, uraian, nominal) values
  (today_wita(), 'keluar', 'Listrik pompa', 'Token listrik pompa', 150000),
  (today_wita(), 'keluar', 'Perbaikan pipa/jaringan', 'Ganti pipa bocor RT 02', 75000);
insert into setoran (petugas_id, nominal, catatan) values (:'aid', 100000, 'Setoran mingguan');
insert into penagihan_log (pelanggan_id, status, catatan) select id, 'janji_bayar', 'Janji bayar tgl 10' from pelanggan where nama = 'Warga J';
reset role;
select count(*) as pelanggan from pelanggan;
