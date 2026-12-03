import { useEffect, useState } from 'react'
import { Empty, Loadable, PageBar, SearchBox, Spinner, StatusPill, toast, toastErr } from '../components/ui'
import { Icon } from '../components/Icon'
import { useAsync, useDebounced } from '../lib/hooks'
import { supabase, q, rpc, uploadFile } from '../lib/supabase'
import { angka, periodeLabel, rupiah, tanggal, tanggalJam, todayWita } from '../lib/format'
import { navigate } from '../lib/router'
import { useAuth } from '../lib/auth'
import { compressImage } from '../lib/image'

export function Loket({ params }: { params: Record<string, string> }) {
  const { profile } = useAuth()
  const [cari, setCari] = useState('')
  const dq = useDebounced(cari, 250)
  const [pelId, setPelId] = useState<string | null>(params.pelanggan ?? null)

  const hasil = useAsync(async () => {
    if (dq.trim().length < 2) return []
    const s = dq.trim().replace(/[%,()]/g, '')
    return q<any[]>(supabase.from('v_pelanggan').select('id,no_pelanggan,nama,alamat,area_nama,status')
      .or(`nama.ilike.%${s}%,no_pelanggan.ilike.%${s}%,alamat.ilike.%${s}%`).order('no_pelanggan').limit(20))
  }, [dq])

  const hariIni = useAsync(() => q<any[]>(supabase.from('v_pembayaran').select('*').eq('petugas_id', profile!.id)
    .eq('tanggal', todayWita()).order('dibayar_at', { ascending: false })), [profile?.id])

  if (pelId) return <Bayar pelangganId={pelId} onBack={() => { setPelId(null); navigate('/loket', true) }} />

  const totalHariIni = (hariIni.data ?? []).filter((b) => !b.batal).reduce((s, b) => s + Number(b.total_bayar), 0)
  return (
    <>
      <PageBar title="Loket Pembayaran" subtitle={profile?.nama} backTo="/" />
      <div className="content">
        <SearchBox value={cari} onChange={setCari} placeholder="Cari nama / no. pelanggan / alamat" />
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
    </>
  )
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
  const [busy, setBusy] = useState(false)

  useEffect(() => { if (state.data) setPilih(new Set(state.data.tagihan.map((t) => t.id))) }, [state.data])

  if (!state.data) return <><PageBar title="Pembayaran" back={false} right={<button className="icon-btn light" onClick={onBack}><Icon name="x" /></button>} />{state.error ? null : <Spinner />}</>
  const { p, tagihan } = state.data
  const dipilih = tagihan.filter((t) => pilih.has(t.id))
  const sub = dipilih.reduce((s, t) => s + Number(t.total), 0)
  const denda = dipilih.reduce((s, t) => s + Number(t.denda), 0)
  const fee = dipilih.length ? Number(settings?.fee_loket ?? 0) : 0
  const total = sub + denda + fee
  const kembali = Number(bayar || 0) - total

  // aturan: tagihan harus dibayar berurutan dari yang terlama
  function toggle(id: string) {
    const idx = tagihan.findIndex((t) => t.id === id)
    const s = new Set(pilih)
    if (s.has(id)) tagihan.slice(idx).forEach((t) => s.delete(t.id))
    else tagihan.slice(0, idx + 1).forEach((t) => s.add(t.id))
    setPilih(s)
  }

  async function proses() {
    if (!dipilih.length) return
    if (!confirm(`Terima pembayaran ${rupiah(total)} dari ${p.nama}?`)) return
    setBusy(true)
    try {
      let bukti_path: string | null = null
      if (metode === 'transfer' && bukti) { bukti_path = `${p.id}/${Date.now()}.jpg`; await uploadFile('bukti-bayar', bukti_path, bukti) }
      const res = await rpc<any>('bayar_tagihan', { p_tagihan_ids: dipilih.map((t) => t.id), p_metode: metode, p_bukti_path: bukti_path })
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
            {tagihan.map((t) => (
              <label key={t.id} className="card row" style={{ cursor: 'pointer', borderColor: pilih.has(t.id) ? 'var(--blue)' : undefined }}>
                <input type="checkbox" checked={pilih.has(t.id)} onChange={() => toggle(t.id)} style={{ width: 24, height: 24 }} />
                <div className="grow">
                  <b>{periodeLabel(t.tahun, t.bulan)}</b>
                  <div className="small muted">{angka(t.meter_awal)} → {angka(t.meter_akhir)} · {angka(t.pemakaian)} m³ · tempo {tanggal(t.jatuh_tempo)}</div>
                  <div className="tiny muted">Air {rupiah(t.biaya_air)} · Non air {rupiah(t.biaya_non_air)}{Number(t.biaya_lain) ? ` · Lain ${rupiah(t.biaya_lain)}` : ''}{Number(t.ppn) ? ` · PPN ${rupiah(t.ppn)}` : ''}</div>
                </div>
                <div className="right"><b>{rupiah(t.total)}</b>{Number(t.denda) > 0 && <div className="small red">+ denda {rupiah(t.denda)}</div>}</div>
              </label>
            ))}
            <div className="card">
              <div className="row between"><span>Tagihan ({dipilih.length} bulan)</span><span>{rupiah(sub)}</span></div>
              <div className="row between"><span>Denda</span><span className={denda ? 'red' : ''}>{rupiah(denda)}</span></div>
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
              <button className="btn green block lg" disabled={busy || !dipilih.length} onClick={proses}>
                <Icon name="check" /> {busy ? 'Memproses…' : `Terima ${rupiah(total)}`}
              </button>
            </div>
          </>
        )}
      </div>
    </>
  )
}
