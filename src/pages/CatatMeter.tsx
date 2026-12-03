import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Chip, Empty, ErrorBox, Field, Loadable, Modal, PageBar, SearchBox, Spinner, StatusPill, YearTabs, toast } from '../components/ui'
import { Icon } from '../components/Icon'
import { useAsync, useOnline } from '../lib/hooks'
import { supabase, q, errMsg, isNetworkError, signedUrl } from '../lib/supabase'
import { angka, periodeLabel, rupiah, tanggalJam } from '../lib/format'
import { navigate } from '../lib/router'
import { useAuth } from '../lib/auth'
import { antrean, kirimCatat, newId, sinkronAntrean, type AntreanCatat } from '../lib/offline'
import { compressImage } from '../lib/image'
import { cekAnomali, hitungPemakaian, hitungTagihan, type TarifLevel } from '../lib/tarif'

// ======================================================================
// Daftar periode (per tahun)
// ======================================================================
export function CatatPeriode() {
  const { profile, hasRole } = useAuth()
  const state = useAsync(() => q<any[]>(supabase.from('v_rekap_periode').select('*').order('tahun', { ascending: false }).order('bulan', { ascending: false })), [])
  const tahunList = useMemo(() => [...new Set((state.data ?? []).map((p) => p.tahun))].sort((a, b) => b - a), [state.data])
  const [tahun, setTahun] = useState<number | null>(null)
  const th = tahun ?? tahunList[0]
  const jumlahAntrean = useAntreanCount()

  return (
    <>
      <PageBar title="Catat Meter" subtitle={profile?.nama} backTo="/"
        right={<button className="icon-btn light" onClick={async () => { const r = await sinkronAntrean(); toast(`Sinkron: ${r.ok} terkirim${r.gagal ? `, ${r.gagal} gagal` : ''}`, r.gagal ? 'err' : 'ok'); state.reload() }} title="Sinkronkan"><Icon name="refresh" /></button>} />
      <div className="content">
        {jumlahAntrean > 0 && <div className="banner"><Icon name="wifiOff" className="ico" /><span className="grow">{jumlahAntrean} catatan menunggu dikirim (offline)</span></div>}
        <YearTabs items={tahunList.map((t) => ({ tahun: t }))} value={th} onChange={setTahun} />
        <Loadable state={state} empty={(d) => d.length === 0}>{(d) => d.filter((p) => p.tahun === th).map((p) => (
          <button key={p.id} className="list-item" onClick={() => navigate('/catat/' + p.id)}>
            <div className="num-badge">{String(p.bulan).padStart(2, '0')}</div>
            <div className="grow">
              <b>{periodeLabel(p.tahun, p.bulan).split(' ')[0]}</b>
              <div className="small muted">{p.tahun} {p.status !== 'publish' && <StatusPill status={p.status} />}</div>
            </div>
            <div className="right"><div className="tiny muted">Volume</div><b>{angka(p.total_m3)}</b></div>
            <div className="tagihan-box">
              <span className="prog-tag" style={{ background: p.tercatat >= p.pelanggan_aktif ? 'var(--green)' : 'var(--red)' }}>{p.tercatat}/{p.pelanggan_aktif}</span>
              <small>Tagihan</small><b>{rupiah(p.total_tagihan)}</b>
            </div>
          </button>
        ))}</Loadable>
        {state.data?.length === 0 && (
          <Empty text={hasRole('administrator') ? 'Belum ada periode. Buat periode di Admin → Data Meter.' : 'Belum ada periode. Minta admin membuat periode bulan ini.'} icon="calendar" />
        )}
      </div>
      <div className="foot-bar"><div><small>Petugas</small><b>{profile?.nama}</b></div><div className="right"><small>Antrean offline</small><b>{jumlahAntrean}</b></div></div>
    </>
  )
}

function useAntreanCount() {
  const [n, setN] = useState(0)
  useEffect(() => {
    const load = () => antrean.semua().then((a) => setN(a.length)).catch(() => {})
    load()
    window.addEventListener('antrean-berubah', load)
    return () => window.removeEventListener('antrean-berubah', load)
  }, [])
  return n
}

