import { useState } from 'react'
import { Fab, Field, Loadable, Modal, PageBar, Tabs, toast, toastErr } from '../components/ui'
import { Icon } from '../components/Icon'
import { useAsync } from '../lib/hooks'
import { supabase, q, rpc } from '../lib/supabase'
import { angka, rupiah } from '../lib/format'
import { hitungTagihan } from '../lib/tarif'
import { BiayaNonAir } from './Area'

interface G { id: string; kode: string; nama: string; min_pakai: number; aktif: boolean; jumlah_level: number; jumlah_bna: number; jumlah_pelanggan: number }

export function Golongan() {
  const [tab, setTab] = useState<'golongan' | 'lain'>('golongan')
  return (
    <>
      <PageBar title="Golongan & Tarif" />
      <div className="content">
        <Tabs value={tab} onChange={setTab} items={[{ key: 'golongan', label: 'Golongan' }, { key: 'lain', label: 'Biaya Lain' }]} />
        {tab === 'golongan' ? <DaftarGolongan /> : <BiayaLain />}
      </div>
    </>
  )
}

function DaftarGolongan() {
  const state = useAsync(() => q<G[]>(supabase.from('v_golongan').select('*').order('kode')), [])
  const [edit, setEdit] = useState<Partial<G> | null>(null)
  const [tarif, setTarif] = useState<G | null>(null)
  const [bna, setBna] = useState<G | null>(null)
  return (
    <>
      <Loadable state={state} empty={(d) => d.length === 0}>{(d) => d.map((g) => (
        <div key={g.id} className="card">
          <div className="row top">
            <div className="avatar" style={{ borderRadius: 10 }}>{g.kode}</div>
            <div className="grow">
              <b>{g.nama}</b> {!g.aktif && <span className="pill pill-gray">nonaktif</span>}
              <div className="kv">
                <div><span>TLM</span><span>{g.jumlah_level}</span></div>
                <div><span>BNA</span><span>{g.jumlah_bna}</span></div>
                <div><span>Pelg.</span><span>{g.jumlah_pelanggan}</span></div>
                <div><span>Min. Pakai</span><span>{angka(g.min_pakai)}</span></div>
              </div>
              <div className="btn-row mt">
                <button className="btn sm" onClick={() => setEdit(g)}><Icon name="edit" size={16} /> Edit</button>
                <button className="btn sm" onClick={() => setTarif(g)}><Icon name="tag" size={16} /> Tarif</button>
                <button className="btn sm" onClick={() => setBna(g)}><Icon name="info" size={16} /> Biaya Non Air</button>
              </div>
            </div>
          </div>
        </div>
      ))}</Loadable>
      <p className="small muted">TLM = jumlah tingkat level tarif meter (progresif). BNA = jumlah komponen biaya non air (biaya tetap bulanan).</p>
      <Fab onClick={() => setEdit({ aktif: true, min_pakai: 0 })} />
      {edit && <GolonganForm g={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); state.reload() }} />}
      {tarif && <TarifForm g={tarif} onClose={() => { setTarif(null); state.reload() }} />}
      {bna && <BiayaNonAir filter={{ golongan_id: bna.id }} judul={`Biaya Non Air — ${bna.nama}`} onClose={() => { setBna(null); state.reload() }} />}
    </>
  )
}

