-- =====================================================================
-- 0004: Supabase Storage — bucket foto & dokumen
--   foto-meter, bukti-bayar, nota-kas : privat (dibuka lewat signed URL)
--   publik                            : logo & foto profil
-- =====================================================================

insert into storage.buckets (id, name, public) values
  ('foto-meter', 'foto-meter', false),
  ('bukti-bayar', 'bukti-bayar', false),
  ('nota-kas', 'nota-kas', false),
  ('publik', 'publik', true)
on conflict (id) do nothing;

drop policy if exists "pams baca file" on storage.objects;
drop policy if exists "pams unggah file" on storage.objects;
drop policy if exists "pams ubah file" on storage.objects;
drop policy if exists "pams hapus file" on storage.objects;

create policy "pams baca file" on storage.objects for select to authenticated
  using (bucket_id in ('foto-meter', 'bukti-bayar', 'nota-kas', 'publik') and public.is_active_user());

create policy "pams unggah file" on storage.objects for insert to authenticated
  with check (
    (bucket_id = 'foto-meter'  and public.has_any_role(array['administrator','catat_meter']::public.app_role[]))
 or (bucket_id = 'bukti-bayar' and public.has_any_role(array['administrator','keuangan','mitra_loket']::public.app_role[]))
 or (bucket_id = 'nota-kas'    and public.has_any_role(array['administrator','keuangan']::public.app_role[]))
 or (bucket_id = 'publik'      and public.is_active_user())
  );

create policy "pams ubah file" on storage.objects for update to authenticated
  using (bucket_id in ('foto-meter', 'bukti-bayar', 'nota-kas', 'publik') and (owner = auth.uid() or public.is_admin()));

create policy "pams hapus file" on storage.objects for delete to authenticated
  using (bucket_id in ('foto-meter', 'bukti-bayar', 'nota-kas', 'publik') and (owner = auth.uid() or public.is_admin()));
