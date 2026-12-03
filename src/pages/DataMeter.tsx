import { useMemo, useState } from 'react'
import { Fab, Field, HBars, Loadable, Modal, MonthBars, PageBar, Spinner, Stat, StatusPill, Tabs, YearTabs, toast, toastErr } from '../components/ui'
import { Icon } from '../components/Icon'
import { useAsync } from '../lib/hooks'
import { supabase, q, rpc } from '../lib/supabase'
import { angka, BULAN, nowWita, periodeLabel, rupiah, tanggal } from '../lib/format'
import { navigate } from '../lib/router'
import { exportXlsx } from '../lib/xlsx'

export function DataMeter() {
  const state = useAsync(() => q<any[]>(supabase.from('v_rekap_periode').select('*').order('tahun', { ascending: false }).order('bulan', { ascending: false })), [])
  const tahunList = useMemo(() => {
    const m = new Map<number, number>()
    ;(state.data ?? []).forEach((p) => m.set(p.tahun, (m.get(p.tahun) ?? 0) + 1))
    return [...m.entries()].sort((a, b) => b[0] - a[0]).map(([tahun, badge]) => ({ tahun, badge }))
  }, [state.data])
  const [tahun, setTahun] = useState<number | null>(null)
  const th = tahun ?? tahunList[0]?.tahun
  const [baru, setBaru] = useState(false)
  const [tempo, setTempo] = useState<any>(null)
  const [induk, setInduk] = useState<any>(null)

  const list = (state.data ?? []).filter((p) => p.tahun === th)
  const bars = Array.from({ length: 12 }, (_, i) => {
    const p = list.find((x) => x.bulan === i + 1)
    return { bulan: i + 1, value: p ? Number(p.tercatat) : 0, target: p ? Number(p.pelanggan_aktif) : 0 }
  })

  async function aksi(p: any, jenis: 'terbit' | 'batal' | 'tutup' | 'buka' | 'hapus') {
    const pesan: Record<string, string> = {
      terbit: `Terbitkan tagihan ${periodeLabel(p.tahun, p.bulan)}? Tagihan dibuat untuk semua meter yang sudah dicatat, dan catatan baru otomatis langsung menjadi tagihan.`,
      batal: `Batalkan penerbitan ${periodeLabel(p.tahun, p.bulan)}? Tagihan yang belum dibayar dihapus (data catat meter tetap). Pakai ini bila ingin menghitung ulang dengan tarif/setting baru.`,
      tutup: `Tutup periode ${periodeLabel(p.tahun, p.bulan)}? Catat meter tidak bisa diubah lagi.`,
      buka: `Buka kembali periode ${periodeLabel(p.tahun, p.bulan)}?`,
      hapus: `HAPUS periode ${periodeLabel(p.tahun, p.bulan)} beserta semua catatan meternya? Tidak bisa dibatalkan.`,
    }
    if (!confirm(pesan[jenis])) return
    try {
      if (jenis === 'terbit') { const n = await rpc<number>('terbitkan_tagihan', { p_periode: p.id }); toast(`${n} tagihan diterbitkan`) }
      if (jenis === 'batal') { await rpc('batalkan_terbit', { p_periode: p.id }); toast('Penerbitan dibatalkan (status Draft)') }
      if (jenis === 'tutup' || jenis === 'buka') { await rpc('tutup_periode', { p_periode: p.id, p_tutup: jenis === 'tutup' }); toast('Status periode diubah') }
      if (jenis === 'hapus') { await rpc('hapus_periode', { p_periode: p.id }); toast('Periode dihapus') }
      state.reload()
    } catch (e) { toastErr(e) }
  }

  return (
    <>
      <PageBar title="Data Meter" subtitle="Kontrol catat meter & penerbitan tagihan" />
      <div className="content">
        <YearTabs items={tahunList} value={th} onChange={setTahun} />
        {list.length > 0 && <MonthBars data={bars} />}
        <Loadable state={state} empty={(d) => d.length === 0}>{() => list.map((p) => (
          <div key={p.id} className="card">
            <div className="row top">
              <Icon name="calendar" size={40} className="blue" />
              <div className="grow">
                <div className="card-title">{BULAN[p.bulan - 1]}</div>
                <div className="muted">{p.tahun}</div>
              </div>
              <div className="right">
                <div className="small muted">Tempo</div>
                <button className="btn ghost sm" style={{ padding: 0, minHeight: 0, color: 'var(--text)' }} onClick={() => setTempo(p)}>
                  {tanggal(p.jatuh_tempo)} <Icon name="edit" size={16} />
                </button>
              </div>
            </div>
            <div className="row between mt">
              <div className="kv" style={{ marginTop: 0, gridTemplateColumns: 'auto auto auto', gap: 16 }}>
                <div><span>Progres</span><span>{p.tercatat}/{p.pelanggan_aktif}</span></div>
                <div><span>M³</span><span>{angka(p.total_m3)}</span></div>
                <div><span>Lunas</span><span>{p.jumlah_lunas}</span></div>
              </div>
              <div className="right"><div className="small muted">Tagihan</div><b className="blue" style={{ fontSize: 18 }}>{rupiah(p.total_tagihan)}</b></div>
            </div>
            {Number(p.total_tagihan) > 0 && <div className="tiny red">Belum termasuk denda dan fee loket</div>}
            {p.jumlah_saldo_awal > 0 && <div className="tiny muted">+ {p.jumlah_saldo_awal} tunggakan lama dari aplikasi sebelumnya (tidak termasuk total di atas)</div>}
            {p.perlu_konfirmasi > 0 && <button className="btn ghost sm" style={{ padding: 0, color: '#b86a00' }} onClick={() => navigate('/admin/konfirmasi')}><Icon name="alert" size={14} /> {p.perlu_konfirmasi} perlu konfirmasi</button>}
            <div className="row between mt">
              <div><div className="small muted">Status Tagihan</div><StatusPill status={p.status} /></div>
              <div className="btn-row" style={{ justifyContent: 'flex-end' }}>
                {p.status === 'draft' && <button className="btn green sm" onClick={() => aksi(p, 'terbit')}><Icon name="send" size={16} /> Terbitkan</button>}
                {p.status === 'publish' && <button className="btn sm" onClick={() => aksi(p, 'tutup')}><Icon name="lock" size={16} /> Tutup</button>}
                {p.status === 'ditutup' && <button className="btn sm" onClick={() => aksi(p, 'buka')}>Buka</button>}
              </div>
            </div>
            <div className="btn-row mt">
              <button className="btn sm" onClick={() => navigate('/admin/data-meter/' + p.id)}><Icon name="list" size={16} /> Detail & Grafik</button>
              <button className="btn sm" onClick={() => navigate('/catat/' + p.id)}><Icon name="gauge" size={16} /> Catat</button>
              <button className="btn sm" onClick={() => setInduk(p)}><Icon name="gauge" size={16} /> Meter induk</button>
              {p.status === 'publish' && <button className="btn sm" onClick={() => aksi(p, 'batal')}>Batalkan terbit</button>}
              {p.jumlah_lunas === 0 && <button className="icon-btn" style={{ color: 'var(--red)' }} onClick={() => aksi(p, 'hapus')} aria-label="Hapus"><Icon name="trash" /></button>}
            </div>
          </div>
        ))}</Loadable>
      </div>
      <Fab onClick={() => setBaru(true)} />
      {baru && <BuatPeriode ada={state.data ?? []} onClose={() => setBaru(false)} onSaved={() => { setBaru(false); state.reload() }} />}
      {induk && <MeterInduk p={induk} semua={state.data ?? []} onClose={() => setInduk(null)} />}
      {tempo && <UbahTempo p={tempo} onClose={() => setTempo(null)} onSaved={() => { setTempo(null); state.reload() }} />}
    </>
  )
}

