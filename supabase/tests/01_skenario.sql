-- Uji skenario lengkap (lokal). Jalankan sebagai superuser setelah shim + migrasi + seed.
\set ON_ERROR_STOP 1
\pset footer off
create function pg_temp.cek(ok boolean, pesan text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'GAGAL: %', pesan; end if; raise notice 'OK  %', pesan; end $$;
create function pg_temp.harus_gagal(q text, pesan text) returns void language plpgsql as $$
begin execute q; raise exception 'GAGAL (seharusnya ditolak): %', pesan;
exception when others then
  if sqlerrm like 'GAGAL%' then raise; end if;
  raise notice 'OK  % → ditolak: %', pesan, sqlerrm;
end $$;
create function pg_temp.sebagai(u uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u)::text, false) $$;

select public.bootstrap_admin('Admin Uji', '0823-5002-0000', 'rahasia1') as admin_id \gset
select pg_temp.harus_gagal($$select public.bootstrap_admin('X','081200000000','rahasia1')$$, 'bootstrap admin kedua');
select pg_temp.cek((select email from auth.users where id = :'admin_id') = '6282350020000@pams.local', 'email sintetis dari nomor HP');
select pg_temp.cek((select encrypted_password = extensions.crypt('rahasia1', encrypted_password) from auth.users where id = :'admin_id'), 'password ter-hash bcrypt');

-- ========== ADMIN ==========
set role authenticated;
select pg_temp.sebagai(:'admin_id');
select public.admin_create_user('Petugas Catat', '081700000001', 'rahasia1', array['catat_meter']::app_role[]) as petugas_id \gset
select public.admin_create_user('Petugas Loket', '081700000002', 'rahasia1', array['mitra_loket']::app_role[]) as loket_id \gset
select public.admin_create_user('Petugas Lain', '081700000003', 'rahasia1', array['catat_meter']::app_role[]) as lain_id \gset
select pg_temp.harus_gagal($$select public.admin_create_user('Dobel', '0817-0000-0001', 'rahasia1', '{}')$$, 'nomor HP ganda');
select pg_temp.harus_gagal($$select public.admin_update_user(auth.uid(), 'Admin', '082350020000', null, array['keuangan']::app_role[], true)$$, 'admin mencabut role admin sendiri');

select id as area_id from areas where nama = 'Dusun Senggigi' \gset
insert into areas (nama) values ('Area Lain') returning id as area2_id \gset
insert into area_petugas values (:'area_id', :'petugas_id'), (:'area2_id', :'lain_id');
select id as gol_id from golongan where kode = 'RT' \gset

update settings set denda_nominal = 5000, denda_mode = 'bulanan', denda_kali_bulan = true, fee_loket = 2000, jatuh_tempo_tgl = 25 where id = 1;

insert into pelanggan (nama, alamat, no_hp, area_id, golongan_id, meter_awal) values
  ('Pelanggan A', 'RT 01', '081911110001', :'area_id', :'gol_id', 100),
  ('Pelanggan B', 'RT 01', '081911110002', :'area_id', :'gol_id', 50),
  ('Pelanggan C', 'RT 02', '081911110003', :'area2_id', :'gol_id', 0);
select pg_temp.cek((select string_agg(no_pelanggan, ',' order by no_pelanggan) from pelanggan) = 'SGG-0001,SGG-0002,SGG-0003', 'nomor pelanggan otomatis');
select id as pa from pelanggan where nama = 'Pelanggan A' \gset
select id as pb from pelanggan where nama = 'Pelanggan B' \gset
select id as pc from pelanggan where nama = 'Pelanggan C' \gset

select id as p_agu from public.buat_periode(2026, 8);
select id as p_agu from periode where tahun = 2026 and bulan = 8 \gset
select pg_temp.cek((select jatuh_tempo from periode where id = :'p_agu') = '2026-08-25', 'jatuh tempo otomatis tgl 25');
select public.buat_periode(2026, 9); select public.buat_periode(2026, 10);
select id as p_sep from periode where tahun = 2026 and bulan = 9 \gset
select id as p_okt from periode where tahun = 2026 and bulan = 10 \gset

