import { Fragment, useState } from 'react'
import { Loadable, PageBar, Empty } from '../components/ui'
import { useAsync } from '../lib/hooks'
import { supabase, q } from '../lib/supabase'
import { tanggalJam } from '../lib/format'

const TABEL: Record<string, string> = {
  pelanggan: 'Pelanggan', catat_meter: 'Catat meter', pembayaran: 'Pembayaran', tarif_level: 'Tarif', biaya_non_air: 'Biaya non air',
  golongan: 'Golongan', areas: 'Area', area_petugas: 'Petugas area', settings: 'Setting', organization: 'Organisasi',
  user_roles: 'Hak akses', profiles: 'Akun', kas: 'Kas', periode: 'Periode', biaya_lain_pelanggan: 'Biaya lain', setoran: 'Setoran',
}
const AKSI: Record<string, string> = { insert: 'menambah', update: 'mengubah', delete: 'menghapus' }
const ABAI = new Set(['updated_at', 'created_at'])

function ringkas(l: any): string {
  const baru = l.data_baru ?? {}, lama = l.data_lama ?? {}
  const label = baru.nama ?? lama.nama ?? baru.no_pelanggan ?? lama.no_pelanggan ?? baru.no_struk ?? lama.no_struk ?? baru.kategori ?? ''
  if (l.aksi !== 'update') return String(label)
  const ubah = Object.keys(baru).filter((k) => !ABAI.has(k) && JSON.stringify(baru[k]) !== JSON.stringify(lama[k]))
  return `${label ? label + ': ' : ''}${ubah.slice(0, 4).map((k) => `${k} ${fmt(lama[k])} → ${fmt(baru[k])}`).join('; ')}${ubah.length > 4 ? ' …' : ''}`
}
const fmt = (v: unknown) => (v === null || v === undefined ? '∅' : typeof v === 'object' ? JSON.stringify(v).slice(0, 30) : String(v).slice(0, 40))

export function Logs() {
  const [tabel, setTabel] = useState('')
  const [page, setPage] = useState(0)
  const N = 50
  const state = useAsync(() => {
    let qq = supabase.from('v_audit_logs').select('*').order('created_at', { ascending: false }).range(page * N, page * N + N - 1)
    if (tabel) qq = qq.eq('tabel', tabel)
    return q<any[]>(qq)
  }, [tabel, page])
  const [buka, setBuka] = useState<number | null>(null)
  return (
    <>
      <PageBar title="Log Perubahan" subtitle="Siapa mengubah apa, kapan" />
      <div className="content">
        <select className="input mb" value={tabel} onChange={(e) => { setTabel(e.target.value); setPage(0) }}>
          <option value="">Semua data</option>{Object.entries(TABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <Loadable state={state}>{(d) => d.length === 0 ? <Empty /> : (
          <div className="table-wrap">
            <table className="tbl">
              <thead><tr><th>Waktu</th><th>User</th><th>Aksi</th><th>Data</th><th>Rincian</th></tr></thead>
              <tbody>{d.map((l) => (
                <Fragment key={l.id}>
                  <tr className="click" onClick={() => setBuka(buka === l.id ? null : l.id)}>
                    <td>{tanggalJam(l.created_at)}</td><td>{l.user_nama ?? 'sistem'}</td><td>{AKSI[l.aksi] ?? l.aksi}</td>
                    <td>{TABEL[l.tabel] ?? l.tabel}</td><td style={{ whiteSpace: 'normal', maxWidth: 420 }}>{ringkas(l)}</td>
                  </tr>
                  {buka === l.id && <tr><td colSpan={5}><pre className="small" style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{JSON.stringify({ sebelum: l.data_lama, sesudah: l.data_baru }, null, 2)}</pre></td></tr>}
                </Fragment>
              ))}</tbody>
            </table>
          </div>
        )}</Loadable>
        <div className="row between mt">
          <button className="btn" disabled={page === 0} onClick={() => setPage(page - 1)}>← Baru</button>
          <span className="muted small">Halaman {page + 1}</span>
          <button className="btn" disabled={(state.data?.length ?? 0) < N} onClick={() => setPage(page + 1)}>Lama →</button>
        </div>
      </div>
    </>
  )
}
