import { useEffect, useState } from 'react'
import { Empty, Field, Loadable, Modal, PageBar, Photo, toast, toastErr } from '../components/ui'
import { Icon } from '../components/Icon'
import { useAsync } from '../lib/hooks'
import { supabase, q, signedUrl } from '../lib/supabase'
import { angka, periodeLabel, tanggalJam } from '../lib/format'

export function Konfirmasi() {
  const state = useAsync(() => q<any[]>(supabase.from('v_catat_meter').select('*').eq('status', 'perlu_konfirmasi').order('tahun').order('bulan').order('no_pelanggan')), [])
  const [edit, setEdit] = useState<any>(null)

  async function setStatus(c: any, status: 'dikonfirmasi' | 'ditolak') {
    let alasan = c.alasan_status
    if (status === 'ditolak') {
      const a = prompt('Alasan menolak (petugas perlu mencatat ulang):', '')
      if (a === null) return
      alasan = a || 'Ditolak admin'
    }
    try {
      await q(supabase.from('catat_meter').update({ status, alasan_status: alasan }).eq('id', c.id))
      toast(status === 'dikonfirmasi' ? 'Dikonfirmasi — tagihan diterbitkan' : 'Ditolak — petugas perlu mencatat ulang')
      state.reload()
    } catch (e) { toastErr(e) }
  }

  return (
    <>
      <PageBar title="Konfirmasi Catat Meter" subtitle="Pemakaian tidak wajar / ganti meter" />
      <div className="content">
        <Loadable state={state}>{(d) => d.length === 0 ? <Empty icon="checkCircle" text="Tidak ada catatan yang perlu dikonfirmasi" /> : d.map((c) => (
          <div key={c.id} className="card">
            <div className="row top">
              <div className="grow">
                <b>{c.pelanggan_nama}</b> <span className="small muted">{c.no_pelanggan}</span>
                <div className="small muted">{periodeLabel(c.tahun, c.bulan)} · {c.area_nama}</div>
                <div className="kv">
                  <div><span>Awal</span><span>{angka(c.meter_awal)}</span></div>
                  <div><span>Akhir</span><span>{angka(c.meter_akhir)}</span></div>
                  <div><span>Pakai</span><span className="red">{angka(c.pemakaian)} m³</span></div>
                </div>
                {c.ganti_meter && <div className="small">Ganti meter: lama s/d {angka(c.meter_lama_akhir)}, baru mulai {angka(c.meter_baru_awal)}</div>}
                <div className="small" style={{ color: '#b86a00', marginTop: 6 }}><Icon name="alert" size={14} /> {c.alasan_status}</div>
                {c.catatan && <div className="small muted">Catatan petugas: {c.catatan}</div>}
                <div className="tiny muted">{c.petugas_nama} · {tanggalJam(c.dicatat_at)}</div>
              </div>
              <FotoMeter path={c.foto_path} />
            </div>
            <div className="btn-row mt">
              <button className="btn green sm" onClick={() => setStatus(c, 'dikonfirmasi')}><Icon name="check" size={16} /> Konfirmasi</button>
              <button className="btn sm" onClick={() => setEdit(c)}><Icon name="edit" size={16} /> Koreksi angka</button>
              <button className="btn red sm" onClick={() => setStatus(c, 'ditolak')}><Icon name="x" size={16} /> Tolak</button>
            </div>
          </div>
        ))}</Loadable>
      </div>
      {edit && <Koreksi c={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); state.reload() }} />}
    </>
  )
}

export function FotoMeter({ path }: { path: string | null }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => { signedUrl('foto-meter', path).then(setUrl) }, [path])
  if (!path) return <div className="thumb" style={{ display: 'grid', placeItems: 'center', color: 'var(--muted)' }}><Icon name="camera" /></div>
  return <Photo url={url} alt="Foto meter" />
}

function Koreksi({ c, onClose, onSaved }: { c: any; onClose: () => void; onSaved: () => void }) {
  const [awal, setAwal] = useState(String(Number(c.meter_awal)))
  const [akhir, setAkhir] = useState(String(Number(c.meter_akhir)))
  async function save() {
    try {
      await q(supabase.from('catat_meter').update({ meter_awal: Number(awal), meter_akhir: Number(akhir), status: 'dikonfirmasi', alasan_status: 'Dikoreksi admin' }).eq('id', c.id))
      toast('Dikoreksi & dikonfirmasi'); onSaved()
    } catch (e) { toastErr(e) }
  }
  return (
    <Modal open title={`Koreksi — ${c.pelanggan_nama}`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={save}>Simpan & konfirmasi</button></>}>
      <div className="grid2">
        <Field label="Meter awal"><input inputMode="decimal" value={awal} onChange={(e) => setAwal(e.target.value.replace(',', '.'))} /></Field>
        <Field label="Meter akhir"><input inputMode="decimal" value={akhir} onChange={(e) => setAkhir(e.target.value.replace(',', '.'))} /></Field>
      </div>
      <p className="small muted">Pemakaian: <b>{angka(Number(akhir) - Number(awal))} m³</b></p>
    </Modal>
  )
}
