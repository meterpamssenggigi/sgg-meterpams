import { useEffect, useRef, useState } from 'react'
import { Empty, Loadable, Modal, PageBar, SearchBox, Spinner, StatusPill, toast, toastErr } from '../components/ui'
import { Icon } from '../components/Icon'
import { useAsync, useDebounced } from '../lib/hooks'
import { supabase, q, rpc, uploadFile } from '../lib/supabase'
import { angka, labelTagihan, rupiah, tanggal, tanggalJam, todayWita } from '../lib/format'
import { navigate } from '../lib/router'
import { useAuth } from '../lib/auth'
import { compressImage } from '../lib/image'

/** ambil no. pelanggan dari isi QR (bisa berupa link cek tagihan ...?no=SGG-0001 atau teks biasa) */
export function noDariQr(text: string): string {
  const m = text.match(/[?&]no=([^&#]+)/)
  return decodeURIComponent(m ? m[1] : text).trim().toUpperCase()
}

export function Loket({ params }: { params: Record<string, string> }) {
  const { profile } = useAuth()
  const [cari, setCari] = useState('')
  const dq = useDebounced(cari, 250)
  const [pelId, setPelId] = useState<string | null>(params.pelanggan ?? null)
  const [scan, setScan] = useState(false)
  const bisaScan = typeof window !== 'undefined' && 'BarcodeDetector' in window

  const hasil = useAsync(async () => {
    if (dq.trim().length < 2) return []
    const s = dq.trim().replace(/[%,()]/g, '')
    return q<any[]>(supabase.from('v_pelanggan').select('id,no_pelanggan,nama,alamat,area_nama,status')
      .or(`nama.ilike.%${s}%,no_pelanggan.ilike.%${s}%,alamat.ilike.%${s}%`).order('no_pelanggan').limit(20))
  }, [dq])

  // pemindai QR / barcode (alat USB bekerja seperti keyboard): langsung buka bila nomor cocok persis
  useEffect(() => {
    const d = hasil.data
    if (d && d.length === 1 && d[0].no_pelanggan === noDariQr(dq)) setPelId(d[0].id)
  }, [hasil.data, dq])

  const hariIni = useAsync(() => q<any[]>(supabase.from('v_pembayaran').select('*').eq('petugas_id', profile!.id)
    .eq('tanggal', todayWita()).order('dibayar_at', { ascending: false })), [profile?.id])

  if (pelId) return <Bayar pelangganId={pelId} onBack={() => { setPelId(null); setCari(''); navigate('/loket', true) }} />

  const totalHariIni = (hariIni.data ?? []).filter((b) => !b.batal).reduce((s, b) => s + Number(b.total_bayar), 0)
  return (
    <>
      <PageBar title="Loket Pembayaran" subtitle={profile?.nama} backTo="/"
        right={bisaScan ? <button className="icon-btn light" onClick={() => setScan(true)} title="Scan kartu pelanggan"><Icon name="camera" /></button> : undefined} />
      <div className="content">
        <SearchBox value={cari} onChange={(v) => setCari(v.includes('no=') ? noDariQr(v) : v)} placeholder="Cari nama / no. pelanggan / scan kartu" />
        <div className="gap" />
        {dq.trim().length >= 2 && (
          <Loadable state={hasil} empty={(d) => d.length === 0}>{(d) => d.map((p) => (
            <button key={p.id} className="list-item" onClick={() => setPelId(p.id)}>
              <Icon name="user" />
              <div className="grow"><b>{p.nama}</b> <span className="small muted">{p.no_pelanggan}</span><div className="small muted">{p.alamat || p.area_nama}</div></div>
              {p.status !== 'aktif' && <StatusPill status={p.status} />}
              <Icon name="chevron" />
            </button>
          ))}</Loadable>
        )}
        {dq.trim().length < 2 && (
          <>
            <h2>Transaksi saya hari ini</h2>
            <div className="card row between"><span>{(hariIni.data ?? []).filter((b) => !b.batal).length} transaksi</span><b className="green">{rupiah(totalHariIni)}</b></div>
            <Loadable state={hariIni}>{(d) => d.length === 0 ? <Empty text="Belum ada transaksi hari ini" icon="cash" /> : d.map((b) => (
              <button key={b.id} className="list-item" onClick={() => navigate('/struk/' + b.id)}>
                <Icon name="file" />
                <div className="grow"><b>{b.pelanggan_nama}</b><div className="small muted">{b.no_struk} · {tanggalJam(b.dibayar_at)}</div><div className="tiny muted">Periode {b.periode_dibayar}</div></div>
                <div className="right">{b.batal ? <StatusPill status="batal" /> : <b>{rupiah(b.total_bayar)}</b>}</div>
              </button>
            ))}</Loadable>
          </>
        )}
      </div>
      {scan && <ScanQr onClose={() => setScan(false)} onResult={(t) => { setScan(false); setCari(noDariQr(t)) }} />}
    </>
  )
}

/** pindai QR dengan kamera HP (Chrome Android mendukung BarcodeDetector) */
export function ScanQr({ onClose, onResult }: { onClose: () => void; onResult: (text: string) => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const cb = useRef(onResult)
  cb.current = onResult
  const [err, setErr] = useState('')
  useEffect(() => {
    let stream: MediaStream | null = null
    let stop = false
    ;(async () => {
      try {
        const Detector = (window as any).BarcodeDetector
        const det = new Detector({ formats: ['qr_code', 'code_128', 'ean_13'] })
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
        if (!video.current) return
        video.current.srcObject = stream
        await video.current.play()
        while (!stop) {
          const codes = await det.detect(video.current).catch(() => [])
          if (codes.length) { cb.current(codes[0].rawValue); return }
          await new Promise((r) => setTimeout(r, 250))
        }
      } catch (e: any) { setErr(e?.message ?? 'Kamera tidak bisa dibuka') }
    })()
    return () => { stop = true; stream?.getTracks().forEach((t) => t.stop()) }
  }, [])
  return (
    <Modal open title="Scan kartu pelanggan" onClose={onClose}>
      {err ? <div className="error-box">{err}</div> : <video ref={video} playsInline muted style={{ width: '100%', borderRadius: 12, background: '#000' }} />}
      <p className="small muted">Arahkan kamera ke QR code di kartu pelanggan.</p>
    </Modal>
  )
}

interface Alokasi { id: string; denda: number; pokok: number }

/** pembagian uang: dari tagihan terlama, denda dulu lalu pokok (sama dengan fungsi bayar_tagihan) */
function alokasikan(tagihan: any[], jumlah: number): Alokasi[] {
  let sisa = jumlah
  return tagihan.map((t) => {
    const d = Math.min(Number(t.denda), Math.max(0, sisa)); sisa -= d
    const p = Math.min(Number(t.sisa), Math.max(0, sisa)); sisa -= p
    return { id: t.id, denda: d, pokok: p }
  })
}

function Bayar({ pelangganId, onBack }: { pelangganId: string; onBack: () => void }) {
  const { settings } = useAuth()
  const state = useAsync(async () => {
    const [p, tagihan] = await Promise.all([
      q<any>(supabase.from('v_pelanggan').select('*').eq('id', pelangganId).single()),
      rpc<any[]>('tagihan_terbuka', { p_pelanggan: pelangganId }),
    ])
    return { p, tagihan }
  }, [pelangganId])
  const [pilih, setPilih] = useState<Set<string>>(new Set())
  const [metode, setMetode] = useState<'tunai' | 'transfer'>('tunai')
  const [bukti, setBukti] = useState<Blob | null>(null)
  const [bayar, setBayar] = useState('')
  const [cicil, setCicil] = useState(false)
  const [jumlah, setJumlah] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => { if (state.data) setPilih(new Set(state.data.tagihan.map((t) => t.id))) }, [state.data])

  if (!state.data) return <><PageBar title="Pembayaran" back={false} right={<button className="icon-btn light" onClick={onBack}><Icon name="x" /></button>} />{state.error ? null : <Spinner />}</>
  const { p, tagihan } = state.data
  const dipilih = tagihan.filter((t) => pilih.has(t.id))
  const sub = dipilih.reduce((s, t) => s + Number(t.sisa), 0)
  const denda = dipilih.reduce((s, t) => s + Number(t.denda), 0)
  const fee = dipilih.length ? Number(settings?.fee_loket ?? 0) : 0
  const penuh = sub + denda
  const nJumlah = Number(jumlah || 0)
  const alok = cicil ? alokasikan(dipilih, nJumlah) : []
  const dibayarTagihan = cicil ? Math.min(nJumlah, penuh) : penuh
  const total = dibayarTagihan + fee
  const kembali = Number(bayar || 0) - total
  const cicilErr = cicil && (nJumlah <= 0 ? 'Isi jumlah yang dibayar' : nJumlah > penuh ? 'Jumlah melebihi total tagihan' : '')

  // tagihan harus dibayar berurutan dari yang terlama
  function toggle(id: string) {
    const idx = tagihan.findIndex((t) => t.id === id)
    const s = new Set(pilih)
    if (s.has(id)) tagihan.slice(idx).forEach((t) => s.delete(t.id))
    else tagihan.slice(0, idx + 1).forEach((t) => s.add(t.id))
    setPilih(s)
  }

  async function proses() {
    if (!dipilih.length || cicilErr) return cicilErr && toast(cicilErr, 'err')
    if (!confirm(`Terima pembayaran ${rupiah(total)} dari ${p.nama}?${cicil && nJumlah < penuh ? `\n(sebagian — sisa ${rupiah(penuh - nJumlah)})` : ''}`)) return
    setBusy(true)
    try {
      let bukti_path: string | null = null
      if (metode === 'transfer' && bukti) { bukti_path = `${p.id}/${Date.now()}.jpg`; await uploadFile('bukti-bayar', bukti_path, bukti) }
      const res = await rpc<any>('bayar_tagihan', {
        p_tagihan_ids: dipilih.map((t) => t.id), p_metode: metode, p_bukti_path: bukti_path,
        p_jumlah: cicil && nJumlah < penuh ? nJumlah : null,
      })
      toast(`Pembayaran ${res.pembayaran.no_struk} berhasil`)
      navigate('/struk/' + res.pembayaran.id + '?cetak=1', true)
    } catch (e) { toastErr(e); state.reload() } finally { setBusy(false) }
  }

  return (
    <>
      <PageBar title="Pembayaran" subtitle={`${p.no_pelanggan} · ${p.nama}`} back={false}
        right={<button className="icon-btn light" onClick={onBack} aria-label="Tutup"><Icon name="x" /></button>} />
      <div className="content">
        <div className="card">
          <b>{p.nama}</b> <span className="muted small">{p.no_pelanggan}</span>
          <div className="small muted">{p.alamat} · {p.area_nama} · {p.golongan_nama}</div>
        </div>
        {tagihan.length === 0 ? <Empty icon="checkCircle" text="Tidak ada tagihan yang belum dibayar" /> : (
          <>
            <h2>Tagihan belum lunas ({tagihan.length})</h2>
            {tagihan.map((t) => {
              const a = alok.find((x) => x.id === t.id)
              return (
                <label key={t.id} className="card row" style={{ cursor: 'pointer', borderColor: pilih.has(t.id) ? 'var(--blue)' : undefined }}>
                  <input type="checkbox" checked={pilih.has(t.id)} onChange={() => toggle(t.id)} style={{ width: 24, height: 24 }} />
                  <div className="grow">
                    <b>{labelTagihan(t)}</b>
                    {t.jenis === 'saldo_awal'
                      ? <div className="small muted">Dari aplikasi lama · tempo {tanggal(t.jatuh_tempo)}</div>
                      : <>
                        <div className="small muted">{angka(t.meter_awal)} → {angka(t.meter_akhir)} · {angka(t.pemakaian)} m³ · tempo {tanggal(t.jatuh_tempo)}</div>
                        <div className="tiny muted">Air {rupiah(t.biaya_air)} · Non air {rupiah(t.biaya_non_air)}{Number(t.biaya_lain) ? ` · Lain ${rupiah(t.biaya_lain)}` : ''}{Number(t.ppn) ? ` · PPN ${rupiah(t.ppn)}` : ''}</div>
                      </>}
                    {Number(t.terbayar) > 0 && <div className="tiny blue">Sudah dibayar {rupiah(t.terbayar)} dari {rupiah(t.total)}</div>}
                    {a && cicil && pilih.has(t.id) && <div className="tiny green">Dibayar sekarang: {rupiah(a.pokok + a.denda)}{a.pokok < Number(t.sisa) ? ` · sisa ${rupiah(Number(t.sisa) - a.pokok)}` : ' · lunas'}</div>}
                  </div>
                  <div className="right"><b>{rupiah(t.sisa)}</b>{Number(t.denda) > 0 && <div className="small red">+ denda {rupiah(t.denda)}</div>}</div>
                </label>
              )
            })}
            <div className="card">
              <div className="row between"><span>Tagihan ({dipilih.length})</span><span>{rupiah(sub)}</span></div>
              <div className="row between"><span>Denda</span><span className={denda ? 'red' : ''}>{rupiah(denda)}</span></div>
              {settings?.izinkan_cicilan && dipilih.length > 0 && (
                <>
                  <label className="check small"><input type="checkbox" checked={cicil} onChange={(e) => { setCicil(e.target.checked); setJumlah(String(penuh)) }} /> Bayar sebagian (cicilan)</label>
                  {cicil && (
                    <div className="field">
                      <span className="field-label">Jumlah dibayar untuk tagihan (di luar fee loket)</span>
                      <input className="input" inputMode="numeric" value={jumlah} onChange={(e) => setJumlah(e.target.value.replace(/\D/g, ''))} />
                      {cicilErr ? <span className="field-hint red">{cicilErr}</span> : nJumlah < penuh && <span className="field-hint">Sisa setelah bayar: <b>{rupiah(penuh - nJumlah)}</b>. Uang dipakai untuk tagihan terlama dulu (denda, lalu pokok).</span>}
                    </div>
                  )}
                </>
              )}
              <div className="row between"><span>Fee admin loket</span><span>{rupiah(fee)}</span></div>
              <div className="divider" />
              <div className="row between" style={{ fontSize: 20 }}><b>Total bayar</b><b className="blue">{rupiah(total)}</b></div>
              <div className="chips">
                <button className={`chip ${metode === 'tunai' ? 'active' : ''}`} onClick={() => setMetode('tunai')}><span className="chip-dot"><Icon name="cash" size={14} /></span>Tunai</button>
                <button className={`chip ${metode === 'transfer' ? 'active' : ''}`} onClick={() => setMetode('transfer')}><span className="chip-dot"><Icon name="wallet" size={14} /></span>Transfer</button>
              </div>
              {metode === 'tunai' ? (
                <div className="row">
                  <input className="input" inputMode="numeric" placeholder="Uang diterima" value={bayar} onChange={(e) => setBayar(e.target.value.replace(/\D/g, ''))} />
                  <div className="right" style={{ minWidth: 120 }}><div className="tiny muted">Kembalian</div><b className={kembali < 0 ? 'red' : 'green'}>{bayar ? rupiah(kembali) : '-'}</b></div>
                </div>
              ) : (
                <label className="btn"><Icon name="camera" size={16} /> {bukti ? 'Bukti terpilih ✓' : 'Foto bukti transfer (opsional)'}
                  <input type="file" accept="image/*" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (f) setBukti(await compressImage(f)) }} /></label>
              )}
            </div>
            <div className="sticky-bottom">
              <button className="btn green block lg" disabled={busy || !dipilih.length || Boolean(cicilErr)} onClick={proses}>
                <Icon name="check" /> {busy ? 'Memproses…' : `Terima ${rupiah(total)}`}
              </button>
            </div>
          </>
        )}
      </div>
    </>
  )
}