-- ========== PETUGAS CATAT ==========
select pg_temp.sebagai(:'petugas_id');
insert into catat_meter (periode_id, pelanggan_id, meter_awal, meter_akhir) values (:'p_agu', :'pa', 0, 110);
select pg_temp.cek((select meter_awal from catat_meter where pelanggan_id = :'pa' and periode_id = :'p_agu') = 100, 'meter awal diambil dari data pelanggan (input petugas diabaikan)');
select pg_temp.cek((select total from tagihan where pelanggan_id = :'pa' and periode_id = :'p_agu') = 35000, 'tagihan 10 m³ = 10×3000 + 5000 BNA = 35.000');
insert into catat_meter (periode_id, pelanggan_id, meter_akhir, meter_awal) values (:'p_sep', :'pa', 125, 0);
select pg_temp.cek((select meter_awal from catat_meter where pelanggan_id = :'pa' and periode_id = :'p_sep') = 110, 'meter awal = angka akhir bulan lalu');
select pg_temp.cek((select total from tagihan where pelanggan_id = :'pa' and periode_id = :'p_sep') = 55000, 'tagihan progresif 15 m³ = 10×3000 + 5×4000 + 5000 = 55.000');
select pg_temp.harus_gagal(format($$insert into catat_meter (periode_id, pelanggan_id, meter_awal, meter_akhir) values (%L, %L, 0, 120)$$, :'p_okt', :'pa'), 'angka meter turun tanpa ganti meter');
select pg_temp.harus_gagal(format($$insert into catat_meter (periode_id, pelanggan_id, meter_awal, meter_akhir) values (%L, %L, 0, 10)$$, :'p_agu', :'pc'), 'petugas mencatat pelanggan di luar areanya');
insert into catat_meter (periode_id, pelanggan_id, meter_awal, meter_akhir) values (:'p_okt', :'pa', 0, 200);
select pg_temp.cek((select status from catat_meter where pelanggan_id = :'pa' and periode_id = :'p_okt') = 'perlu_konfirmasi', 'lonjakan 75 m³ ditandai perlu konfirmasi');
select pg_temp.cek((select count(*) from tagihan where pelanggan_id = :'pa' and periode_id = :'p_okt') = 0, 'catatan anomali belum menjadi tagihan');
select pg_temp.harus_gagal(format($$update catat_meter set status = 'dikonfirmasi' where pelanggan_id = %L and periode_id = %L$$, :'pa', :'p_okt'), 'petugas mengonfirmasi sendiri');
update catat_meter set catatan = 'coba lolos', status = 'ok' where pelanggan_id = :'pa' and periode_id = :'p_okt';
select pg_temp.cek((select status from catat_meter where pelanggan_id = :'pa' and periode_id = :'p_okt') = 'perlu_konfirmasi', 'petugas tidak bisa menghapus tanda anomali tanpa mengubah angka');
insert into catat_meter (periode_id, pelanggan_id, meter_awal, meter_akhir, ganti_meter, meter_lama_akhir, meter_baru_awal)
  values (:'p_agu', :'pb', 0, 3, true, 58, 0);
select pg_temp.cek((select pemakaian from catat_meter where pelanggan_id = :'pb' and periode_id = :'p_agu') = 11, 'ganti meter: (58-50) + (3-0) = 11 m³');
select pg_temp.cek((select count(*) from pembayaran) = 0, 'petugas catat tidak bisa melihat pembayaran (RLS)');
select pg_temp.harus_gagal(format($$select public.bayar_tagihan(array[(select id from tagihan where pelanggan_id = %L limit 1)])$$, :'pa'), 'petugas catat memanggil bayar_tagihan');
update settings set fee_loket = 0 where id = 1;  -- RLS: 0 baris berubah
select pg_temp.cek((select fee_loket from settings) = 2000, 'setting tidak berubah oleh petugas');
select pg_temp.harus_gagal($$insert into kas (jenis, kategori, nominal) values ('keluar', 'x', 1000)$$, 'petugas catat menulis kas');

