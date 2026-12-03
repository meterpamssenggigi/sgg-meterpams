import { useState } from 'react'
import { PageBar, toast, toastErr } from '../components/ui'
import { Icon } from '../components/Icon'
import { supabase, qAll } from '../lib/supabase'
import { tanggalJam, todayWita } from '../lib/format'
import { exportXlsx } from '../lib/xlsx'

const KEY = 'meterpams-backup-terakhir'

const TABEL: { nama: string; tabel: string; urut: string }[] = [
  { nama: 'pelanggan', tabel: 'v_pelanggan', urut: 'no_pelanggan' },
  { nama: 'areas', tabel: 'areas', urut: 'nama' },
  { nama: 'golongan', tabel: 'golongan', urut: 'kode' },
  { nama: 'tarif_level', tabel: 'tarif_level', urut: 'id' },
  { nama: 'biaya_non_air', tabel: 'biaya_non_air', urut: 'id' },
  { nama: 'biaya_lain_master', tabel: 'biaya_lain_master', urut: 'nama' },
  { nama: 'periode', tabel: 'periode', urut: 'id' },
  { nama: 'catat_meter', tabel: 'v_catat_meter', urut: 'id' },
  { nama: 'tagihan', tabel: 'v_tagihan', urut: 'id' },
  { nama: 'biaya_lain_pelanggan', tabel: 'biaya_lain_pelanggan', urut: 'id' },
  { nama: 'pembayaran', tabel: 'v_pembayaran', urut: 'id' },
  { nama: 'pembayaran_detail', tabel: 'pembayaran_detail', urut: 'pembayaran_id' },
  { nama: 'kas', tabel: 'kas', urut: 'id' },
  { nama: 'setoran', tabel: 'setoran', urut: 'id' },
  { nama: 'penagihan_log', tabel: 'penagihan_log', urut: 'id' },
  { nama: 'meter_induk', tabel: 'meter_induk', urut: 'periode_id' },
  { nama: 'rekap_historis', tabel: 'rekap_historis', urut: 'tahun' },
  { nama: 'pengguna', tabel: 'v_users', urut: 'nama' },
  { nama: 'area_petugas', tabel: 'area_petugas', urut: 'area_id' },
  { nama: 'settings', tabel: 'settings', urut: 'id' },
  { nama: 'organization', tabel: 'organization', urut: 'id' },
]

export function backupTerakhir(): string | null {
  try { return localStorage.getItem(KEY) } catch { return null }
}

/** true bila belum pernah backup dari perangkat ini atau sudah lebih dari 30 hari */
export function perluBackup(): boolean {
  const t = backupTerakhir()
  return !t || Date.now() - Date.parse(t) > 30 * 86400000
}

const sel = (v: unknown) => (v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : v)

export function Backup() {
  const [busy, setBusy] = useState(false)
  const [prog, setProg] = useState('')
  const [terakhir, setTerakhir] = useState(backupTerakhir())

  async function jalankan() {
    setBusy(true)
    try {
      const sheets: { name: string; rows: Record<string, unknown>[] }[] = []
      for (const t of TABEL) {
        setProg(`Mengambil ${t.nama}…`)
        const rows = await qAll<Record<string, unknown>>(() => supabase.from(t.tabel).select('*').order(t.urut))
        sheets.push({ name: t.nama, rows: rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, sel(v)]))) })
      }
      setProg('Menyusun file Excel…')
      await exportXlsx(`backup-meterpams-${todayWita()}`, sheets)
      const now = new Date().toISOString()
      localStorage.setItem(KEY, now); setTerakhir(now)
      toast(`Backup selesai: ${sheets.reduce((s, x) => s + x.rows.length, 0)} baris dari ${sheets.length} tabel`)
    } catch (e) { toastErr(e) } finally { setBusy(false); setProg('') }
  }

  return (
    <>
      <PageBar title="Backup Data" subtitle="Simpan salinan semua data ke Excel" />
      <div className="content">
        <div className="card">
          <p style={{ marginTop: 0 }}>Supabase versi gratis <b>tidak membuat backup otomatis</b>. Unduh backup minimal <b>sebulan sekali</b> (misalnya setelah tutup buku), lalu simpan file-nya di Google Drive atau flashdisk.</p>
          <p className="small muted">File berisi semua tabel (pelanggan, catat meter, tagihan, pembayaran, kas, pengguna, setting, dll.), satu sheet per tabel. Password pengguna tidak ikut.</p>
          <p className="small">Backup terakhir dari perangkat ini: <b>{terakhir ? tanggalJam(terakhir) : 'belum pernah'}</b></p>
          <button className="btn primary block lg" disabled={busy} onClick={jalankan}><Icon name="download" /> {busy ? prog || 'Memproses…' : 'Unduh backup sekarang'}</button>
        </div>
        <div className="card small">
          <b>Mengembalikan data</b>
          <p className="muted" style={{ marginBottom: 0 }}>Bila suatu saat data perlu dipulihkan, file backup ini bisa diimpor kembali ke Supabase (Table Editor → Import data from CSV, per tabel). Simpan juga file proyek dari GitHub.</p>
        </div>
      </div>
    </>
  )
}
