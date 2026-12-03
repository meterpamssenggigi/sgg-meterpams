import { useMemo, useState } from 'react'
import { Empty, Field, Loadable, Modal, PageBar, SearchBox, Stat, StatusPill, toast, toastErr } from '../components/ui'
import { Icon } from '../components/Icon'
import { useAsync } from '../lib/hooks'
import { supabase, q, rpc } from '../lib/supabase'
import { rupiah, tanggal, tanggalJam } from '../lib/format'
import { tampilHp } from '../lib/config'
import { navigate } from '../lib/router'
import { useAuth } from '../lib/auth'
import { pesanTagihan, waLink } from '../lib/wa'
import { exportXlsx } from '../lib/xlsx'

export function Penagihan() {
  const { settings, org } = useAuth()
  const state = useAsync(() => q<any[]>(supabase.from('v_tunggakan').select('*')), [])
  const [cari, setCari] = useState('')
  const [urut, setUrut] = useState<'total' | 'bulan' | 'nama'>('total')
  const [log, setLog] = useState<any>(null)

  const list = useMemo(() => [...(state.data ?? [])]
    .filter((r) => !cari || `${r.nama} ${r.no_pelanggan} ${r.alamat ?? ''}`.toLowerCase().includes(cari.toLowerCase()))
    .sort((a, b) => urut === 'nama' ? a.nama.localeCompare(b.nama) : urut === 'bulan' ? b.jumlah_bulan - a.jumlah_bulan : Number(b.total_tunggakan) - Number(a.total_tunggakan)),
  [state.data, cari, urut])
  const total = list.reduce((s, r) => s + Number(r.total_tunggakan), 0)

  async function kirim(r: any) {
    try {
      const tagihan = await rpc<any[]>('tagihan_terbuka', { p_pelanggan: r.pelanggan_id })
      const text = pesanTagihan(settings?.template_wa ?? '', { nama: r.nama, no_pelanggan: r.no_pelanggan, organisasi: org?.nama ?? '', tagihan })
      window.open(waLink(r.no_hp, text), '_blank')
      await q(supabase.from('penagihan_log').insert({ pelanggan_id: r.pelanggan_id, status: 'diingatkan', catatan: 'Pesan WhatsApp' }))
      state.reload()
    } catch (e) { toastErr(e) }
  }

  function exportFile() {
    exportXlsx('daftar-tunggakan', [{ name: 'Tunggakan', rows: list.map((r, i) => ({
      No: i + 1, 'No. Pelanggan': r.no_pelanggan, Nama: r.nama, Alamat: r.alamat ?? '', Area: r.area_nama, 'No. HP': r.no_hp ?? '',
      'Jumlah Bulan': r.jumlah_bulan, 'Total Tunggakan': Number(r.total_tunggakan), 'Jatuh Tempo Tertua': r.jatuh_tempo_tertua, 'Status Penagihan': r.status_penagihan ?? '',
    })) }])
  }

  return (
    <>
      <PageBar title="Penagihan" subtitle="Pelanggan menunggak (lewat jatuh tempo)"
        right={<button className="icon-btn light" onClick={exportFile} title="Export Excel"><Icon name="download" /></button>} />
      <div className="content">
        <div className="stats">
          <Stat label="Pelanggan menunggak" value={list.length} tone="red" />
          <Stat label="Total tunggakan" value={rupiah(total)} sub="belum termasuk denda" tone="red" />
        </div>
        <SearchBox value={cari} onChange={setCari} placeholder="Cari pelanggan" />
        <div className="chips">
          {([['total', 'Terbesar'], ['bulan', 'Terlama'], ['nama', 'Nama']] as const).map(([k, l]) =>
            <button key={k} className={`chip ${urut === k ? 'active' : ''}`} onClick={() => setUrut(k)}><span className="chip-dot" />{l}</button>)}
        </div>
        <Loadable state={state}>{() => list.length === 0 ? <Empty icon="checkCircle" text="Tidak ada tunggakan" /> : list.map((r) => (
          <div key={r.pelanggan_id} className="card">
            <div className="row top">
              <div className="num-badge" style={{ background: r.jumlah_bulan >= 3 ? 'var(--red)' : 'var(--orange)' }}>{r.jumlah_bulan}</div>
              <div className="grow" onClick={() => navigate('/pelanggan/' + r.pelanggan_id)} style={{ cursor: 'pointer' }}>
                <b>{r.nama}</b> <span className="small muted">{r.no_pelanggan}</span>
                <div className="small muted">{r.alamat || r.area_nama} · {tampilHp(r.no_hp)}</div>
                <div className="small">Tertua jatuh tempo {tanggal(r.jatuh_tempo_tertua)}</div>
                {r.status_penagihan && <div className="small"><StatusPill status={r.status_penagihan} /> <span className="muted">{tanggalJam(r.terakhir_ditagih)}</span></div>}
              </div>
              <div className="right"><div className="tiny muted">{r.jumlah_bulan} bulan</div><b className="red">{rupiah(r.total_tunggakan)}</b></div>
            </div>
            <div className="btn-row mt">
              {r.no_hp && <button className="btn green sm" onClick={() => kirim(r)}><Icon name="wa" size={16} /> Ingatkan via WA</button>}
              <button className="btn sm" onClick={() => setLog(r)}><Icon name="edit" size={16} /> Catat tindak lanjut</button>
            </div>
          </div>
        ))}</Loadable>
      </div>
      {log && <LogForm r={log} onClose={() => setLog(null)} onSaved={() => { setLog(null); state.reload() }} />}
    </>
  )
}

function LogForm({ r, onClose, onSaved }: { r: any; onClose: () => void; onSaved: () => void }) {
  const [status, setStatus] = useState('janji_bayar')
  const [catatan, setCatatan] = useState('')
  const riwayat = useAsync(() => q<any[]>(supabase.from('penagihan_log').select('*').eq('pelanggan_id', r.pelanggan_id).order('created_at', { ascending: false }).limit(10)), [r.pelanggan_id])
  async function save() {
    try { await q(supabase.from('penagihan_log').insert({ pelanggan_id: r.pelanggan_id, status, catatan: catatan || null })); toast('Dicatat'); onSaved() } catch (e) { toastErr(e) }
  }
  return (
    <Modal open title={`Tindak lanjut — ${r.nama}`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={save}>Simpan</button></>}>
      <Field label="Status">
        <select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="diingatkan">Sudah diingatkan</option><option value="janji_bayar">Janji bayar</option>
          <option value="putus_sementara">Putus sementara</option><option value="lainnya">Lainnya</option>
        </select>
      </Field>
      <Field label="Catatan"><textarea value={catatan} onChange={(e) => setCatatan(e.target.value)} placeholder="mis. janji bayar tanggal 10" /></Field>
      {(riwayat.data ?? []).length > 0 && <h3>Riwayat</h3>}
      {(riwayat.data ?? []).map((l) => <div key={l.id} className="small" style={{ padding: '4px 0', borderBottom: '1px solid var(--line)' }}><StatusPill status={l.status} /> {tanggalJam(l.created_at)} {l.catatan && `· ${l.catatan}`}</div>)}
    </Modal>
  )
}
