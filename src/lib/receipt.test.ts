import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ascii, kiriKanan, strukKeEscPos, type Baris } from './receipt.ts'

test('baris kiri-kanan pas 32 kolom', () => {
  const [l] = kiriKanan('Total', 'Rp 72.000')
  assert.equal(l.length, 32)
  assert.ok(l.startsWith('Total') && l.endsWith('Rp 72.000'))
})

test('teks panjang dipotong ke baris berikut', () => {
  const r = kiriKanan('Tunggakan lama (Jul-Agu 2026) pelanggan', 'Rp 60.000')
  assert.ok(r.length >= 2)
  assert.ok(r.every((x) => x.length <= 32))
  assert.ok(r[r.length - 1].endsWith('Rp 60.000'))
})

test('karakter khusus diganti ASCII', () => {
  assert.equal(ascii('6 m³ · 222 → 228 – é'), '6 m3 - 222 -> 228 - e')
})

test('ESC/POS: init, tebal, potong', () => {
  const b: Baris[] = [{ t: 'text', text: 'KPSPAMS', align: 'center', bold: true }, { t: 'hr' }, { t: 'lr', left: 'A', right: 'B' }]
  const d = strukKeEscPos(b)
  assert.deepEqual([...d.slice(0, 2)], [0x1b, 0x40])
  assert.ok(Buffer.from(d).includes(Buffer.from('KPSPAMS')))
  assert.ok(Buffer.from(d).includes(Buffer.from('-'.repeat(32))))
  assert.deepEqual([...d.slice(-4)], [0x1d, 0x56, 0x42, 0x00])
})
