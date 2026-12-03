import { useState } from 'react'
import { Fab, Field, Loadable, Modal, PageBar, toast, toastErr } from '../components/ui'
import { Icon } from '../components/Icon'
import { useAsync } from '../lib/hooks'
import { supabase, q } from '../lib/supabase'
import { inisial, rupiah } from '../lib/format'
import { navigate } from '../lib/router'

interface A { id: string; nama: string; kode: string | null; keterangan: string | null; jumlah_pelanggan: number; petugas: { id: string; nama: string }[] }

export function Area() {
  const state = useAsync(() => q<A[]>(supabase.from('v_areas').select('*').order('nama')), [])
  const belum = useAsync(async () => {
    const { data: per } = await supabase.from('periode').select('id').order('tahun', { ascending: false }).order('bulan', { ascending: false }).limit(1).maybeSingle()
    if (!per) return {} as Record<string, number>
    const rows = await q<any[]>(supabase.rpc('daftar_catat', { p_periode: per.id }))
    const m: Record<string, number> = {}
    rows.filter((r) => !r.catat_id).forEach((r) => { m[r.area_id] = (m[r.area_id] ?? 0) + 1 })
    return m
  }, [])
  const [edit, setEdit] = useState<Partial<A> | null>(null)
  const [petugas, setPetugas] = useState<A | null>(null)
  const [bna, setBna] = useState<A | null>(null)

  async function lepas(a: A, uid: string, nama: string) {
    if (!confirm(`Lepas ${nama} dari area ${a.nama}?`)) return
    try { await q(supabase.from('area_petugas').delete().eq('area_id', a.id).eq('user_id', uid)); state.reload() } catch (e) { toastErr(e) }
  }

  return (
    <>
      <PageBar title="Area Pelanggan" subtitle="Kelompok daerah catat meter" />
      <div className="content">
        <Loadable state={state} empty={(d) => d.length === 0}>{(d) => d.map((a) => (
          <div key={a.id} className="card">
            <div className="row top">
              <div style={{ position: 'relative' }}>
                <div className="avatar" style={{ width: 64, height: 64, fontSize: 20 }}>{a.kode || inisial(a.nama)}</div>
                <span className="menu-badge" style={{ top: -6, left: -6, right: 'auto', background: 'var(--purple)' }} title="Belum dicatat periode terakhir">{belum.data?.[a.id] ?? 0}</span>
              </div>
              <div className="grow">
                <div className="row between">
                  <div><div className="small muted">Area / Wilayah</div><b>{a.nama}</b></div>
                  <div className="right"><div className="small muted">Pelg.</div><b>{a.jumlah_pelanggan}</b></div>
                </div>
                <div style={{ margin: '6px 0' }}>
                  {a.petugas.map((p) => (
                    <div key={p.id} className="row small" style={{ gap: 6, color: 'var(--muted)' }}>
                      <Icon name="user" size={16} /> {p.nama}
                      <button className="icon-btn" style={{ width: 26, height: 26, color: 'var(--red)' }} onClick={() => lepas(a, p.id, p.nama)} aria-label="Lepas"><Icon name="x" size={16} /></button>
                    </div>
                  ))}
                  {a.petugas.length === 0 && <div className="small red">Belum ada petugas catat meter</div>}
                </div>
                <div className="btn-row">
                  <button className="btn navy sm" onClick={() => setEdit(a)}><Icon name="edit" size={16} /> Edit</button>
                  <button className="btn primary sm" onClick={() => setBna(a)}><Icon name="info" size={16} /> Biaya Non Air</button>
                  <button className="btn sm" onClick={() => setPetugas(a)}><Icon name="plus" size={16} /> Petugas</button>
                  <button className="btn sm" onClick={() => navigate('/admin/rute/' + a.id)}><Icon name="map" size={16} /> Atur rute</button>
                </div>
              </div>
            </div>
          </div>
        ))}</Loadable>
      </div>
      <Fab onClick={() => setEdit({})} />
      {edit && <AreaForm a={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); state.reload() }} />}
      {petugas && <TambahPetugas a={petugas} onClose={() => setPetugas(null)} onSaved={() => { setPetugas(null); state.reload() }} />}
      {bna && <BiayaNonAir filter={{ area_id: bna.id }} judul={`Biaya Non Air — ${bna.nama}`} onClose={() => setBna(null)} />}
    </>
  )
}

