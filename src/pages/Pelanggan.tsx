import { useMemo, useState } from 'react'
import { Chip, Fab, Field, HBars, Loadable, Modal, PageBar, SearchBox, Spinner, StatusPill, Stat, toast, toastErr } from '../components/ui'
import { Icon } from '../components/Icon'
import { useAsync } from '../lib/hooks'
import { supabase, q, rpc } from '../lib/supabase'
import { angka, labelTagihan, periodeLabel, rupiah, tanggal } from '../lib/format'
import { tampilHp } from '../lib/config'
import { navigate } from '../lib/router'
import { useAuth } from '../lib/auth'
import { pesanTagihan, waLink } from '../lib/wa'

export interface Pel {
  id: string; no_pelanggan: string; nama: string; alamat: string | null; no_hp: string | null; area_id: string; golongan_id: string
  no_seri_meter: string | null; meter_awal: number; tgl_pasang: string | null; status: string; catatan: string | null
  area_nama: string; golongan_nama: string; golongan_kode: string; lat: number | null; lng: number | null
}

export function PelangganList() {
  const { hasAny } = useAuth()
  const boleh = hasAny(['administrator', 'kelola_pelanggan'])
  const state = useAsync(() => q<Pel[]>(supabase.from('v_pelanggan').select('*').order('no_pelanggan')), [])
  const areas = useAsync(() => q<any[]>(supabase.from('areas').select('id,nama').order('nama')), [])
  const [cari, setCari] = useState('')
  const [status, setStatus] = useState('aktif')
  const [area, setArea] = useState('')
  const [edit, setEdit] = useState<Partial<Pel> | null>(null)

  const list = useMemo(() => (state.data ?? []).filter((p) =>
    (!status || p.status === status) && (!area || p.area_id === area) &&
    (!cari || `${p.no_pelanggan} ${p.nama} ${p.alamat ?? ''} ${p.no_hp ?? ''}`.toLowerCase().includes(cari.toLowerCase()))), [state.data, cari, status, area])

  return (
    <>
      <PageBar title="Data Pelanggan" subtitle={`${list.length} pelanggan`}
        right={<>
          <button className="icon-btn light" onClick={() => navigate('/pelanggan/kartu' + (area ? '?area=' + area : ''))} title="Cetak kartu pelanggan"><Icon name="tag" /></button>
          {boleh && <button className="icon-btn light" onClick={() => navigate('/pelanggan/import')} title="Import Excel"><Icon name="upload" /></button>}
        </>} />
      <div className="content">
        <SearchBox value={cari} onChange={setCari} placeholder="Cari nama / no. pelanggan / alamat" />
        <div className="chips">
          {[['aktif', 'Aktif'], ['nonaktif', 'Nonaktif'], ['putus', 'Putus'], ['', 'Semua']].map(([k, l]) =>
            <Chip key={k} active={status === k} onClick={() => setStatus(k)}>{l}</Chip>)}
          {(areas.data?.length ?? 0) > 1 && (
            <select className="input" style={{ width: 'auto', minHeight: 36 }} value={area} onChange={(e) => setArea(e.target.value)}>
              <option value="">Semua area</option>{areas.data!.map((a) => <option key={a.id} value={a.id}>{a.nama}</option>)}
            </select>
          )}
        </div>
        <Loadable state={state} empty={() => list.length === 0}>{() => list.map((p) => (
          <button key={p.id} className="list-item" onClick={() => navigate('/pelanggan/' + p.id)}>
            <div className="avatar" style={{ width: 44, height: 44, fontSize: 13, background: p.status === 'aktif' ? 'var(--blue)' : '#8a99a8' }}>{p.golongan_kode}</div>
            <div className="grow">
              <b>{p.nama}</b> <span className="small muted">{p.no_pelanggan}</span>
              <div className="small muted">{p.alamat || '-'} · {p.area_nama}</div>
            </div>
            {p.status !== 'aktif' && <StatusPill status={p.status} />}
            <Icon name="chevron" />
          </button>
        ))}</Loadable>
      </div>
      {boleh && <Fab onClick={() => setEdit({ status: 'aktif', meter_awal: 0 })} />}
      {edit && <PelangganForm p={edit} onClose={() => setEdit(null)} onSaved={(id) => { setEdit(null); state.reload(); if (id) navigate('/pelanggan/' + id) }} />}
    </>
  )
}