function BuatPeriode({ ada, onClose, onSaved }: { ada: any[]; onClose: () => void; onSaved: () => void }) {
  const terakhir = ada[0]
  const now = nowWita()
  const def = terakhir ? (terakhir.bulan === 12 ? { tahun: terakhir.tahun + 1, bulan: 1 } : { tahun: terakhir.tahun, bulan: terakhir.bulan + 1 }) : now
  const [tahun, setTahun] = useState(def.tahun)
  const [bulan, setBulan] = useState(def.bulan)
  const [status, setStatus] = useState('publish')
  async function save() {
    try { await rpc('buat_periode', { p_tahun: tahun, p_bulan: bulan, p_status: status }); toast(`Periode ${periodeLabel(tahun, bulan)} dibuat`); onSaved() } catch (e) { toastErr(e) }
  }
  return (
    <Modal open title="Buat periode catat meter" onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={save}>Buat</button></>}>
      <div className="grid2">
        <Field label="Bulan"><select value={bulan} onChange={(e) => setBulan(Number(e.target.value))}>{BULAN.map((b, i) => <option key={b} value={i + 1}>{b}</option>)}</select></Field>
        <Field label="Tahun"><input inputMode="numeric" value={tahun} onChange={(e) => setTahun(Number(e.target.value.replace(/\D/g, '')))} /></Field>
      </div>
      <Field label="Status tagihan" hint={status === 'publish' ? 'Setiap meter yang dicatat langsung menjadi tagihan.' : 'Tagihan baru dibuat setelah Anda menekan Terbitkan.'}>
        <select value={status} onChange={(e) => setStatus(e.target.value)}><option value="publish">Publish (langsung terbit)</option><option value="draft">Draft (terbitkan nanti)</option></select>
      </Field>
      <p className="small muted">Jatuh tempo dihitung otomatis dari Setting dan bisa diubah sesudahnya.</p>
    </Modal>
  )
}

