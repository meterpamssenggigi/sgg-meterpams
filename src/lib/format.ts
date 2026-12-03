export const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember']
export const BULAN_PENDEK = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des']

const nf0 = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 })

export function rupiah(n: number | string | null | undefined): string {
  const v = Number(n ?? 0)
  return 'Rp ' + nf0.format(Math.round(v))
}

/** angka dengan maks. desimal (default 3 untuk m³), tanpa nol berlebih */
export function angka(n: number | string | null | undefined, maxDec = 3): string {
  if (n === null || n === undefined || n === '') return '-'
  return new Intl.NumberFormat('id-ID', { maximumFractionDigits: maxDec }).format(Number(n))
}

export function periodeLabel(tahun: number, bulan: number, pendek = false): string {
  return `${(pendek ? BULAN_PENDEK : BULAN)[bulan - 1]} ${tahun}`
}

const TZ = 'Asia/Makassar'

export function tanggal(d: string | Date | null | undefined): string {
  if (!d) return '-'
  const date = typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(d + 'T00:00:00+08:00') : new Date(d)
  return new Intl.DateTimeFormat('id-ID', { day: '2-digit', month: 'short', year: 'numeric', timeZone: TZ }).format(date)
}

export function tanggalJam(d: string | Date | null | undefined): string {
  if (!d) return '-'
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: TZ,
  }).format(new Date(d))
}

/** tanggal hari ini (WITA) format YYYY-MM-DD */
export function todayWita(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date())
}

export function nowWita(): { tahun: number; bulan: number } {
  const [y, m] = todayWita().split('-').map(Number)
  return { tahun: y, bulan: m }
}

export function inisial(nama: string): string {
  return nama.split(/\s+/).filter(Boolean).slice(0, 2).map((s) => s[0]?.toUpperCase()).join('')
}

/** label baris tagihan: periode, atau "Tunggakan lama" untuk saldo awal dari aplikasi lama */
export function labelTagihan(t: { tahun: number; bulan: number; jenis?: string | null; keterangan?: string | null }, pendek = false): string {
  if (t.jenis === 'saldo_awal') return `Tunggakan lama${t.keterangan ? ` (${t.keterangan})` : ''}`
  return periodeLabel(t.tahun, t.bulan, pendek)
}
