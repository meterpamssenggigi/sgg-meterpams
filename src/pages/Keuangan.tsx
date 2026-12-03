import { useMemo, useState } from 'react'
import { AppHeader, Empty, Field, Loadable, MenuGrid, Modal, MonthBars, PageBar, Stat, YearTabs, toast, toastErr } from '../components/ui'
import { Icon } from '../components/Icon'
import { useAsync } from '../lib/hooks'
import { supabase, q, uploadFile, signedUrl } from '../lib/supabase'
import { BULAN, BULAN_PENDEK, nowWita, periodeLabel, rupiah, tanggal, tanggalJam, todayWita } from '../lib/format'
import { navigate } from '../lib/router'
import { useAuth } from '../lib/auth'
import { exportXlsx } from '../lib/xlsx'
import { compressImage } from '../lib/image'

export function KeuanganMenu() {
  const { hasAny } = useAuth()
  return (
    <>
      <AppHeader />
      <div className="sheet content">
        <div className="row" style={{ paddingTop: 14 }}>
          <button className="icon-btn" onClick={() => navigate('/')}><Icon name="back" /></button>
          <div className="menu-title" style={{ margin: 0 }}>Keuangan</div>
        </div>
        <div className="gap" />
        <MenuGrid items={[
          { label: 'Loket', icon: 'store', color: '#0a84e0', to: '/loket', show: hasAny(['administrator', 'keuangan', 'mitra_loket']) },
          { label: 'Pembayaran', icon: 'grid', color: '#673ab7', to: '/keuangan/pembayaran' },
          { label: 'Setoran Petugas', icon: 'shuffle', color: '#0b2740', to: '/keuangan/setoran' },
          { label: 'Laporan Kas', icon: 'chart', color: '#ff9800', to: '/keuangan/kas', show: hasAny(['administrator', 'keuangan', 'laporan']) },
        ]} />
      </div>
    </>
  )
}

export function Pembayaran() {
  const state = useAsync(() => q<any[]>(supabase.from('v_rekap_pembayaran_bulanan').select('*').order('tahun', { ascending: false }).order('bulan', { ascending: false })), [])
  const years = useMemo(() => {
    const m = new Map<number, { n: number; t: number }>()
    ;(state.data ?? []).forEach((r) => { const x = m.get(r.tahun) ?? { n: 0, t: 0 }; x.n += Number(r.jumlah); x.t += Number(r.total); m.set(r.tahun, x) })
    if (!m.size) m.set(nowWita().tahun, { n: 0, t: 0 })
    return [...m.entries()].sort((a, b) => b[0] - a[0]).map(([tahun, v]) => ({ tahun, badge: v.n, sub: rupiah(v.t) }))
  }, [state.data])
  const [tahun, setTahun] = useState<number | null>(null)
  const th = tahun ?? years[0]?.tahun
  const rows = (state.data ?? []).filter((r) => r.tahun === th)
  const bars = Array.from({ length: 12 }, (_, i) => ({ bulan: i + 1, value: Number(rows.find((r) => r.bulan === i + 1)?.total ?? 0) }))

  return (
    <>
      <PageBar title="Pembayaran" />
      <div className="content">
        <YearTabs items={years} value={th} onChange={setTahun} />
        <MonthBars data={bars.map((b) => ({ ...b, target: b.value }))} />
        <Loadable state={state}>{() => rows.length === 0 ? <Empty text="Belum ada pembayaran tahun ini" icon="cash" /> : rows.map((r, i) => (
          <button key={r.bulan} className={`list-item ${i === 0 ? 'active' : ''}`} onClick={() => navigate(`/keuangan/pembayaran/${r.tahun}/${r.bulan}`)}>
            <div className={`num-badge ${i === 0 ? 'navy' : 'soft'}`} style={{ borderRadius: 22 }}>{String(r.bulan).padStart(2, '0')}</div>
            <div className="grow"><b>{BULAN_PENDEK[r.bulan - 1]} {r.tahun}</b> <span className="muted">({r.jumlah})</span></div>
            <b>{rupiah(r.total)}</b><Icon name="chevron" />
          </button>
        ))}</Loadable>
      </div>
    </>
  )
}

