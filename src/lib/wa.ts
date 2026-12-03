import { normalizeHp } from './config'
import { periodeLabel, rupiah, tanggal, angka } from './format'

export function waLink(hp: string | null | undefined, text: string): string {
  const n = normalizeHp(hp)
  return `https://wa.me/${n ?? ''}?text=${encodeURIComponent(text)}`
}

export interface TagihanWa {
  tahun: number; bulan: number; pemakaian: number; total: number; jatuh_tempo: string; denda?: number
}

/** isi template WhatsApp dari Setting */
export function pesanTagihan(
  template: string,
  d: { nama: string; no_pelanggan: string; organisasi: string; tagihan: TagihanWa[] },
): string {
  const urut = [...d.tagihan].sort((a, b) => a.tahun * 12 + a.bulan - (b.tahun * 12 + b.bulan))
  const akhir = urut[urut.length - 1]
  const lain = urut.slice(0, -1)
  const totalSemua = urut.reduce((s, t) => s + Number(t.total) + Number(t.denda ?? 0), 0)
  const tunggakan = lain.length
    ? `Tunggakan sebelumnya: ${lain.map((t) => periodeLabel(t.tahun, t.bulan, true)).join(', ')}\nTotal semua: ${rupiah(totalSemua)}`
    : ''
  return template
    .replaceAll('{nama}', d.nama)
    .replaceAll('{no_pelanggan}', d.no_pelanggan)
    .replaceAll('{organisasi}', d.organisasi)
    .replaceAll('{periode}', akhir ? periodeLabel(akhir.tahun, akhir.bulan) : '-')
    .replaceAll('{pemakaian}', akhir ? angka(akhir.pemakaian) : '-')
    .replaceAll('{total}', akhir ? rupiah(akhir.total) : '-')
    .replaceAll('{jatuh_tempo}', akhir ? tanggal(akhir.jatuh_tempo) : '-')
    .replaceAll('{tunggakan}', tunggakan)
    .replace(/\n{3,}/g, '\n\n')
}
