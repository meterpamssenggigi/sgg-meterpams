// Perhitungan tagihan & denda di sisi aplikasi — HANYA untuk pratinjau/perkiraan.
// Angka resmi dihitung di database (fungsi upsert_tagihan & hitung_denda_tanggal). Logika harus sama.

export interface TarifLevel {
  urutan: number
  batas_bawah: number
  batas_atas: number | null
  harga_per_m3: number
}

export interface DendaSetting {
  denda_nominal: number
  denda_mode: 'harian' | 'bulanan'
  denda_kali_bulan: boolean
}

export interface InputPemakaian {
  meter_awal: number
  meter_akhir: number
  ganti_meter?: boolean
  meter_lama_akhir?: number | null
  meter_baru_awal?: number | null
}

const r3 = (n: number) => Math.round(n * 1000) / 1000

export function hitungPemakaian(i: InputPemakaian): number {
  if (i.ganti_meter) {
    const lama = (i.meter_lama_akhir ?? i.meter_awal) - i.meter_awal
    const baru = i.meter_akhir - (i.meter_baru_awal ?? 0)
    return r3(lama + baru)
  }
  return r3(i.meter_akhir - i.meter_awal)
}

export function hitungBiayaAir(pemakaian: number, minPakai: number, levels: TarifLevel[]) {
  const tagih = Math.max(pemakaian, minPakai)
  let air = 0
  const rincian: { urutan: number; volume: number; harga: number; subtotal: number }[] = []
  for (const l of [...levels].sort((a, b) => a.batas_bawah - b.batas_bawah)) {
    const atas = l.batas_atas ?? tagih
    const q = Math.max(0, Math.min(tagih, atas) - l.batas_bawah)
    if (q > 0) {
      air += q * l.harga_per_m3
      rincian.push({ urutan: l.urutan, volume: r3(q), harga: l.harga_per_m3, subtotal: Math.round(q * l.harga_per_m3) })
    }
  }
  return { tagih, air: Math.round(air), rincian }
}

export function hitungTagihan(p: {
  pemakaian: number; minPakai: number; levels: TarifLevel[]; bna: number; lain?: number; ppnPersen?: number
}) {
  const { air, tagih, rincian } = hitungBiayaAir(p.pemakaian, p.minPakai, p.levels)
  const sub = air + p.bna + (p.lain ?? 0)
  const ppn = Math.round((sub * (p.ppnPersen ?? 0)) / 100)
  return { pemakaianTagih: tagih, air, bna: p.bna, lain: p.lain ?? 0, ppn, total: sub + ppn, rincian }
}

function parseTgl(s: string) {
  const [y, m, d] = s.split('-').map(Number)
  return { y, m, d }
}

/** jumlah bulan penuh yang telah lewat (setara EXTRACT dari age() Postgres) */
export function bulanPenuh(dari: string, sampai: string): number {
  const a = parseTgl(dari), b = parseTgl(sampai)
  let m = (b.y - a.y) * 12 + (b.m - a.m)
  if (b.d < a.d) m -= 1
  return m
}

export function selisihHari(dari: string, sampai: string): number {
  const ms = Date.parse(sampai + 'T00:00:00Z') - Date.parse(dari + 'T00:00:00Z')
  return Math.round(ms / 86400000)
}

/**
 * harian : nominal × jumlah hari terlambat
 * bulanan: nominal × jumlah bulan terlambat (bila "Denda × bulan"), selain itu flat 1×
 */
export function hitungDenda(jatuhTempo: string, tanggalBayar: string, s: DendaSetting): number {
  if (!s.denda_nominal || tanggalBayar <= jatuhTempo) return 0
  if (s.denda_mode === 'harian') return s.denda_nominal * selisihHari(jatuhTempo, tanggalBayar)
  const bulan = bulanPenuh(jatuhTempo, tanggalBayar) + 1
  return s.denda_nominal * (s.denda_kali_bulan ? bulan : 1)
}

/** peringatan anomali (sama dengan aturan di trigger catat_meter) */
export function cekAnomali(pakai: number, rata3: number | null, faktor = 3, gantiMeter = false): string | null {
  if (gantiMeter) return 'Ganti meter — akan dikonfirmasi admin'
  if (pakai < 0) return 'Pemakaian negatif'
  if (rata3 && rata3 > 0 && pakai > rata3 * faktor && pakai - rata3 >= 5)
    return `Pemakaian jauh di atas rata-rata (${rata3.toFixed(1)} m³) — akan dikonfirmasi admin`
  if (pakai === 0 && rata3 && rata3 > 0) return 'Pemakaian 0 m³ — akan dikonfirmasi admin'
  return null
}
