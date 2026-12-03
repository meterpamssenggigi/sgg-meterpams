-- =====================================================================
-- 0005: Perbaikan setelah rilis 1.0
--   - saldo kas dihitung di database (tidak terpotong batas 1.000 baris)
-- Aman dijalankan berkali-kali.
-- =====================================================================

create or replace function public.saldo_kas_sebelum(p_tanggal date) returns numeric
language sql stable as $$
  select coalesce(sum(case when jenis = 'masuk' then nominal else -nominal end), 0)
    from public.v_kas where tanggal < p_tanggal;
$$;

revoke execute on function public.saldo_kas_sebelum(date) from public, anon;
grant execute on function public.saldo_kas_sebelum(date) to authenticated;