function GolonganForm({ g, onClose, onSaved }: { g: Partial<G>; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ kode: g.kode ?? '', nama: g.nama ?? '', min_pakai: String(g.min_pakai ?? 0), aktif: g.aktif ?? true })
  async function save() {
    try {
      const row = { kode: f.kode.trim().toUpperCase(), nama: f.nama.trim(), min_pakai: Number(f.min_pakai || 0), aktif: f.aktif }
      if (g.id) await q(supabase.from('golongan').update(row).eq('id', g.id))
      else await q(supabase.from('golongan').insert(row))
      toast('Golongan disimpan'); onSaved()
    } catch (e) { toastErr(e) }
  }
  return (
    <Modal open title={g.id ? 'Edit Golongan' : 'Tambah Golongan'} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={save}>Simpan</button></>}>
      <div className="grid2">
        <Field label="Kode"><input value={f.kode} maxLength={4} onChange={(e) => setF({ ...f, kode: e.target.value })} placeholder="RT" /></Field>
        <Field label="Minimal pakai (m³)" hint="Pemakaian di bawah ini tetap ditagih sebesar minimal."><input inputMode="decimal" value={f.min_pakai} onChange={(e) => setF({ ...f, min_pakai: e.target.value.replace(',', '.') })} /></Field>
      </div>
      <Field label="Nama golongan"><input value={f.nama} onChange={(e) => setF({ ...f, nama: e.target.value })} placeholder="Rumah Tangga" /></Field>
      <label className="check"><input type="checkbox" checked={f.aktif} onChange={(e) => setF({ ...f, aktif: e.target.checked })} /> Aktif</label>
    </Modal>
  )
}

type Lv = { batas_atas: string; harga: string }

function TarifForm({ g, onClose }: { g: G; onClose: () => void }) {
  const [rows, setRows] = useState<Lv[] | null>(null)
  const [contoh, setContoh] = useState('15')
  const state = useAsync(async () => {
    const d = await q<any[]>(supabase.from('tarif_level').select('*').eq('golongan_id', g.id).order('urutan'))
    const r = d.map((x) => ({ batas_atas: x.batas_atas === null ? '' : String(Number(x.batas_atas)), harga: String(Number(x.harga_per_m3)) }))
    setRows(r.length ? r : [{ batas_atas: '10', harga: '' }, { batas_atas: '', harga: '' }])
    const bna = await q<any[]>(supabase.from('biaya_non_air').select('nominal').eq('golongan_id', g.id).eq('aktif', true))
    return bna.reduce((s, b) => s + Number(b.nominal), 0)
  }, [g.id])

  const levels = (rows ?? []).map((r, i, arr) => ({
    urutan: i + 1,
    batas_bawah: i === 0 ? 0 : Number(arr[i - 1].batas_atas || 0),
    batas_atas: r.batas_atas === '' ? null : Number(r.batas_atas),
    harga_per_m3: Number(r.harga || 0),
  }))

  function validasi(): string | null {
    for (let i = 0; i < levels.length; i++) {
      const l = levels[i]
      if (!rows![i].harga) return `Isi harga level ${i + 1}`
      if (i < levels.length - 1 && (l.batas_atas === null || l.batas_atas <= l.batas_bawah)) return `Batas atas level ${i + 1} harus lebih besar dari ${l.batas_bawah}`
    }
    return null
  }

  async function save() {
    const err = validasi()
    if (err) return toast(err, 'err')
    try {
      await rpc('simpan_tarif', { p_golongan: g.id, p_levels: levels.map((l) => ({ batas_atas: l.batas_atas, harga_per_m3: l.harga_per_m3 })) })
      toast('Tarif disimpan. Berlaku untuk tagihan yang diterbitkan/dihitung setelah ini.'); onClose()
    } catch (e) { toastErr(e) }
  }

  const set = (i: number, k: keyof Lv, v: string) => setRows(rows!.map((r, j) => (j === i ? { ...r, [k]: v.replace(',', '.').replace(/[^\d.]/g, '') } : r)))
  const sim = rows && !validasi() ? hitungTagihan({ pemakaian: Number(contoh || 0), minPakai: Number(g.min_pakai), levels, bna: state.data ?? 0 }) : null

  return (
    <Modal open title={`Tarif — ${g.nama}`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={save}>Simpan tarif</button></>}>
      <p className="small muted">Tarif progresif: pemakaian dihitung bertingkat sesuai rentang. Level terakhir berlaku untuk pemakaian di atasnya (tanpa batas).</p>
      {rows && rows.map((r, i) => (
        <div key={i} className="row" style={{ alignItems: 'flex-end' }}>
          <div className="num-badge soft" style={{ minWidth: 34, height: 34, fontSize: 14, marginBottom: 14 }}>{i + 1}</div>
          <Field label="Dari (m³)" className="grow"><input value={levels[i].batas_bawah} disabled /></Field>
          <Field label="Sampai (m³)" className="grow">
            <input inputMode="decimal" value={i === rows.length - 1 ? '' : r.batas_atas} disabled={i === rows.length - 1}
              placeholder={i === rows.length - 1 ? 'tanpa batas' : ''} onChange={(e) => set(i, 'batas_atas', e.target.value)} />
          </Field>
          <Field label="Harga / m³" className="grow"><input inputMode="numeric" value={r.harga} onChange={(e) => set(i, 'harga', e.target.value)} /></Field>
          {rows.length > 1 && <button className="icon-btn" style={{ marginBottom: 14 }} onClick={() => setRows(rows.filter((_, j) => j !== i))}><Icon name="trash" size={18} /></button>}
        </div>
      ))}
      <button className="btn sm" onClick={() => setRows([...(rows ?? []).slice(0, -1), { batas_atas: '', harga: '' }, (rows ?? []).slice(-1)[0] ?? { batas_atas: '', harga: '' }])}>
        <Icon name="plus" size={16} /> Tambah level
      </button>
      <div className="card mt" style={{ background: '#f4f8fb' }}>
        <div className="row"><b className="grow">Simulasi</b>
          <input className="input" style={{ width: 90 }} inputMode="decimal" value={contoh} onChange={(e) => setContoh(e.target.value.replace(',', '.'))} /> m³</div>
        {sim && (
          <div className="small mt">
            {sim.rincian.map((r) => <div key={r.urutan} className="row between"><span>Level {r.urutan}: {angka(r.volume)} m³ × {rupiah(r.harga)}</span><span>{rupiah(r.subtotal)}</span></div>)}
            <div className="row between"><span>Biaya non air</span><span>{rupiah(sim.bna)}</span></div>
            <div className="row between bold"><span>Total</span><span>{rupiah(sim.total)}</span></div>
          </div>
        )}
      </div>
    </Modal>
  )
}

