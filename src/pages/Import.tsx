import { useState } from 'react'
import { PageBar, Tabs, toast, toastErr } from '../components/ui'
import { Icon } from '../components/Icon'
import { supabase, q, errMsg } from '../lib/supabase'
import { exportXlsx, readXlsx } from '../lib/xlsx'
import { useAuth } from '../lib/auth'

type Mode = 'pelanggan' | 'catat'
type Row = { data: Record<string, any>; errors: string[]; status?: 'ok' | 'gagal'; pesan?: string }

const KOLOM: Record<Mode, string[]> = {
  pelanggan: ['no_pelanggan', 'nama', 'alamat', 'no_hp', 'area', 'golongan', 'meter_awal', 'no_seri_meter', 'status'],
  catat: ['tahun', 'bulan', 'no_pelanggan', 'meter_awal', 'meter_akhir'],
}

const norm = (k: string) => k.toString().trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')
const num = (v: any) => (v === '' || v === null || v === undefined ? NaN : Number(String(v).replace(/\s/g, '').replace(',', '.')))

export function ImportData() {
  const { hasRole } = useAuth()
  const [mode, setMode] = useState<Mode>('pelanggan')
  const [rows, setRows] = useState<Row[]>([])
  const [busy, setBusy] = useState(false)
  const [prog, setProg] = useState(0)

  async function template() {
    const contoh = mode === 'pelanggan'
      ? [{ no_pelanggan: '', nama: 'Contoh Nama', alamat: 'RT 01', no_hp: '081234567890', area: 'Dusun Senggigi', golongan: 'RT', meter_awal: 0, no_seri_meter: '', status: 'aktif' }]
      : [{ tahun: 2026, bulan: 1, no_pelanggan: 'SGG-0001', meter_awal: 100, meter_akhir: 112 }]
    await exportXlsx(`template-import-${mode}`, [{ name: mode, rows: contoh }])
  }

  async function baca(file?: File) {
    if (!file) return
    setBusy(true)
    try {
      const raw = (await readXlsx(file)).map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [norm(k), typeof v === 'string' ? v.trim() : v])))
      if (mode === 'pelanggan') {
        const [areas, gol, ada] = await Promise.all([
          q<any[]>(supabase.from('areas').select('id,nama')), q<any[]>(supabase.from('golongan').select('id,kode,nama')),
          q<any[]>(supabase.from('pelanggan').select('no_pelanggan')),
        ])
        const sudah = new Set(ada.map((p) => p.no_pelanggan))
        setRows(raw.map((r) => {
          const e: string[] = []
          const a = areas.find((x) => x.nama.toLowerCase() === String(r.area ?? '').toLowerCase()) ?? (areas.length === 1 && !r.area ? areas[0] : null)
          const g = gol.find((x) => [x.kode, x.nama].map((s: string) => s.toLowerCase()).includes(String(r.golongan ?? '').toLowerCase())) ?? (gol.length === 1 && !r.golongan ? gol[0] : null)
          if (!r.nama) e.push('nama kosong')
          if (!a) e.push(`area "${r.area}" tidak ada`)
          if (!g) e.push(`golongan "${r.golongan}" tidak ada`)
          if (r.no_pelanggan && sudah.has(String(r.no_pelanggan).toUpperCase())) e.push('no. pelanggan sudah ada')
          const meter = r.meter_awal === '' || r.meter_awal === undefined ? 0 : num(r.meter_awal)
          if (Number.isNaN(meter) || meter < 0) e.push('meter_awal tidak valid')
          const st = String(r.status || 'aktif').toLowerCase()
          if (!['aktif', 'nonaktif', 'putus'].includes(st)) e.push('status harus aktif/nonaktif/putus')
          return { errors: e, data: { no_pelanggan: r.no_pelanggan ? String(r.no_pelanggan) : '', nama: r.nama, alamat: r.alamat || null, no_hp: r.no_hp ? String(r.no_hp) : null, area_id: a?.id, golongan_id: g?.id, meter_awal: meter, no_seri_meter: r.no_seri_meter ? String(r.no_seri_meter) : null, status: st, _area: a?.nama, _gol: g?.kode } }
        }))
      } else {
        const pel = await q<any[]>(supabase.from('pelanggan').select('id,no_pelanggan'))
        const map = new Map(pel.map((p) => [p.no_pelanggan, p.id]))
        setRows(raw.map((r) => {
          const e: string[] = []
          const t = num(r.tahun), b = num(r.bulan), aw = num(r.meter_awal), ak = num(r.meter_akhir)
          const pid = map.get(String(r.no_pelanggan ?? '').toUpperCase())
          if (!(t >= 2000 && t <= 2100)) e.push('tahun tidak valid')
          if (!(b >= 1 && b <= 12)) e.push('bulan 1–12')
          if (!pid) e.push('no. pelanggan tidak ditemukan')
          if (Number.isNaN(aw) || Number.isNaN(ak)) e.push('angka meter tidak valid')
          else if (ak < aw) e.push('meter akhir < meter awal')
          return { errors: e, data: { tahun: t, bulan: b, no_pelanggan: r.no_pelanggan, pelanggan_id: pid, meter_awal: aw, meter_akhir: ak } }
        }))
      }
    } catch (e) { toastErr(e) } finally { setBusy(false) }
  }

  async function simpan() {
    const valid = rows.filter((r) => r.errors.length === 0 && r.status !== 'ok')
    if (!valid.length) return
    if (!confirm(`Simpan ${valid.length} baris?`)) return
    setBusy(true); setProg(0)
    const periodeCache = new Map<string, string>()
    let n = 0
    for (const r of valid) {
      try {
        if (mode === 'pelanggan') {
          const { _area, _gol, ...row } = r.data
          await q(supabase.from('pelanggan').insert(row))
        } else {
          const key = `${r.data.tahun}-${r.data.bulan}`
          let pid = periodeCache.get(key)
          if (!pid) {
            const { data } = await supabase.from('periode').select('id').eq('tahun', r.data.tahun).eq('bulan', r.data.bulan).maybeSingle()
            pid = data?.id ?? (await q<any>(supabase.rpc('buat_periode', { p_tahun: r.data.tahun, p_bulan: r.data.bulan, p_status: 'draft' }))).id
            periodeCache.set(key, pid!)
          }
          await q(supabase.from('catat_meter').upsert({ periode_id: pid, pelanggan_id: r.data.pelanggan_id, meter_awal: r.data.meter_awal, meter_akhir: r.data.meter_akhir, status: 'dikonfirmasi', catatan: 'Import data lama' }, { onConflict: 'periode_id,pelanggan_id' }))
        }
        r.status = 'ok'
      } catch (e) { r.status = 'gagal'; r.pesan = errMsg(e) }
      setProg(++n)
    }
    setRows([...rows]); setBusy(false)
    const gagal = valid.filter((r) => r.status === 'gagal').length
    toast(gagal ? `${valid.length - gagal} tersimpan, ${gagal} gagal` : `${valid.length} baris tersimpan`, gagal ? 'err' : 'ok')
  }

  const valid = rows.filter((r) => r.errors.length === 0).length
  return (
    <>
      <PageBar title="Import Data" subtitle="Pindahkan data dari aplikasi lama / Excel" />
      <div className="content">
        <Tabs value={mode} onChange={(m) => { setMode(m); setRows([]) }} items={[{ key: 'pelanggan', label: 'Pelanggan' }, ...(hasRole('administrator') ? [{ key: 'catat' as Mode, label: 'Riwayat catat meter' }] : [])]} />
        <div className="card">
          <p className="small" style={{ marginTop: 0 }}>
            Kolom: <code>{KOLOM[mode].join(', ')}</code>.<br />
            {mode === 'pelanggan'
              ? 'no_pelanggan boleh kosong (dibuat otomatis). area & golongan harus sama dengan nama area / kode golongan yang sudah dibuat.'
              : 'Periode yang belum ada dibuat dengan status Draft (tidak menerbitkan tagihan). Data ini menjadi angka meter bulan lalu untuk pencatatan berikutnya. Bila riwayat juga perlu ditagih, buka Data Meter lalu Terbitkan.'}
          </p>
          <div className="btn-row">
            <button className="btn" onClick={template}><Icon name="download" size={16} /> Unduh template</button>
            <label className="btn primary"><Icon name="upload" size={16} /> Pilih file Excel/CSV<input type="file" accept=".xlsx,.xls,.csv" hidden onChange={(e) => { baca(e.target.files?.[0]); e.target.value = '' }} /></label>
          </div>
        </div>
        {rows.length > 0 && (
          <>
            <div className="row between mb">
              <span><b>{rows.length}</b> baris · <span className="green">{valid} valid</span> · <span className="red">{rows.length - valid} error</span></span>
              <button className="btn green" disabled={busy || !valid} onClick={simpan}>{busy ? `Menyimpan ${prog}/${valid}…` : 'Simpan yang valid'}</button>
            </div>
            <div className="table-wrap">
              <table className="tbl">
                <thead><tr><th>#</th>{mode === 'pelanggan'
                  ? <><th>No.</th><th>Nama</th><th>Alamat</th><th>HP</th><th>Area</th><th>Gol</th><th className="num">Meter</th></>
                  : <><th>Periode</th><th>No. pelanggan</th><th className="num">Awal</th><th className="num">Akhir</th></>}<th>Keterangan</th></tr></thead>
                <tbody>{rows.map((r, i) => (
                  <tr key={i} style={{ background: r.errors.length || r.status === 'gagal' ? '#fff3f2' : r.status === 'ok' ? '#effaf4' : undefined }}>
                    <td>{i + 1}</td>
                    {mode === 'pelanggan'
                      ? <><td>{r.data.no_pelanggan || 'otomatis'}</td><td>{r.data.nama}</td><td>{r.data.alamat}</td><td>{r.data.no_hp}</td><td>{r.data._area}</td><td>{r.data._gol}</td><td className="num">{r.data.meter_awal}</td></>
                      : <><td>{r.data.bulan}/{r.data.tahun}</td><td>{r.data.no_pelanggan}</td><td className="num">{r.data.meter_awal}</td><td className="num">{r.data.meter_akhir}</td></>}
                    <td className={r.errors.length || r.status === 'gagal' ? 'red' : 'green'}>{r.status === 'ok' ? 'Tersimpan' : r.pesan ?? (r.errors.join('; ') || 'OK')}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </>
  )
}