export function PelangganForm({ p, onClose, onSaved }: { p: Partial<Pel>; onClose: () => void; onSaved: (id?: string) => void }) {
  const opts = useAsync(async () => ({
    areas: await q<any[]>(supabase.from('areas').select('id,nama').order('nama')),
    gol: await q<any[]>(supabase.from('golongan').select('id,kode,nama').eq('aktif', true).order('kode')),
  }), [])
  const [f, setF] = useState({
    no_pelanggan: p.no_pelanggan ?? '', nama: p.nama ?? '', alamat: p.alamat ?? '', no_hp: p.no_hp ?? '',
    area_id: p.area_id ?? '', golongan_id: p.golongan_id ?? '', no_seri_meter: p.no_seri_meter ?? '',
    meter_awal: String(p.meter_awal ?? 0), tgl_pasang: p.tgl_pasang ?? '', status: p.status ?? 'aktif', catatan: p.catatan ?? '',
  })
  const [busy, setBusy] = useState(false)
  const set = (k: keyof typeof f, v: string) => setF({ ...f, [k]: v })
  const o = opts.data
  if (o && !f.area_id && o.areas.length === 1) f.area_id = o.areas[0].id
  if (o && !f.golongan_id && o.gol.length === 1) f.golongan_id = o.gol[0].id

  async function save() {
    if (!f.nama.trim() || !f.area_id || !f.golongan_id) return toast('Nama, area, dan golongan wajib diisi', 'err')
    setBusy(true)
    try {
      const row = {
        nama: f.nama.trim(), alamat: f.alamat.trim() || null, no_hp: f.no_hp.trim() || null, area_id: f.area_id,
        golongan_id: f.golongan_id, no_seri_meter: f.no_seri_meter.trim() || null, meter_awal: Number(f.meter_awal || 0),
        tgl_pasang: f.tgl_pasang || null, status: f.status, catatan: f.catatan.trim() || null,
        ...(f.no_pelanggan.trim() ? { no_pelanggan: f.no_pelanggan.trim() } : p.id ? {} : { no_pelanggan: '' }),
      }
      if (p.id) { await q(supabase.from('pelanggan').update(row).eq('id', p.id)); toast('Data pelanggan diperbarui'); onSaved() }
      else { const d = await q<any>(supabase.from('pelanggan').insert(row).select('id,no_pelanggan').single()); toast(`Pelanggan ${d.no_pelanggan} ditambahkan`); onSaved(d.id) }
    } catch (e) { toastErr(e) } finally { setBusy(false) }
  }

  return (
    <Modal open title={p.id ? 'Edit Pelanggan' : 'Tambah Pelanggan'} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" disabled={busy} onClick={save}>Simpan</button></>}>
      {!o ? <Spinner /> : (
        <>
          <Field label="No. pelanggan" hint={p.id ? undefined : 'Kosongkan untuk dibuat otomatis'}><input value={f.no_pelanggan} onChange={(e) => set('no_pelanggan', e.target.value)} /></Field>
          <Field label="Nama"><input value={f.nama} onChange={(e) => set('nama', e.target.value)} /></Field>
          <Field label="Alamat / RT"><input value={f.alamat} onChange={(e) => set('alamat', e.target.value)} /></Field>
          <Field label="No. HP / WhatsApp"><input inputMode="tel" value={f.no_hp} onChange={(e) => set('no_hp', e.target.value)} /></Field>
          <div className="grid2">
            <Field label="Area"><select value={f.area_id} onChange={(e) => set('area_id', e.target.value)}><option value="">— pilih —</option>{o.areas.map((a) => <option key={a.id} value={a.id}>{a.nama}</option>)}</select></Field>
            <Field label="Golongan"><select value={f.golongan_id} onChange={(e) => set('golongan_id', e.target.value)}><option value="">— pilih —</option>{o.gol.map((g) => <option key={g.id} value={g.id}>{g.kode} · {g.nama}</option>)}</select></Field>
          </div>
          <div className="grid2">
            <Field label="No. seri meter"><input value={f.no_seri_meter} onChange={(e) => set('no_seri_meter', e.target.value)} /></Field>
            <Field label="Angka meter awal" hint="Angka saat pemasangan / mulai pakai aplikasi"><input inputMode="decimal" value={f.meter_awal} onChange={(e) => set('meter_awal', e.target.value.replace(',', '.'))} /></Field>
          </div>
          <div className="grid2">
            <Field label="Tanggal pasang"><input type="date" value={f.tgl_pasang} onChange={(e) => set('tgl_pasang', e.target.value)} /></Field>
            <Field label="Status"><select value={f.status} onChange={(e) => set('status', e.target.value)}><option value="aktif">Aktif</option><option value="nonaktif">Nonaktif</option><option value="putus">Putus</option></select></Field>
          </div>
          <Field label="Catatan"><textarea value={f.catatan} onChange={(e) => set('catatan', e.target.value)} /></Field>
        </>
      )}
    </Modal>
  )
}