function BiayaLain() {
  const state = useAsync(() => q<any[]>(supabase.from('biaya_lain_master').select('*').order('nama')), [])
  const [nama, setNama] = useState('')
  const [nominal, setNominal] = useState('')
  async function tambah() {
    if (!nama.trim()) return
    try { await q(supabase.from('biaya_lain_master').insert({ nama: nama.trim(), nominal_default: Number(nominal || 0) })); setNama(''); setNominal(''); state.reload() } catch (e) { toastErr(e) }
  }
  async function hapus(id: string) { if (!confirm('Hapus jenis biaya ini?')) return; try { await q(supabase.from('biaya_lain_master').delete().eq('id', id)); state.reload() } catch (e) { toastErr(e) } }
  return (
    <>
      <p className="small muted">Jenis biaya insidental yang bisa dibebankan ke pelanggan tertentu pada periode tertentu (dari halaman detail pelanggan), mis. pasang baru, ganti meter, sambung kembali.</p>
      <Loadable state={state}>{(d) => (
        <div className="card" style={{ padding: 0 }}>
          {d.length === 0 && <p className="muted" style={{ padding: 14 }}>Belum ada.</p>}
          {d.map((b, i) => (
            <div key={b.id} className="row" style={{ padding: '12px 14px', borderTop: i ? '1px solid var(--line)' : 'none' }}>
              <span className="grow">{b.nama}</span><b>{rupiah(b.nominal_default)}</b>
              <button className="icon-btn" onClick={() => hapus(b.id)}><Icon name="trash" size={18} /></button>
            </div>
          ))}
        </div>
      )}</Loadable>
      <div className="card">
        <div className="grid2">
          <Field label="Nama biaya"><input value={nama} onChange={(e) => setNama(e.target.value)} /></Field>
          <Field label="Nominal default (Rp)"><input inputMode="numeric" value={nominal} onChange={(e) => setNominal(e.target.value.replace(/\D/g, ''))} /></Field>
        </div>
        <button className="btn primary block" onClick={tambah}><Icon name="plus" size={16} /> Tambah</button>
      </div>
    </>
  )
}