// ======================================================================
// Daftar pelanggan pada satu periode
// ======================================================================
interface Baris {
  pelanggan_id: string; no_pelanggan: string; nama: string; alamat: string | null; area_id: string; area_nama: string
  golongan_id: string; status_pelanggan: string; meter_lalu: number; rata3: number | null; catat_id: string | null
  meter_awal: number | null; meter_akhir: number | null; pemakaian: number | null; status: string | null; alasan_status: string | null
  foto_path: string | null; catatan: string | null; ganti_meter: boolean | null; meter_lama_akhir: number | null
  meter_baru_awal: number | null; petugas_nama: string | null; dicatat_at: string | null; boleh_catat: boolean
}

interface Tarif { levels: Record<string, TarifLevel[]>; min: Record<string, number>; bnaGol: Record<string, number>; bnaArea: Record<string, number> }

export function CatatList({ params }: { params: Record<string, string> }) {
  const pid = params.id
  const online = useOnline()
  const cacheKey = 'meterpams-catat-' + pid
  const [antreanMap, setAntreanMap] = useState<Record<string, AntreanCatat>>({})

  const state = useAsync<{ periode: any; rows: Baris[]; tarif: Tarif; offline: boolean }>(async () => {
    try {
      const [periode, rows, tl, gol, bna] = await Promise.all([
        q<any>(supabase.from('periode').select('*').eq('id', pid).single()),
        q<Baris[]>(supabase.rpc('daftar_catat', { p_periode: pid })),
        q<any[]>(supabase.from('tarif_level').select('*')),
        q<any[]>(supabase.from('golongan').select('id,min_pakai')),
        q<any[]>(supabase.from('biaya_non_air').select('*').eq('aktif', true)),
      ])
      const tarif: Tarif = { levels: {}, min: {}, bnaGol: {}, bnaArea: {} }
      tl.forEach((l) => (tarif.levels[l.golongan_id] ??= []).push({ urutan: l.urutan, batas_bawah: Number(l.batas_bawah), batas_atas: l.batas_atas === null ? null : Number(l.batas_atas), harga_per_m3: Number(l.harga_per_m3) }))
      gol.forEach((g) => (tarif.min[g.id] = Number(g.min_pakai)))
      bna.forEach((b) => {
        if (b.golongan_id) tarif.bnaGol[b.golongan_id] = (tarif.bnaGol[b.golongan_id] ?? 0) + Number(b.nominal)
        if (b.area_id) tarif.bnaArea[b.area_id] = (tarif.bnaArea[b.area_id] ?? 0) + Number(b.nominal)
      })
      const data = { periode, rows, tarif, offline: false }
      try { localStorage.setItem(cacheKey, JSON.stringify(data)) } catch { /* penuh */ }
      return data
    } catch (e) {
      if (isNetworkError(e)) {
        const c = localStorage.getItem(cacheKey)
        if (c) return { ...JSON.parse(c), offline: true }
      }
      throw e
    }
  }, [pid])

  const loadAntrean = useCallback(() => {
    antrean.semua().then((a) => setAntreanMap(Object.fromEntries(a.filter((x) => x.periode_id === pid).map((x) => [x.pelanggan_id, x])))).catch(() => {})
  }, [pid])
  useEffect(() => {
    loadAntrean()
    const on = () => { loadAntrean(); state.reload() }
    window.addEventListener('antrean-berubah', on)
    return () => window.removeEventListener('antrean-berubah', on)
  }, [loadAntrean, state.reload])

  const [filter, setFilter] = useState<'belum' | 'sudah' | 'semua'>('belum')
  const [cari, setCari] = useState('')
  const [form, setForm] = useState<Baris | null>(null)
  const [hanyaSaya, setHanyaSaya] = useState(true)

  const rows = state.data?.rows ?? []
  const status = (r: Baris) => (antreanMap[r.pelanggan_id] ? 'antre' : r.catat_id ? 'sudah' : 'belum')
  const list = rows.filter((r) =>
    (!hanyaSaya || r.boleh_catat) &&
    (filter === 'semua' || (filter === 'belum' ? status(r) === 'belum' : status(r) !== 'belum')) &&
    (!cari || `${r.no_pelanggan} ${r.nama} ${r.alamat ?? ''}`.toLowerCase().includes(cari.toLowerCase())))
  const milikSaya = rows.filter((r) => r.boleh_catat)
  const selesai = milikSaya.filter((r) => status(r) !== 'belum').length

  function berikutnya(dari: Baris) {
    const urut = milikSaya.filter((r) => status(r) === 'belum' && r.pelanggan_id !== dari.pelanggan_id)
    const idx = milikSaya.findIndex((r) => r.pelanggan_id === dari.pelanggan_id)
    return urut.find((r) => milikSaya.indexOf(r) > idx) ?? urut[0] ?? null
  }

  if (state.error && !state.data) return <><PageBar title="Catat Meter" /><div className="content"><ErrorBox error={state.error} onRetry={state.reload} /></div></>
  if (!state.data) return <><PageBar title="Catat Meter" /><Spinner /></>
  const per = state.data.periode
  const ditutup = per.status === 'ditutup'

  return (
    <>
      <PageBar title={`Catat Meter ${periodeLabel(per.tahun, per.bulan)}`} subtitle={`${selesai}/${milikSaya.length} tercatat${state.data.offline ? ' · data offline' : ''}`} backTo="/catat"
        right={<button className="icon-btn light" onClick={() => state.reload()}><Icon name="refresh" /></button>} />
      <div className="content">
        {ditutup && <div className="banner"><Icon name="lock" className="ico" /> Periode ini sudah ditutup, tidak bisa dicatat lagi.</div>}
        {milikSaya.length === 0 && rows.length > 0 && <div className="banner"><Icon name="alert" className="ico" /> Anda belum ditugaskan ke area mana pun. Minta admin menambahkan Anda di menu Area.</div>}
        <SearchBox value={cari} onChange={setCari} placeholder="Cari nama / no. pelanggan" />
        <div className="chips">
          <Chip active={filter === 'belum'} onClick={() => setFilter('belum')}>Belum ({milikSaya.length - selesai})</Chip>
          <Chip active={filter === 'sudah'} onClick={() => setFilter('sudah')}>Sudah ({selesai})</Chip>
          <Chip active={filter === 'semua'} onClick={() => setFilter('semua')}>Semua</Chip>
          {rows.some((r) => !r.boleh_catat) && <Chip active={!hanyaSaya} onClick={() => setHanyaSaya(!hanyaSaya)}>Area lain</Chip>}
        </div>
        {list.length === 0 && <Empty text={filter === 'belum' ? 'Semua pelanggan sudah dicatat 🎉' : 'Tidak ada data'} icon="checkCircle" />}
        {list.map((r) => {
          const st = status(r)
          const a = antreanMap[r.pelanggan_id]
          return (
            <button key={r.pelanggan_id} className="list-item" onClick={() => !ditutup && r.boleh_catat ? setForm(r) : undefined} style={{ opacity: r.boleh_catat ? 1 : 0.6 }}>
              <div className={`num-badge ${st === 'belum' ? 'soft' : ''}`} style={st === 'antre' ? { background: 'var(--orange)' } : undefined}>
                <Icon name={st === 'belum' ? 'gauge' : st === 'antre' ? 'wifiOff' : 'check'} />
              </div>
              <div className="grow">
                <b>{r.nama}</b> <span className="small muted">{r.no_pelanggan}</span>
                <div className="small muted">{r.alamat || r.area_nama}</div>
                {a?.error && <div className="small red">Gagal kirim: {a.error}</div>}
                {r.status && r.status !== 'ok' && <StatusPill status={r.status} />}
              </div>
              <div className="right small">
                {st === 'belum' ? <><div className="tiny muted">Bulan lalu</div><b>{angka(r.meter_lalu)}</b></>
                  : st === 'antre' ? <><div className="tiny muted">Menunggu kirim</div><b>{angka(a.meter_akhir)}</b></>
                    : <><div className="tiny muted">{angka(r.meter_awal)} → {angka(r.meter_akhir)}</div><b>{angka(r.pemakaian)} m³</b></>}
              </div>
            </button>
          )
        })}
      </div>
      {form && (
        <FormCatat key={form.pelanggan_id} r={form} periodeId={pid} tarif={state.data.tarif} antre={antreanMap[form.pelanggan_id]}
          onClose={() => setForm(null)}
          onSaved={(lanjut) => {
            const next = lanjut ? berikutnya(form) : null
            setForm(null); loadAntrean(); state.reload()
            if (next) setTimeout(() => setForm(next), 150)
          }} />
      )}
      {!online && <div style={{ height: 1 }} />}
    </>
  )
}