-- ========== ADMIN: konfirmasi ==========
select pg_temp.sebagai(:'admin_id');
update catat_meter set status = 'dikonfirmasi' where pelanggan_id = :'pa' and periode_id = :'p_okt';
select pg_temp.cek((select total from tagihan where pelanggan_id = :'pa' and periode_id = :'p_okt') = 30000 + 65*4000 + 5000, 'setelah dikonfirmasi tagihan 75 m³ terbit = 295.000');
update catat_meter set status = 'dikonfirmasi' where pelanggan_id = :'pb' and periode_id = :'p_agu';
-- biaya lain → hitung ulang
insert into biaya_lain_pelanggan (pelanggan_id, periode_id, nama, nominal) values (:'pb', :'p_agu', 'Ganti meter', 150000);
select pg_temp.cek((select total from tagihan where pelanggan_id = :'pb' and periode_id = :'p_agu') = 30000+4000+5000+150000, 'biaya lain ikut ke tagihan');

-- simpan tarif atomik
select pg_temp.harus_gagal(format($$select public.simpan_tarif(%L, '[{"batas_atas":10,"harga_per_m3":3000},{"batas_atas":5,"harga_per_m3":1}, {"harga_per_m3":4000}]')$$, :'gol_id'), 'tarif dengan batas tidak urut');
select pg_temp.cek((select count(*) from tarif_level where golongan_id = :'gol_id') = 2, 'tarif lama utuh setelah simpan gagal');
select public.simpan_tarif(:'gol_id', '[{"batas_atas":10,"harga_per_m3":3000},{"batas_atas":null,"harga_per_m3":4000}]');
select pg_temp.cek((select string_agg(batas_bawah||'-'||coalesce(batas_atas::text,'∞')||'@'||harga_per_m3, ' ' order by urutan) from tarif_level where golongan_id = :'gol_id') = '0.000-10.000@3000.00 10.000-∞@4000.00', 'simpan tarif');
-- denda
select pg_temp.cek(public.hitung_denda_tanggal('2026-10-25', '2026-10-25') = 0, 'denda 0 pada hari jatuh tempo');
select pg_temp.cek(public.hitung_denda_tanggal('2026-10-25', '2026-10-26') = 5000, 'denda telat 1 hari = 1 bulan');
select pg_temp.cek(public.hitung_denda_tanggal('2026-10-25', '2026-12-02') = 10000, 'denda telat 1 bln 7 hari = 2 bulan');

-- ========== LOKET ==========
select pg_temp.sebagai(:'loket_id');
select count(*) as n_terbuka from public.tagihan_terbuka(:'pa') \gset
select pg_temp.cek(:n_terbuka = 3, 'pelanggan A punya 3 tagihan terbuka');
select public.bayar_tagihan(array(select id from tagihan where pelanggan_id = :'pa' and periode_id in (:'p_agu', :'p_sep'))) as struk \gset
select pg_temp.cek((select total_tagihan from pembayaran) = 90000, 'total tagihan dibayar 35.000 + 55.000');
select pg_temp.cek((select denda from pembayaran) = (public.hitung_denda_tanggal('2026-08-25', public.today_wita()) + public.hitung_denda_tanggal('2026-09-25', public.today_wita())), 'denda dihitung per bulan tagihan');
select pg_temp.cek((select total_bayar = total_tagihan + denda + 2000 from pembayaran), 'total bayar = tagihan + denda + fee loket');
select pg_temp.cek((select no_struk like 'SGG/______/000001' from pembayaran), 'nomor struk');
select pg_temp.cek((:'struk')::json -> 'pelanggan' ->> 'nama' = 'Pelanggan A', 'struk_json berisi pelanggan');
select pg_temp.harus_gagal(format($$select public.bayar_tagihan(array(select id from tagihan where pelanggan_id = %L and periode_id = %L))$$, :'pa', :'p_agu'), 'membayar tagihan yang sudah lunas');
select pg_temp.harus_gagal(format($$select public.bayar_tagihan(array(select id from tagihan where pelanggan_id in (%L, %L) and status = 'belum_lunas'))$$, :'pa', :'pb'), 'membayar tagihan 2 pelanggan sekaligus');
select pg_temp.harus_gagal(format($$select public.batal_pembayaran((select id from pembayaran limit 1), 'salah')$$), 'loket membatalkan pembayaran');