export function PelangganDetail({ params }: { params: Record<string, string> }) {
  const { hasAny, hasRole, settings, org } = useAuth()
  const id = params.id
  const state = useAsync(async () => {
    const [p, tagihan, catat] = await Promise.all([
      q<Pel>(supabase.from('v_pelanggan').select('*').eq('id', id).single()),
      q<any[]>(supabase.from('v_tagihan').select('*').eq('pelanggan_id', id).neq('status', 'batal').order('tahun', { ascending: false }).order('bulan', { ascending: false }).limit(36)),
      q<any[]>(supabase.from('v_catat_meter').select('*').eq('pelanggan_id', id).order('tahun', { ascending: false }).order('bulan', { ascending: false }).limit(24)),
    ])
    return { p, tagihan, catat }
  }, [id])
  const [edit, setEdit] = useState(false)
  const [biaya, setBiaya] = useState(false)

  async function kirimWa(p: Pel, belum: any[]) {
    try {
      const terbuka = await rpc<any[]>('tagihan_terbuka', { p_pelanggan: p.id })
      const text = pesanTagihan(settings?.template_wa ?? '', { nama: p.nama, no_pelanggan: p.no_pelanggan, organisasi: org?.nama ?? '', tagihan: terbuka.length ? terbuka : belum })
      window.open(waLink(p.no_hp, text), '_blank')
    } catch (e) { toastErr(e) }
  }

  return (
    <>
      <PageBar title="Detail Pelanggan" backTo="/pelanggan" />
      <div className="content">
        <Loadable state={state}>{({ p, tagihan, catat }) => {
          const belum = tagihan.filter((t) => t.status === 'belum_lunas')
          const totalBelum = belum.reduce((s, t) => s + Number(t.sisa), 0)
          const grafik = [...catat].reverse().slice(-12).map((c) => ({ label: periodeLabel(c.tahun, c.bulan, true), value: Number(c.pemakaian) }))
          return (
            <>
              <div className="card">
                <div className="row top">
                  <div className="avatar">{p.golongan_kode}</div>
                  <div className="grow">
                    <div className="card-title">{p.nama}</div>
                    <div className="muted small">{p.no_pelanggan} · {p.golongan_nama} · {p.area_nama}</div>
                    <div className="small">{p.alamat}</div>
                    <div className="small"><Icon name="phone" size={14} /> {tampilHp(p.no_hp)}</div>
                    {p.no_seri_meter && <div className="small muted">Meter: {p.no_seri_meter}</div>}
                    {p.catatan && <div className="small muted">{p.catatan}</div>}
                  </div>
                  <StatusPill status={p.status} />
                </div>
                <div className="btn-row mt">
                  {hasAny(['administrator', 'kelola_pelanggan']) && <button className="btn sm" onClick={() => setEdit(true)}><Icon name="edit" size={16} /> Edit</button>}
                  {p.no_hp && <button className="btn sm green" onClick={() => kirimWa(p, belum)}><Icon name="wa" size={16} /> Kirim tagihan</button>}
                  {belum.length > 0 && hasAny(['administrator', 'keuangan', 'mitra_loket']) && <button className="btn sm primary" onClick={() => navigate('/loket/' + p.id)}><Icon name="store" size={16} /> Bayar</button>}
                  {belum.length > 0 && settings?.cetak_belum_lunas && <button className="btn sm" onClick={() => navigate('/cetak-tagihan/' + p.id)}><Icon name="printer" size={16} /> Cetak tagihan</button>}
                  {hasAny(['administrator', 'kelola_pelanggan', 'keuangan']) && <button className="btn sm" onClick={() => setBiaya(true)}><Icon name="plus" size={16} /> Biaya lain</button>}
                  <button className="btn sm" onClick={() => navigate('/pelanggan/kartu?id=' + p.id)}><Icon name="tag" size={16} /> Kartu QR</button>
                </div>
              </div>
              <div className="stats">
                <Stat label="Tagihan belum lunas" value={belum.length} tone={belum.length ? 'red' : undefined} />
                <Stat label="Total belum dibayar" value={rupiah(totalBelum)} tone={totalBelum ? 'red' : undefined} sub="belum termasuk denda" />
                <Stat label="Meter terakhir" value={catat[0] ? angka(catat[0].meter_akhir) : angka(p.meter_awal)} />
                <Stat label="Rata-rata pemakaian" value={`${angka(grafik.reduce((s, g) => s + g.value, 0) / Math.max(1, grafik.length), 1)} m³`} />
              </div>
              {grafik.length > 0 && <div className="card"><h3 style={{ marginTop: 0 }}>Pemakaian (m³)</h3><HBars data={grafik} format={(n) => angka(n)} /></div>}
              <h2>Riwayat tagihan</h2>
              <div className="table-wrap">
                <table className="tbl">
                  <thead><tr><th>Periode</th><th className="num">Meter</th><th className="num">m³</th><th className="num">Total</th><th className="num">Sisa</th><th>Jatuh tempo</th><th>Status</th>{hasRole('administrator') && <th />}</tr></thead>
                  <tbody>
                    {tagihan.map((t) => (
                      <tr key={t.id}>
                        <td>{labelTagihan(t, true)}</td>
                        <td className="num">{t.jenis === 'saldo_awal' ? '-' : <>{angka(t.rincian?.meter_awal)} → {angka(t.rincian?.meter_akhir)}</>}</td>
                        <td className="num">{t.jenis === 'saldo_awal' ? '-' : angka(t.pemakaian)}</td>
                        <td className="num">{rupiah(t.total)}</td>
                        <td className="num">{t.status === 'lunas' ? '-' : rupiah(t.sisa)}</td>
                        <td>{tanggal(t.jatuh_tempo)}</td>
                        <td><StatusPill status={t.status === 'belum_lunas' && Number(t.terbayar) > 0 ? 'sebagian' : t.status} /></td>
                        {hasRole('administrator') && <td>{t.jenis === 'saldo_awal' && Number(t.terbayar) === 0 && (
                          <button className="icon-btn" title="Hapus tunggakan lama" onClick={async () => {
                            if (!confirm('Hapus tunggakan lama ini?')) return
                            try { await rpc('hapus_tunggakan_awal', { p_tagihan: t.id }); toast('Tunggakan lama dihapus'); state.reload() } catch (e) { toastErr(e) }
                          }}><Icon name="trash" size={16} /></button>)}</td>}
                      </tr>
                    ))}
                    {tagihan.length === 0 && <tr><td colSpan={7} className="muted">Belum ada tagihan</td></tr>}
                  </tbody>
                </table>
              </div>
              {edit && <PelangganForm p={p} onClose={() => setEdit(false)} onSaved={() => { setEdit(false); state.reload() }} />}
              {biaya && <BiayaLainForm pel={p} onClose={() => setBiaya(false)} onSaved={() => { setBiaya(false); state.reload() }} />}
            </>
          )
        }}</Loadable>
      </div>
    </>
  )
}

