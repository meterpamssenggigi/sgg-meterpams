import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hitungBiayaAir, hitungTagihan, hitungDenda, hitungPemakaian, bulanPenuh, cekAnomali } from './tarif.ts'

const levels = [
  { urutan: 1, batas_bawah: 0, batas_atas: 10, harga_per_m3: 3000 },
  { urutan: 2, batas_bawah: 10, batas_atas: null, harga_per_m3: 4000 },
]

test('tarif progresif (sama dengan uji SQL)', () => {
  assert.equal(hitungBiayaAir(10, 0, levels).air, 30000)
  assert.equal(hitungBiayaAir(15, 0, levels).air, 50000)
  assert.equal(hitungBiayaAir(75, 0, levels).air, 30000 + 65 * 4000)
  assert.equal(hitungBiayaAir(0, 0, levels).air, 0)
  assert.equal(hitungBiayaAir(8.5, 0, levels).air, 25500)
})

test('pemakaian minimum', () => {
  const r = hitungBiayaAir(2, 5, levels)
  assert.equal(r.tagih, 5)
  assert.equal(r.air, 15000)
})

test('total tagihan dengan BNA, biaya lain, PPN', () => {
  assert.equal(hitungTagihan({ pemakaian: 15, minPakai: 0, levels, bna: 5000 }).total, 55000)
  assert.equal(hitungTagihan({ pemakaian: 11, minPakai: 0, levels, bna: 5000, lain: 150000 }).total, 189000)
  const p = hitungTagihan({ pemakaian: 10, minPakai: 0, levels, bna: 0, ppnPersen: 11 })
  assert.equal(p.ppn, 3300)
  assert.equal(p.total, 33300)
})

test('pemakaian & ganti meter', () => {
  assert.equal(hitungPemakaian({ meter_awal: 100, meter_akhir: 110 }), 10)
  assert.equal(hitungPemakaian({ meter_awal: 50, meter_akhir: 3, ganti_meter: true, meter_lama_akhir: 58, meter_baru_awal: 0 }), 11)
  assert.equal(hitungPemakaian({ meter_awal: 691.296, meter_akhir: 700 }), 8.704)
})

test('denda bulanan × bulan (sama dengan uji SQL)', () => {
  const s = { denda_nominal: 5000, denda_mode: 'bulanan' as const, denda_kali_bulan: true }
  assert.equal(hitungDenda('2026-10-25', '2026-10-25', s), 0)
  assert.equal(hitungDenda('2026-10-25', '2026-10-26', s), 5000)
  assert.equal(hitungDenda('2026-10-25', '2026-11-25', s), 10000)
  assert.equal(hitungDenda('2026-10-25', '2026-12-02', s), 10000)
  assert.equal(hitungDenda('2026-10-25', '2026-12-26', s), 15000)
})

test('denda flat & harian', () => {
  assert.equal(hitungDenda('2026-10-25', '2026-12-26', { denda_nominal: 5000, denda_mode: 'bulanan', denda_kali_bulan: false }), 5000)
  assert.equal(hitungDenda('2026-10-25', '2026-10-30', { denda_nominal: 1000, denda_mode: 'harian', denda_kali_bulan: false }), 5000)
  assert.equal(hitungDenda('2026-10-25', '2026-12-30', { denda_nominal: 0, denda_mode: 'harian', denda_kali_bulan: true }), 0)
})

test('bulan penuh', () => {
  assert.equal(bulanPenuh('2026-01-31', '2026-02-28'), 0)
  assert.equal(bulanPenuh('2026-01-15', '2027-01-15'), 12)
})

test('anomali', () => {
  assert.ok(cekAnomali(75, 12.5))
  assert.equal(cekAnomali(14, 12.5), null)
  assert.ok(cekAnomali(0, 10))
  assert.equal(cekAnomali(0, null), null)
  assert.ok(cekAnomali(10, 10, 3, true))
})
