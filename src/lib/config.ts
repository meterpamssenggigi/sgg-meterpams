// Login memakai nomor HP. Supabase butuh email, jadi nomor HP dipetakan ke email sintetis.
// HARUS sama dengan fungsi SQL public.hp_to_email().
export const HP_EMAIL_DOMAIN = 'pams.local'

export function normalizeHp(p: string | null | undefined): string | null {
  let d = (p ?? '').replace(/\D/g, '')
  if (!d) return null
  if (d.startsWith('0')) d = '62' + d.slice(1)
  else if (d.startsWith('8')) d = '62' + d
  return d
}

export function hpToEmail(p: string): string {
  return `${normalizeHp(p)}@${HP_EMAIL_DOMAIN}`
}

/** 6282350020776 → 0823 5002 0776 */
export function tampilHp(p: string | null | undefined): string {
  const n = normalizeHp(p)
  if (!n) return '-'
  const lokal = '0' + n.slice(2)
  return lokal.replace(/(\d{4})(\d{4})(\d+)/, '$1 $2 $3')
}

export type Role =
  | 'administrator' | 'keuangan' | 'laporan' | 'mitra_loket'
  | 'kelola_pelanggan' | 'catat_meter' | 'penagihan'

export const ROLES: { key: Role; label: string }[] = [
  { key: 'administrator', label: 'Administrator' },
  { key: 'keuangan', label: 'Keuangan' },
  { key: 'laporan', label: 'Laporan' },
  { key: 'mitra_loket', label: 'Mitra Loket' },
  { key: 'kelola_pelanggan', label: 'Kelola Pelanggan' },
  { key: 'catat_meter', label: 'Catat Meter' },
  { key: 'penagihan', label: 'Penagihan' },
]

export const roleLabel = (r: string) => ROLES.find((x) => x.key === r)?.label ?? r

export const APP_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '1.0.0'