export function PembayaranBulan({ params }: { params: Record<string, string> }) {
  const tahun = Number(params.tahun), bulan = Number(params.bulan)
  const state = useAsync(() => q<any[]>(supabase.from('v_pembayaran').select('*').eq('tahun', tahun).eq('bulan', bulan).order('dibayar_at', { ascending: false })), [tahun, bulan])
  const [batal, setBatal] = useState(false)
  const list = (state.data ?? []).filter((b) => batal || !b.batal)
  const sah = (state.data ?? []).filter((b) => !b.batal)
  const sum = (k: string) => sah.reduce((s, b) => s + Number(b[k]), 0)

  function exportFile() {
    exportXlsx(`pembayaran-${tahun}-${String(bulan).padStart(2, '0')}`, [{
      name: periodeLabel(tahun, bulan), rows: list.map((b) => ({
        'No. Struk': b.no_struk, Waktu: tanggalJam(b.dibayar_at), 'No. Pelanggan': b.no_pelanggan, Nama: b.pelanggan_nama,
        'Periode Dibayar': b.periode_dibayar, Tagihan: Number(b.total_tagihan), Denda: Number(b.denda), 'Fee Loket': Number(b.fee_loket),
        Total: Number(b.total_bayar), Metode: b.metode, Petugas: b.petugas_nama, Status: b.batal ? 'BATAL' : 'OK',
      })),
    }])
  }

  return (
    <>
      <PageBar title={`Pembayaran ${periodeLabel(tahun, bulan)}`} subtitle={`${sah.length} transaksi`}
        right={<button className="icon-btn light" onClick={exportFile} title="Export Excel"><Icon name="download" /></button>} />
      <div className="content">
        <div className="stats">
          <Stat label="Total diterima" value={rupiah(sum('total_bayar'))} tone="green" />
          <Stat label="Tagihan" value={rupiah(sum('total_tagihan'))} />
          <Stat label="Denda" value={rupiah(sum('denda'))} />
          <Stat label="Fee loket" value={rupiah(sum('fee_loket'))} />
        </div>
        <label className="check small"><input type="checkbox" checked={batal} onChange={(e) => setBatal(e.target.checked)} /> Tampilkan yang dibatalkan</label>
        <Loadable state={state}>{() => (
          <div className="table-wrap">
            <table className="tbl">
              <thead><tr><th>Waktu</th><th>No. Struk</th><th>Pelanggan</th><th>Periode</th><th className="num">Denda</th><th className="num">Total</th><th>Metode</th><th>Petugas</th></tr></thead>
              <tbody>{list.map((b) => (
                <tr key={b.id} className="click" onClick={() => navigate('/struk/' + b.id)} style={b.batal ? { opacity: 0.5, textDecoration: 'line-through' } : undefined}>
                  <td>{tanggalJam(b.dibayar_at)}</td><td>{b.no_struk}</td><td>{b.pelanggan_nama}</td><td>{b.periode_dibayar}</td>
                  <td className="num">{rupiah(b.denda)}</td><td className="num">{rupiah(b.total_bayar)}</td><td>{b.metode}</td><td>{b.petugas_nama}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}</Loadable>
      </div>
    </>
  )
}

const KATEGORI_KELUAR = ['Listrik pompa', 'Perbaikan pipa/jaringan', 'Pembelian meter', 'Honor petugas', 'ATK & cetak', 'Operasional', 'Lainnya']
const KATEGORI_MASUK = ['Sumbangan / hibah', 'Pasang baru', 'Lainnya']

export function Kas() {
  const { hasAny, org } = useAuth()
  const now = nowWita()
  const [tahun, setTahun] = useState(now.tahun)
  const [bulan, setBulan] = useState(now.bulan)
  const awal = `${tahun}-${String(bulan).padStart(2, '0')}-01`
  const akhir = new Date(Date.UTC(tahun, bulan, 0)).toISOString().slice(0, 10)
  const state = useAsync(async () => {
    const [rows, sebelum] = await Promise.all([
      q<any[]>(supabase.from('v_kas').select('*').gte('tanggal', awal).lte('tanggal', akhir).order('tanggal').order('created_at')),
      q<any[]>(supabase.from('v_kas').select('jenis,nominal').lt('tanggal', awal)),
    ])
    const saldoAwal = sebelum.reduce((s, r) => s + (r.jenis === 'masuk' ? 1 : -1) * Number(r.nominal), 0)
    return { rows, saldoAwal }
  }, [awal, akhir])
  const [tambah, setTambah] = useState(false)
  const boleh = hasAny(['administrator', 'keuangan'])

  const d = state.data
  const masuk = (d?.rows ?? []).filter((r) => r.jenis === 'masuk').reduce((s, r) => s + Number(r.nominal), 0)
  const keluar = (d?.rows ?? []).filter((r) => r.jenis === 'keluar').reduce((s, r) => s + Number(r.nominal), 0)
  const saldoAkhir = (d?.saldoAwal ?? 0) + masuk - keluar

  // ringkas pembayaran air per hari agar tabel tidak terlalu panjang
  const tampil = useMemo(() => {
    if (!d) return []
    const out: any[] = []
    const harian = new Map<string, any>()
    for (const r of d.rows) {
      if (r.otomatis) {
        const h = harian.get(r.tanggal)
        if (h) { h.nominal += Number(r.nominal); h.n++ } else { const x = { ...r, nominal: Number(r.nominal), n: 1, id: 'auto-' + r.tanggal }; harian.set(r.tanggal, x); out.push(x) }
      } else out.push({ ...r, nominal: Number(r.nominal) })
    }
    let saldo = d.saldoAwal
    return out.map((r) => { saldo += (r.jenis === 'masuk' ? 1 : -1) * r.nominal; return { ...r, saldo, uraian: r.otomatis ? `${r.n} pembayaran pelanggan` : r.uraian } })
  }, [d])

  async function hapus(r: any) {
    if (!confirm(`Hapus "${r.kategori}" ${rupiah(r.nominal)}?`)) return
    try { await q(supabase.from('kas').delete().eq('id', r.id)); state.reload() } catch (e) { toastErr(e) }
  }
  async function nota(path: string) { const u = await signedUrl('nota-kas', path); if (u) window.open(u, '_blank') }

  function exportFile() {
    exportXlsx(`kas-${tahun}-${String(bulan).padStart(2, '0')}`, [{
      name: 'Kas', rows: [
        { Tanggal: '', Jenis: '', Kategori: 'Saldo awal', Uraian: '', Masuk: '', Keluar: '', Saldo: d?.saldoAwal ?? 0 },
        ...(d?.rows ?? []).map((r) => ({ Tanggal: r.tanggal, Jenis: r.jenis, Kategori: r.kategori, Uraian: r.uraian ?? '', Masuk: r.jenis === 'masuk' ? Number(r.nominal) : '', Keluar: r.jenis === 'keluar' ? Number(r.nominal) : '', Saldo: '' })),
        { Tanggal: '', Jenis: '', Kategori: 'Saldo akhir', Uraian: '', Masuk: masuk, Keluar: keluar, Saldo: saldoAkhir },
      ],
    }])
  }

  return (
    <>
      <PageBar title="Laporan Kas" subtitle={periodeLabel(tahun, bulan)}
        right={<><button className="icon-btn light" onClick={exportFile} title="Excel"><Icon name="download" /></button><button className="icon-btn light" onClick={() => window.print()} title="Cetak / PDF"><Icon name="printer" /></button></>} />
      <div className="content">
        <div className="print-only"><h2>{org?.nama} — Laporan Kas {periodeLabel(tahun, bulan)}</h2></div>
        <div className="row no-print mb">
          <select className="input" value={bulan} onChange={(e) => setBulan(Number(e.target.value))}>{BULAN.map((b, i) => <option key={b} value={i + 1}>{b}</option>)}</select>
          <input className="input" style={{ width: 100 }} inputMode="numeric" value={tahun} onChange={(e) => setTahun(Number(e.target.value) || now.tahun)} />
        </div>
        <div className="stats">
          <Stat label="Saldo awal" value={rupiah(d?.saldoAwal)} />
          <Stat label="Pemasukan" value={rupiah(masuk)} tone="green" />
          <Stat label="Pengeluaran" value={rupiah(keluar)} tone="red" />
          <Stat label="Saldo akhir" value={rupiah(saldoAkhir)} />
        </div>
        <Loadable state={state}>{() => (
          <div className="table-wrap">
            <table className="tbl">
              <thead><tr><th>Tanggal</th><th>Kategori</th><th>Uraian</th><th className="num">Masuk</th><th className="num">Keluar</th><th className="num">Saldo</th><th className="no-print" /></tr></thead>
              <tbody>
                <tr><td colSpan={5}><i>Saldo awal</i></td><td className="num">{rupiah(d?.saldoAwal)}</td><td className="no-print" /></tr>
                {tampil.map((r) => (
                  <tr key={r.id}>
                    <td>{tanggal(r.tanggal)}</td><td>{r.kategori}</td><td style={{ whiteSpace: 'normal' }}>{r.uraian}</td>
                    <td className="num green">{r.jenis === 'masuk' ? rupiah(r.nominal) : ''}</td>
                    <td className="num red">{r.jenis === 'keluar' ? rupiah(r.nominal) : ''}</td>
                    <td className="num">{rupiah(r.saldo)}</td>
                    <td className="no-print">
                      {r.nota_path && <button className="icon-btn" onClick={() => nota(r.nota_path)} title="Nota"><Icon name="file" size={16} /></button>}
                      {!r.otomatis && boleh && <button className="icon-btn" onClick={() => hapus(r)}><Icon name="trash" size={16} /></button>}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr><td colSpan={3}>Jumlah</td><td className="num">{rupiah(masuk)}</td><td className="num">{rupiah(keluar)}</td><td className="num">{rupiah(saldoAkhir)}</td><td className="no-print" /></tr></tfoot>
            </table>
          </div>
        )}</Loadable>
        <div className="print-only" style={{ marginTop: 30 }}>
          <div className="row between"><div style={{ textAlign: 'center' }}>Ketua<br /><br /><br />{org?.ketua ?? '(..................)'}</div><div style={{ textAlign: 'center' }}>Bendahara<br /><br /><br />{org?.bendahara ?? '(..................)'}</div></div>
        </div>
      </div>
      {boleh && <button className="fab no-print" onClick={() => setTambah(true)}><Icon name="plus" size={28} /></button>}
      {tambah && <KasForm onClose={() => setTambah(false)} onSaved={() => { setTambah(false); state.reload() }} />}
    </>
  )
}

function KasForm({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ jenis: 'keluar', kategori: KATEGORI_KELUAR[0], uraian: '', nominal: '', tanggal: todayWita() })
  const [file, setFile] = useState<Blob | null>(null)
  const [busy, setBusy] = useState(false)
  async function save() {
    if (!f.nominal) return toast('Isi nominal', 'err')
    setBusy(true)
    try {
      let nota_path: string | null = null
      if (file) { nota_path = `${f.tanggal}/${Date.now()}.jpg`; await uploadFile('nota-kas', nota_path, file) }
      await q(supabase.from('kas').insert({ ...f, nominal: Number(f.nominal), uraian: f.uraian || null, nota_path }))
      toast('Tersimpan'); onSaved()
    } catch (e) { toastErr(e) } finally { setBusy(false) }
  }
  const kat = f.jenis === 'keluar' ? KATEGORI_KELUAR : KATEGORI_MASUK
  return (
    <Modal open title="Catat kas" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" disabled={busy} onClick={save}>Simpan</button></>}>
      <div className="chips">
        <button className={`chip ${f.jenis === 'keluar' ? 'active' : ''}`} onClick={() => setF({ ...f, jenis: 'keluar', kategori: KATEGORI_KELUAR[0] })}><span className="chip-dot" />Pengeluaran</button>
        <button className={`chip ${f.jenis === 'masuk' ? 'active' : ''}`} onClick={() => setF({ ...f, jenis: 'masuk', kategori: KATEGORI_MASUK[0] })}><span className="chip-dot" />Pemasukan lain</button>
      </div>
      <p className="small muted">Pembayaran tagihan air masuk ke kas otomatis — tidak perlu dicatat di sini.</p>
      <div className="grid2">
        <Field label="Tanggal"><input type="date" value={f.tanggal} onChange={(e) => setF({ ...f, tanggal: e.target.value })} /></Field>
        <Field label="Nominal (Rp)"><input inputMode="numeric" value={f.nominal} onChange={(e) => setF({ ...f, nominal: e.target.value.replace(/\D/g, '') })} /></Field>
      </div>
      <Field label="Kategori"><input list="kat-kas" value={f.kategori} onChange={(e) => setF({ ...f, kategori: e.target.value })} /><datalist id="kat-kas">{kat.map((k) => <option key={k} value={k} />)}</datalist></Field>
      <Field label="Uraian"><input value={f.uraian} onChange={(e) => setF({ ...f, uraian: e.target.value })} /></Field>
      <label className="btn"><Icon name="camera" size={16} /> {file ? 'Nota terpilih ✓' : 'Foto nota (opsional)'}<input type="file" accept="image/*" hidden onChange={async (e) => { const x = e.target.files?.[0]; if (x) setFile(await compressImage(x)) }} /></label>
    </Modal>
  )
}

export function Setoran() {
  const { hasAny, profile } = useAuth()
  const boleh = hasAny(['administrator', 'keuangan'])
  const state = useAsync(async () => ({
    rekap: await q<any[]>(supabase.from('v_setoran_petugas').select('*').order('nama')),
    riwayat: await q<any[]>(supabase.from('setoran').select('*, petugas:petugas_id(nama)').order('created_at', { ascending: false }).limit(30)),
  }), [])
  const [form, setForm] = useState<any>(null)
  async function save() {
    try {
      await q(supabase.from('setoran').insert({ petugas_id: form.petugas_id, nominal: Number(form.nominal), catatan: form.catatan || null, tanggal: form.tanggal }))
      toast('Setoran dicatat'); setForm(null); state.reload()
    } catch (e) { toastErr(e) }
  }
  return (
    <>
      <PageBar title="Setoran Petugas Loket" subtitle="Uang diterima vs disetor ke bendahara" />
      <div className="content">
        <Loadable state={state}>{(d) => (
          <>
            {d.rekap.length === 0 && <Empty text="Belum ada transaksi loket" icon="cash" />}
            {d.rekap.filter((r) => boleh || r.petugas_id === profile?.id).map((r) => {
              const sisa = Number(r.diterima) - Number(r.disetor)
              return (
                <div key={r.petugas_id} className="card">
                  <div className="row between"><b>{r.nama}</b>{boleh && sisa > 0 && <button className="btn sm primary" onClick={() => setForm({ petugas_id: r.petugas_id, nominal: String(sisa), tanggal: todayWita(), catatan: '' })}>Catat setoran</button>}</div>
                  <div className="kv">
                    <div><span>Diterima</span><span>{rupiah(r.diterima)}</span></div>
                    <div><span>Disetor</span><span>{rupiah(r.disetor)}</span></div>
                    <div><span>Belum disetor</span><span className={sisa > 0 ? 'red' : 'green'}>{rupiah(sisa)}</span></div>
                  </div>
                </div>
              )
            })}
            {d.riwayat.length > 0 && <h2>Riwayat setoran</h2>}
            {d.riwayat.map((s) => (
              <div key={s.id} className="card tight row between">
                <div><b>{s.petugas?.nama}</b><div className="small muted">{tanggal(s.tanggal)}{s.catatan ? ` · ${s.catatan}` : ''}</div></div><b>{rupiah(s.nominal)}</b>
              </div>
            ))}
          </>
        )}</Loadable>
      </div>
      {form && (
        <Modal open title="Catat setoran" onClose={() => setForm(null)} footer={<><button className="btn" onClick={() => setForm(null)}>Batal</button><button className="btn primary" onClick={save}>Simpan</button></>}>
          <div className="grid2">
            <Field label="Tanggal"><input type="date" value={form.tanggal} onChange={(e) => setForm({ ...form, tanggal: e.target.value })} /></Field>
            <Field label="Nominal (Rp)"><input inputMode="numeric" value={form.nominal} onChange={(e) => setForm({ ...form, nominal: e.target.value.replace(/\D/g, '') })} /></Field>
          </div>
          <Field label="Catatan"><input value={form.catatan} onChange={(e) => setForm({ ...form, catatan: e.target.value })} /></Field>
        </Modal>
      )}
    </>
  )
}