-- ========== PETUGAS: ubah catatan yang sudah lunas ==========
select pg_temp.sebagai(:'petugas_id');
select pg_temp.harus_gagal(format($$update catat_meter set meter_akhir = 111 where pelanggan_id = %L and periode_id = %L$$, :'pa', :'p_agu'), 'mengubah catatan yang tagihannya lunas');

-- ========== ADMIN: batal pembayaran, dashboard, tunggakan ==========
select pg_temp.sebagai(:'admin_id');
select pg_temp.cek((select count(*) from v_tunggakan) >= 1, 'view tunggakan terisi');
select public.dashboard_ringkas() as dash \gset
select pg_temp.cek(((:'dash')::json ->> 'transaksi_bulan_ini')::int = 1, 'dashboard: 1 transaksi bulan ini');
select public.batal_pembayaran((select id from pembayaran limit 1), 'Salah input');
select pg_temp.cek((select count(*) from tagihan where pelanggan_id = :'pa' and status = 'belum_lunas') = 3, 'batal pembayaran → tagihan kembali belum lunas');
select pg_temp.cek((select count(*) from v_kas where otomatis) = 0, 'pembayaran batal tidak masuk kas');
select pg_temp.cek((select count(*) from audit_logs where tabel = 'pembayaran') >= 2, 'log perubahan tercatat');
select pg_temp.harus_gagal(format($$select public.hapus_periode(%L)$$, :'p_agu'), 'hapus periode yang punya riwayat pembayaran');
select public.tutup_periode(:'p_sep');
select pg_temp.sebagai(:'petugas_id');
select pg_temp.harus_gagal(format($$insert into catat_meter (periode_id, pelanggan_id, meter_awal, meter_akhir) values (%L, %L, 0, 70)$$, :'p_sep', :'pb'), 'mencatat di periode yang ditutup');