function MeterInduk({ p, semua, onClose }: { p: any; semua: any[]; onClose: () => void }) {
  const [awal, setAwal] = useState('')
  const [akhir, setAkhir] = useState('')
  const [catatan, setCatatan] = useState('')
  const st = useAsync(async () => {
    const ada = await q<any>(supabase.from('meter_induk').select('*').eq('periode_id', p.id).maybeSingle())
    if (ada) { setAwal(String(Number(ada.angka_awal))); setAkhir(String(Number(ada.angka_akhir))); setCatatan(ada.catatan ?? '') }
    else {
      // angka awal = angka akhir meter induk periode sebelumnya
      const sebelum = semua.filter((x) => x.tahun * 12 + x.bulan < p.tahun * 12 + p.bulan).map((x) => x.id)
      if (sebelum.length) {
        const prev = await q<any[]>(supabase.from('meter_induk').select('periode_id,angka_akhir').in('periode_id', sebelum))
        const urut = semua.filter((x) => prev.some((m) => m.periode_id === x.id))
        const terakhir = urut[0] && prev.find((m) => m.periode_id === urut[0].id)
        if (terakhir) setAwal(String(Number(terakhir.angka_akhir)))
      }
    }
    return ada
  }, [p.id])
  const vol = Number(akhir || 0) - Number(awal || 0)
  async function save() {
    if (awal === '' || akhir === '' || vol < 0) return toast('Isi angka awal & akhir (akhir ≥ awal)', 'err')
    try {
      await q(supabase.from('meter_induk').upsert({ periode_id: p.id, angka_awal: Number(awal), angka_akhir: Number(akhir), catatan: catatan || null, updated_at: new Date().toISOString() }, { onConflict: 'periode_id' }))
      toast('Meter induk disimpan'); onClose()
    } catch (e) { toastErr(e) }
  }
  return (
    <Modal open title={`Meter induk ${periodeLabel(p.tahun, p.bulan)}`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={save}>Simpan</button></>}>
      {st.loading ? <Spinner /> : (
        <>
          <p className="small muted">Angka meter di sumber/reservoir (air yang keluar ke jaringan). Dipakai untuk laporan kehilangan air (bocor, sambungan liar, meter rusak).</p>
          <div className="grid2">
            <Field label="Angka awal"><input inputMode="decimal" value={awal} onChange={(e) => setAwal(e.target.value.replace(',', '.'))} /></Field>
            <Field label="Angka akhir"><input inputMode="decimal" value={akhir} onChange={(e) => setAkhir(e.target.value.replace(',', '.'))} /></Field>
          </div>
          <div className="card" style={{ background: '#f2f8fd' }}>
            <div className="row between"><span>Air keluar (produksi)</span><b>{angka(vol)} m³</b></div>
            <div className="row between small"><span className="muted">Terjual (tercatat {p.tercatat} pelanggan)</span><span>{angka(p.total_m3)} m³</span></div>
            {vol > 0 && <div className="row between small"><span className="muted">Kehilangan</span><b className={vol - Number(p.total_m3) > vol * 0.2 ? 'red' : ''}>{angka(vol - Number(p.total_m3))} m³ ({angka(((vol - Number(p.total_m3)) / vol) * 100, 1)}%)</b></div>}
          </div>
          <Field label="Catatan"><input value={catatan} onChange={(e) => setCatatan(e.target.value)} /></Field>
        </>
      )}
    </Modal>
  )
}

