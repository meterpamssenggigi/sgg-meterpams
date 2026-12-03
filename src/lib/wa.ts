import { normalizeHp } from './config'
import { labelTagihan, periodeLabel, rupiah, tanggal, angka } from './format'

export function waLink(hp: string | null | undefined, text: string): string {
  const n = normalizeHp(hp)
  return `https://wa.me/${n ?? ''}?text=${encodeURIComponent(text)}`
}

export interface TagihanWa {
  tahun: number; bulan: number; pemakaian: number; total: number; jatuh_tempo: string; denda?: number
  sisa?: number; jenis?: string | null; keterangan?: string | null
}

/** isi template WhatsApp dari Setting */
export function pesanTagihan(
  template: string,
  d: { nama: string; no_pelanggan: string; organisasi: string; tagihan: TagihanWa[] },
): string {
  const nilai = (t: TagihanWa) => Number(t.sisa ?? t.total)
  const urut = [...d.tagihan].sort((a, b) => a.tahun * 12 + a.bulan - (b.tahun * 12 + b.bulan) || (a.jenis === 'saldo_awal' ? -1 : 1))
  const air = urut.filter((t) => t.jenis !== 'saldo_awal')
  const akhir = air[air.length - 1] ?? urut[urut.length - 1]
  const lain = urut.filter((t) => t !== akhir)
  const totalSemua = urut.reduce((s, t) => s + nilai(t) + Number(t.denda ?? 0), 0)
  const tunggakan = lain.length
    ? `Tunggakan sebelumnya: ${lain.map((t) => labelTagihan(t, true)).join(', ')}\nTotal semua (termasuk denda): ${rupiah(totalSemua)}`
    : ''
  return template
    .replaceAll('{nama}', d.nama)
    .replaceAll('{no_pelanggan}', d.no_pelanggan)
    .replaceAll('{organisasi}', d.organisasi)
    .replaceAll('{periode}', akhir ? periodeLabel(akhir.tahun, akhir.bulan) : '-')
    .replaceAll('{pemakaian}', akhir ? angka(akhir.pemakaian) : '-')
    .replaceAll('{total}', akhir ? rupiah(nilai(akhir)) : '-')
    .replaceAll('{jatuh_tempo}', akhir ? tanggal(akhir.jatuh_tempo) : '-')
    .replaceAll('{tunggakan}', tunggakan)
    .replace(/\n{3,}/g, '\n\n')
}