function AreaForm({ a, onClose, onSaved }: { a: Partial<A>; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ nama: a.nama ?? '', kode: a.kode ?? '', keterangan: a.keterangan ?? '' })
  async function save() {
    try {
      const row = { nama: f.nama.trim(), kode: f.kode.trim() || null, keterangan: f.keterangan.trim() || null }
      if (a.id) await q(supabase.from('areas').update(row).eq('id', a.id))
      else await q(supabase.from('areas').insert(row))
      toast('Area disimpan'); onSaved()
    } catch (e) { toastErr(e) }
  }
  async function hapus() {
    if (!a.id || !confirm('Hapus area ini? (hanya bisa bila tidak ada pelanggan)')) return
    try { await q(supabase.from('areas').delete().eq('id', a.id)); toast('Area dihapus'); onSaved() } catch (e) { toastErr(e) }
  }
  return (
    <Modal open title={a.id ? 'Edit Area' : 'Tambah Area'} onClose={onClose}
      footer={<>{a.id && <button className="btn red" onClick={hapus}><Icon name="trash" size={16} /></button>}<span className="grow" />
        <button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={save}>Simpan</button></>}>
      <Field label="Nama area (mis. Dusun Senggigi, RT 01)"><input value={f.nama} onChange={(e) => setF({ ...f, nama: e.target.value })} /></Field>
      <Field label="Kode singkat (opsional)"><input value={f.kode} maxLength={4} onChange={(e) => setF({ ...f, kode: e.target.value })} /></Field>
      <Field label="Keterangan"><textarea value={f.keterangan} onChange={(e) => setF({ ...f, keterangan: e.target.value })} /></Field>
    </Modal>
  )
}

function TambahPetugas({ a, onClose, onSaved }: { a: A; onClose: () => void; onSaved: () => void }) {
  const users = useAsync(() => q<any[]>(supabase.from('v_users').select('id,nama,roles,aktif').eq('aktif', true).order('nama')), [])
  const [uid, setUid] = useState('')
  async function save() {
    if (!uid) return
    try { await q(supabase.from('area_petugas').insert({ area_id: a.id, user_id: uid })); toast('Petugas ditambahkan'); onSaved() } catch (e) { toastErr(e) }
  }
  const sudah = new Set(a.petugas.map((p) => p.id))
  return (
    <Modal open title={`Tambah petugas — ${a.nama}`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={save} disabled={!uid}>Tambah</button></>}>
      <Field label="Petugas catat meter" hint="Hanya user dengan hak akses Catat Meter yang tampil.">
        <select value={uid} onChange={(e) => setUid(e.target.value)}>
          <option value="">— pilih —</option>
          {(users.data ?? []).filter((u) => u.roles.includes('catat_meter') && !sudah.has(u.id)).map((u) => <option key={u.id} value={u.id}>{u.nama}</option>)}
        </select>
      </Field>
    </Modal>
  )
}

/** daftar biaya tetap per area atau per golongan */
export function BiayaNonAir({ filter, judul, onClose }: { filter: { area_id?: string; golongan_id?: string }; judul: string; onClose: () => void }) {
  const col = filter.area_id ? 'area_id' : 'golongan_id'
  const id = (filter.area_id ?? filter.golongan_id)!
  const state = useAsync(() => q<any[]>(supabase.from('biaya_non_air').select('*').eq(col, id).order('nama')), [id])
  const [nama, setNama] = useState('')
  const [nominal, setNominal] = useState('')
  async function tambah() {
    if (!nama.trim() || !nominal) return
    try { await q(supabase.from('biaya_non_air').insert({ [col]: id, nama: nama.trim(), nominal: Number(nominal) })); setNama(''); setNominal(''); state.reload() } catch (e) { toastErr(e) }
  }
  async function toggle(b: any) { try { await q(supabase.from('biaya_non_air').update({ aktif: !b.aktif }).eq('id', b.id)); state.reload() } catch (e) { toastErr(e) } }
  async function hapus(b: any) { if (!confirm(`Hapus ${b.nama}?`)) return; try { await q(supabase.from('biaya_non_air').delete().eq('id', b.id)); state.reload() } catch (e) { toastErr(e) } }
  return (
    <Modal open title={judul} onClose={onClose} footer={<button className="btn" onClick={onClose}>Selesai</button>}>
      <p className="small muted">Biaya tetap yang ditambahkan ke setiap tagihan bulanan (mis. abonemen, pemeliharaan). Perubahan berlaku untuk tagihan baru.</p>
      <Loadable state={state}>{(d) => (
        <>
          {d.length === 0 && <p className="muted">Belum ada biaya.</p>}
          {d.map((b) => (
            <div key={b.id} className="row" style={{ padding: '8px 0', borderBottom: '1px solid var(--line)' }}>
              <span className="grow" style={{ textDecoration: b.aktif ? 'none' : 'line-through' }}>{b.nama}</span>
              <b>{rupiah(b.nominal)}</b>
              <button className="btn sm" onClick={() => toggle(b)}>{b.aktif ? 'Nonaktifkan' : 'Aktifkan'}</button>
              <button className="icon-btn" onClick={() => hapus(b)}><Icon name="trash" size={18} /></button>
            </div>
          ))}
        </>
      )}</Loadable>
      <div className="grid2 mt">
        <Field label="Nama biaya"><input value={nama} onChange={(e) => setNama(e.target.value)} placeholder="Abonemen" /></Field>
        <Field label="Nominal (Rp)"><input inputMode="numeric" value={nominal} onChange={(e) => setNominal(e.target.value.replace(/\D/g, ''))} /></Field>
      </div>
      <button className="btn primary block" onClick={tambah}><Icon name="plus" size={16} /> Tambah biaya</button>
    </Modal>
  )
}