function UbahTempo({ p, onClose, onSaved }: { p: any; onClose: () => void; onSaved: () => void }) {
  const [tgl, setTgl] = useState(p.jatuh_tempo)
  async function save() {
    try { await rpc('ubah_jatuh_tempo', { p_periode: p.id, p_tanggal: tgl }); toast('Jatuh tempo diubah'); onSaved() } catch (e) { toastErr(e) }
  }
  return (
    <Modal open title={`Jatuh tempo ${periodeLabel(p.tahun, p.bulan)}`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={save}>Simpan</button></>}>
      <Field label="Tanggal jatuh tempo" hint="Ikut mengubah tagihan periode ini yang belum lunas."><input type="date" value={tgl} onChange={(e) => setTgl(e.target.value)} /></Field>
    </Modal>
  )
}

export function DataMeterDetail({ params }: { params: Record<string, string> }) {
  const state = useAsync(async () => {
    const [p, catat, tagihan] = await Promise.all([
      q<any>(supabase.from('v_rekap_periode').select('*').eq('id', params.id).single()),
      q<any[]>(supabase.from('v_catat_meter').select('*').eq('periode_id', params.id).order('no_pelanggan')),
      q<any[]>(supabase.from('tagihan').select('pelanggan_id,total,status,terbayar').eq('periode_id', params.id).eq('jenis', 'air')),
    ])
    return { p, catat, tagihan: new Map(tagihan.map((t) => [t.pelanggan_id, t])) }
  }, [params.id])
  const [tab, setTab] = useState<'tabel' | 'grafik'>('tabel')
  if (!state.data) return <><PageBar title="Detail periode" backTo="/admin/data-meter" />{state.loading ? <Spinner /> : null}</>
  const { p, catat, tagihan } = state.data

  function exportFile() {
    exportXlsx(`catat-meter-${p.tahun}-${String(p.bulan).padStart(2, '0')}`, [{
      name: periodeLabel(p.tahun, p.bulan), rows: catat.map((c, i) => ({
        No: i + 1, 'No. Pelanggan': c.no_pelanggan, Nama: c.pelanggan_nama, Area: c.area_nama,
        'Meter Awal': Number(c.meter_awal), 'Meter Akhir': Number(c.meter_akhir), 'Pemakaian (m3)': Number(c.pemakaian),
        Status: c.status, Tagihan: Number(tagihan.get(c.pelanggan_id)?.total ?? 0), 'Status Bayar': tagihan.get(c.pelanggan_id)?.status ?? '-',
        Petugas: c.petugas_nama, Waktu: c.dicatat_at, Catatan: c.catatan ?? '',
      })),
    }])
  }

  const dist = [...catat].sort((a, b) => Number(b.pemakaian) - Number(a.pemakaian))
  const buckets = [[0, 0], [0.001, 5], [5.001, 10], [10.001, 20], [20.001, 30], [30.001, Infinity]].map(([a, b]) => ({
    label: b === 0 ? '0 m³' : b === Infinity ? `> ${a - 0.001} m³` : `${Math.floor(a)}–${b} m³`,
    value: catat.filter((c) => Number(c.pemakaian) >= a && Number(c.pemakaian) <= b).length,
  }))
  return (
    <>
      <PageBar title={`Detail ${periodeLabel(p.tahun, p.bulan)}`} backTo="/admin/data-meter"
        right={<button className="icon-btn light" onClick={exportFile} title="Export Excel"><Icon name="download" /></button>} />
      <div className="content">
        <div className="stats">
          <Stat label="Tercatat" value={`${p.tercatat}/${p.pelanggan_aktif}`} />
          <Stat label="Total pemakaian" value={`${angka(p.total_m3)} m³`} />
          <Stat label="Total tagihan" value={rupiah(p.total_tagihan)} />
          <Stat label="Sudah lunas" value={`${p.jumlah_lunas}`} sub={rupiah(p.total_lunas)} tone="green" />
        </div>
        <Tabs value={tab} onChange={setTab} items={[{ key: 'tabel', label: 'Tabel' }, { key: 'grafik', label: 'Grafik' }]} />
        {tab === 'grafik' ? (
          <>
            <div className="card"><h3 style={{ marginTop: 0 }}>Sebaran pemakaian (jumlah pelanggan)</h3><HBars data={buckets} /></div>
            <div className="card"><h3 style={{ marginTop: 0 }}>Pemakaian tertinggi</h3><HBars data={dist.slice(0, 15).map((c) => ({ label: c.pelanggan_nama, value: Number(c.pemakaian) }))} format={(n) => angka(n) + ' m³'} /></div>
          </>
        ) : (
          <div className="table-wrap">
            <table className="tbl">
              <thead><tr><th>No.</th><th>Nama</th><th className="num">Awal</th><th className="num">Akhir</th><th className="num">m³</th><th>Status</th><th className="num">Tagihan</th><th>Bayar</th><th>Petugas</th></tr></thead>
              <tbody>{catat.map((c) => {
                const t = tagihan.get(c.pelanggan_id)
                return (
                  <tr key={c.id} className="click" onClick={() => navigate('/pelanggan/' + c.pelanggan_id)}>
                    <td>{c.no_pelanggan}</td><td>{c.pelanggan_nama}</td>
                    <td className="num">{angka(c.meter_awal)}</td><td className="num">{angka(c.meter_akhir)}</td><td className="num">{angka(c.pemakaian)}</td>
                    <td><StatusPill status={c.status} /></td>
                    <td className="num">{t ? rupiah(t.total) : '-'}</td><td>{t ? <StatusPill status={t.status === 'belum_lunas' && Number(t.terbayar) > 0 ? 'sebagian' : t.status} /> : '-'}</td>
                    <td className="small">{c.petugas_nama}</td>
                  </tr>
                )
              })}</tbody>
              <tfoot><tr><td colSpan={4}>Total</td><td className="num">{angka(p.total_m3)}</td><td /><td className="num">{rupiah(p.total_tagihan)}</td><td colSpan={2} /></tr></tfoot>
            </table>
          </div>
        )}
      </div>
    </>
  )
}