function BiayaLainForm({ pel, onClose, onSaved }: { pel: Pel; onClose: () => void; onSaved: () => void }) {
  const opts = useAsync(async () => ({
    periode: await q<any[]>(supabase.from('periode').select('*').neq('status', 'ditutup').order('tahun', { ascending: false }).order('bulan', { ascending: false }).limit(6)),
    master: await q<any[]>(supabase.from('biaya_lain_master').select('*').order('nama')),
    ada: await q<any[]>(supabase.from('biaya_lain_pelanggan').select('*, periode:periode_id(tahun,bulan)').eq('pelanggan_id', pel.id).order('created_at', { ascending: false }).limit(10)),
  }), [pel.id])
  const [f, setF] = useState({ periode_id: '', nama: '', nominal: '' })
  async function save() {
    if (!f.periode_id || !f.nama || !f.nominal) return toast('Lengkapi periode, nama, dan nominal', 'err')
    try {
      await q(supabase.from('biaya_lain_pelanggan').insert({ pelanggan_id: pel.id, periode_id: f.periode_id, nama: f.nama, nominal: Number(f.nominal) }))
      toast('Biaya ditambahkan ke tagihan periode tersebut'); onSaved()
    } catch (e) { toastErr(e) }
  }
  async function hapus(id: string) { if (!confirm('Hapus biaya ini?')) return; try { await q(supabase.from('biaya_lain_pelanggan').delete().eq('id', id)); opts.reload() } catch (e) { toastErr(e) } }
  const o = opts.data
  return (
    <Modal open title={`Biaya lain — ${pel.nama}`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={save}>Tambah</button></>}>
      {!o ? <Spinner /> : (
        <>
          <Field label="Periode tagihan"><select value={f.periode_id} onChange={(e) => setF({ ...f, periode_id: e.target.value })}>
            <option value="">— pilih —</option>{o.periode.map((p) => <option key={p.id} value={p.id}>{periodeLabel(p.tahun, p.bulan)}</option>)}</select></Field>
          <Field label="Jenis biaya"><select value={f.nama} onChange={(e) => { const m = o.master.find((x) => x.nama === e.target.value); setF({ ...f, nama: e.target.value, nominal: m ? String(Number(m.nominal_default)) : f.nominal }) }}>
            <option value="">— pilih —</option>{o.master.map((m) => <option key={m.id} value={m.nama}>{m.nama}</option>)}</select></Field>
          <Field label="Nominal (Rp)"><input inputMode="numeric" value={f.nominal} onChange={(e) => setF({ ...f, nominal: e.target.value.replace(/\D/g, '') })} /></Field>
          <p className="small muted">Biaya ikut ditagihkan bersama tagihan air periode tersebut (setelah meter dicatat).</p>
          {o.ada.length > 0 && <><h3>Biaya tercatat</h3>{o.ada.map((b) => (
            <div key={b.id} className="row small" style={{ padding: '6px 0', borderBottom: '1px solid var(--line)' }}>
              <span className="grow">{b.nama} · {b.periode ? periodeLabel(b.periode.tahun, b.periode.bulan, true) : ''}</span><b>{rupiah(b.nominal)}</b>
              <button className="icon-btn" onClick={() => hapus(b.id)}><Icon name="trash" size={16} /></button>
            </div>))}</>}
        </>
      )}
    </Modal>
  )
}