-- ========== FITUR v1.1 ==========
select pg_temp.sebagai(:'admin_id');
-- tunggakan awal
select public.import_tunggakan_awal(:'p_okt', '2026-11-30', true, '[{"no_pelanggan":"sgg-0002","nominal":45000,"keterangan":"Tunggakan Jul-Agu"}]'::jsonb) as n_ta \gset
select pg_temp.cek(:n_ta = 1, 'import tunggakan awal');
select pg_temp.harus_gagal($$select public.import_tunggakan_awal((select id from periode limit 1), '2026-11-30', true, '[{"no_pelanggan":"XXX-9","nominal":1}]')$$, 'tunggakan awal no. pelanggan tak dikenal');
select pg_temp.cek((select denda from public.tagihan_terbuka(:'pb') where jenis = 'saldo_awal') = 0, 'tunggakan awal tanpa denda');
select pg_temp.cek((select total_tagihan from v_rekap_periode where id = :'p_okt') = 295000, 'tunggakan awal tidak ikut total tagihan periode');
select pg_temp.harus_gagal(format($$select public.hapus_periode(%L)$$, :'p_okt'), 'hapus periode yang berisi tunggakan awal');
-- cicilan
select pg_temp.sebagai(:'loket_id');
select pg_temp.harus_gagal(format($$select public.bayar_tagihan(array(select id from tagihan where pelanggan_id = %L and status = 'belum_lunas'), 'tunai', null, 10000)$$, :'pa'), 'bayar sebagian saat belum diizinkan');
reset role; update settings set izinkan_cicilan = true; set role authenticated;
select pg_temp.sebagai(:'loket_id');
select sum(sisa + denda) as due_a from public.tagihan_terbuka(:'pa') \gset
select public.bayar_tagihan(array(select id from tagihan where pelanggan_id = :'pa' and status = 'belum_lunas'), 'tunai', null, 75000) as cicil \gset
select (:'cicil')::json -> 'pembayaran' ->> 'id' as cicil_id \gset
select pg_temp.cek((select total_tagihan + denda from pembayaran where id = :'cicil_id') = 75000, 'cicilan: 75.000 dialokasikan (denda dulu, lalu pokok)');
select pg_temp.cek((select status from tagihan where pelanggan_id = :'pa' and periode_id = :'p_agu') = 'lunas', 'cicilan melunasi tagihan terlama dulu');
select pg_temp.cek((select terbayar > 0 and status = 'belum_lunas' from tagihan where pelanggan_id = :'pa' and periode_id = :'p_sep'), 'tagihan berikutnya terbayar sebagian');
select pg_temp.cek(abs((select sum(sisa + denda) from public.tagihan_terbuka(:'pa')) - (:due_a - 75000)) < 0.01, 'sisa tagihan berkurang 75.000');
select pg_temp.harus_gagal(format($$select public.bayar_tagihan(array(select id from tagihan where pelanggan_id = %L and status = 'belum_lunas'), 'tunai', null, 99999999)$$, :'pa'), 'bayar melebihi tagihan');
select pg_temp.sebagai(:'admin_id');
select public.tutup_periode(:'p_sep', false);
select pg_temp.harus_gagal(format($$update catat_meter set meter_akhir = 199 where pelanggan_id = %L and periode_id = %L$$, :'pa', :'p_sep'), 'ubah catatan yang tagihannya sudah dibayar sebagian');
select public.batal_pembayaran(:'cicil_id', 'uji cicilan');
select pg_temp.cek((select coalesce(sum(terbayar),0) from tagihan where pelanggan_id = :'pa') = 0, 'batal cicilan mengembalikan sisa tagihan');
select pg_temp.cek((select count(*) from tagihan where pelanggan_id = :'pa' and status = 'belum_lunas') = 3, 'batal cicilan → 3 tagihan belum lunas lagi');
select public.bayar_tagihan(array(select id from tagihan where pelanggan_id = :'pa' and status = 'belum_lunas')) as full \gset
select pg_temp.cek((select count(*) from tagihan where pelanggan_id = :'pa' and status = 'belum_lunas') = 0, 'bayar penuh tetap berjalan');
-- urutan rute
select public.simpan_urutan(array[:'pb', :'pa']::uuid[]);
select pg_temp.cek((select string_agg(no_pelanggan, ',') from (select no_pelanggan from public.daftar_catat(:'p_okt') where area_id = :'area_id') x) = 'SGG-0002,SGG-0001', 'daftar catat mengikuti urutan rute');
-- meter induk & kehilangan air
insert into meter_induk (periode_id, angka_awal, angka_akhir) values (:'p_okt', 1000, 1100);
select pg_temp.cek((select produksi - terjual from v_kehilangan_air where periode_id = :'p_okt') = 25, 'kehilangan air = produksi - terjual');
insert into rekap_historis (tahun, bulan, transaksi, total_bayar) values (2025, 1, 70, 2500000);
select pg_temp.sebagai(:'petugas_id');
insert into rekap_historis (tahun, bulan, transaksi, total_bayar) select 2025, 2, 1, 1 where false;
select pg_temp.harus_gagal($$insert into rekap_historis (tahun, bulan) values (2025, 3)$$, 'petugas menulis rekap lama');
select pg_temp.harus_gagal($$select public.simpan_urutan('{}')$$, 'petugas mengubah urutan rute');
select pg_temp.sebagai(:'admin_id');

-- ========== ANON (publik) ==========
reset role; set role anon;
select pg_temp.harus_gagal($$select * from pelanggan$$, 'anon membaca tabel pelanggan');
select pg_temp.cek((public.info_publik() ->> 'nama') = 'KPSPAMS Senggigi', 'info publik');
select pg_temp.harus_gagal($$select public.cek_tagihan_publik('SGG-0001', '0001')$$, 'cek tagihan publik saat dinonaktifkan');
reset role;
update settings set publik_cek_tagihan = true;
set role anon;
select pg_temp.cek((public.cek_tagihan_publik('sgg-0001', '0001') ->> 'nama') = 'Pelanggan A', 'cek tagihan publik');
select pg_temp.harus_gagal($$select public.cek_tagihan_publik('SGG-0001', '9999')$$, 'cek tagihan dengan HP salah');
select pg_temp.harus_gagal($$select public.admin_create_user('x','081234567890','rahasia1','{}')$$, 'anon membuat user');
reset role;
select 'SEMUA UJI LULUS' as hasil;