// ======================================================================
// Form input angka meter
// ======================================================================
function FormCatat({ r, periodeId, tarif, antre, onClose, onSaved }: {
  r: Baris; periodeId: string; tarif: Tarif; antre?: AntreanCatat; onClose: () => void; onSaved: (lanjut: boolean) => void
}) {
  const { settings } = useAuth()
  const awal = r.catat_id ? Number(r.meter_awal) : Number(r.meter_lalu)
  const [akhir, setAkhir] = useState(antre ? String(antre.meter_akhir) : r.meter_akhir !== null ? String(Number(r.meter_akhir)) : '')
  const [ganti, setGanti] = useState(antre?.ganti_meter ?? r.ganti_meter ?? false)
  const [lamaAkhir, setLamaAkhir] = useState(String(antre?.meter_lama_akhir ?? r.meter_lama_akhir ?? ''))
  const [baruAwal, setBaruAwal] = useState(String(antre?.meter_baru_awal ?? r.meter_baru_awal ?? '0'))
  const [catatan, setCatatan] = useState(antre?.catatan ?? r.catatan ?? '')
  const [foto, setFoto] = useState<Blob | null>(antre?.foto ?? null)
  const [fotoUrl, setFotoUrl] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => { setTimeout(() => inputRef.current?.focus(), 100) }, [])
  useEffect(() => {
    if (foto) { const u = URL.createObjectURL(foto); setFotoUrl(u); return () => URL.revokeObjectURL(u) }
    signedUrl('foto-meter', r.foto_path).then(setFotoUrl)
  }, [foto, r.foto_path])

  const n = (s: string) => Number(s.replace(',', '.'))
  const valid = akhir !== '' && !Number.isNaN(n(akhir))
  const pakai = valid ? hitungPemakaian({ meter_awal: awal, meter_akhir: n(akhir), ganti_meter: ganti, meter_lama_akhir: ganti ? n(lamaAkhir) : null, meter_baru_awal: ganti ? n(baruAwal) : null }) : null
  const est = pakai !== null && pakai >= 0 ? hitungTagihan({
    pemakaian: pakai, minPakai: tarif.min[r.golongan_id] ?? 0, levels: tarif.levels[r.golongan_id] ?? [],
    bna: (tarif.bnaGol[r.golongan_id] ?? 0) + (tarif.bnaArea[r.area_id] ?? 0), ppnPersen: settings?.ppn_persen,
  }) : null
  const peringatan = pakai !== null ? cekAnomali(pakai, r.rata3 === null ? null : Number(r.rata3), settings?.anomali_faktor ?? 3, ganti) : null
  const errTurun = pakai !== null && pakai < 0 && !ganti
  const butuhFoto = settings?.wajib_foto && !foto && !r.foto_path

  async function simpan(lanjut: boolean) {
    if (!valid) return toast('Isi angka meter', 'err')
    if (errTurun) return toast('Angka lebih kecil dari bulan lalu. Centang "Ganti meter" bila meter diganti.', 'err')
    if (ganti && (lamaAkhir === '' || baruAwal === '')) return toast('Isi angka meter lama & baru', 'err')
    if (butuhFoto) return toast('Foto meter wajib', 'err')
    setBusy(true)
    const item: AntreanCatat = {
      client_id: antre?.client_id ?? newId(), periode_id: periodeId, pelanggan_id: r.pelanggan_id, catat_id: r.catat_id,
      label: `${r.no_pelanggan} ${r.nama}`, meter_akhir: n(akhir), ganti_meter: ganti,
      meter_lama_akhir: ganti ? n(lamaAkhir) : null, meter_baru_awal: ganti ? n(baruAwal) : null,
      catatan: catatan.trim() || null, foto, dibuat: Date.now(),
    }
    try {
      await kirimCatat(item)
      if (antre) await antrean.hapus(antre.client_id)
      toast(`${r.nama}: ${angka(pakai)} m³ tersimpan`)
      onSaved(lanjut)
    } catch (e) {
      if (isNetworkError(e)) {
        await antrean.simpan(item)
        window.dispatchEvent(new Event('antrean-berubah'))
        toast('Offline — disimpan di HP, akan dikirim otomatis saat online', 'info')
        onSaved(lanjut)
      } else toast(errMsg(e), 'err')
    } finally { setBusy(false) }
  }

  return (
    <Modal open title={r.nama} onClose={onClose}
      footer={<>
        <button className="btn" onClick={onClose}>Batal</button>
        <button className="btn navy" disabled={busy} onClick={() => simpan(false)}>Simpan</button>
        <button className="btn primary" disabled={busy} onClick={() => simpan(true)}>Simpan & Lanjut <Icon name="chevron" size={16} /></button>
      </>}>
      <div className="small muted" style={{ marginTop: -6, marginBottom: 10 }}>{r.no_pelanggan} · {r.alamat || r.area_nama}</div>
      <div className="grid2">
        <div className="stat"><span className="stat-label">Angka bulan lalu</span><span className="stat-value">{angka(awal)}</span></div>
        <div className="stat"><span className="stat-label">Rata-rata 3 bln</span><span className="stat-value">{r.rata3 === null ? '-' : angka(r.rata3, 1)} <small>m³</small></span></div>
      </div>
      <Field label={ganti ? 'Angka meter BARU sekarang' : 'Angka meter sekarang'} className="mt">
        <input ref={inputRef} className="input-big" inputMode="decimal" value={akhir} placeholder="0"
          onChange={(e) => setAkhir(e.target.value.replace(/[^\d.,]/g, ''))} onKeyDown={(e) => e.key === 'Enter' && simpan(true)} />
      </Field>
      <label className="check"><input type="checkbox" checked={ganti} onChange={(e) => setGanti(e.target.checked)} /> Ganti meter / meter reset</label>
      {ganti && (
        <div className="grid2">
          <Field label="Angka terakhir meter lama"><input inputMode="decimal" value={lamaAkhir} onChange={(e) => setLamaAkhir(e.target.value)} /></Field>
          <Field label="Angka awal meter baru"><input inputMode="decimal" value={baruAwal} onChange={(e) => setBaruAwal(e.target.value)} /></Field>
        </div>
      )}
      {pakai !== null && (
        <div className="card" style={{ background: errTurun ? '#fff3f2' : '#f2f8fd', marginBottom: 10 }}>
          <div className="row between"><span>Pemakaian</span><b style={{ fontSize: 20 }} className={errTurun ? 'red' : ''}>{angka(pakai)} m³</b></div>
          {est && <div className="row between small"><span className="muted">Perkiraan tagihan</span><b>{rupiah(est.total)}</b></div>}
          {errTurun && <div className="small red">Angka lebih kecil dari bulan lalu. Periksa lagi, atau centang Ganti meter.</div>}
          {peringatan && !errTurun && <div className="small" style={{ color: '#b86a00' }}><Icon name="alert" size={14} /> {peringatan}</div>}
        </div>
      )}
      <div className="row">
        <label className="btn"><Icon name="camera" size={18} /> {foto || r.foto_path ? 'Ganti foto' : 'Foto meter'}{settings?.wajib_foto ? ' *' : ''}
          <input type="file" accept="image/*" capture="environment" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (f) setFoto(await compressImage(f)) }} />
        </label>
        {fotoUrl && <img src={fotoUrl} alt="Foto meter" className="thumb" />}
      </div>
      <Field label="Catatan (opsional)" className="mt">
        <input value={catatan} onChange={(e) => setCatatan(e.target.value)} placeholder="mis. meter buram, rumah kosong" list="catatan-umum" />
        <datalist id="catatan-umum"><option value="Meter buram" /><option value="Rumah kosong" /><option value="Meter rusak" /><option value="Pipa bocor" /></datalist>
      </Field>
      {r.dicatat_at && <div className="tiny muted">Terakhir dicatat {tanggalJam(r.dicatat_at)} oleh {r.petugas_nama}</div>}
    </Modal>
  )
}
