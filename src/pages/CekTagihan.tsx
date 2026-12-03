import { useState, type FormEvent } from 'react'
import { ErrorBox, StatusPill } from '../components/ui'
import { Icon } from '../components/Icon'
import { useAsync } from '../lib/hooks'
import { rpc, errMsg } from '../lib/supabase'
import { angka, labelTagihan, rupiah, tanggal } from '../lib/format'
import { useQueryParams } from '../lib/router'
import { normalizeHp } from '../lib/config'

export function CekTagihan() {
  const info = useAsync(() => rpc<any>('info_publik'), [])
  const qp = useQueryParams()
  const [no, setNo] = useState((qp.get('no') ?? '').toUpperCase())
  const [hp4, setHp4] = useState('')
  const [hasil, setHasil] = useState<any>(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  async function cari(e: FormEvent) {
    e.preventDefault()
    setErr(''); setHasil(null); setBusy(true)
    try { setHasil(await rpc('cek_tagihan_publik', { p_no: no, p_hp4: hp4 })) } catch (x) { setErr(errMsg(x)) } finally { setBusy(false) }
  }

  const o = info.data
  return (
    <div className="app">
      <div className="page-bar"><img src={o?.logo_url || './icon.svg'} alt="" style={{ width: 36, height: 36, borderRadius: 8, background: '#fff' }} />
        <div className="grow"><div className="page-title">Cek Tagihan Air</div><div className="page-sub">{o?.nama} · {o?.area_desa}</div></div>
        <a href="#/login" className="icon-btn light" title="Login petugas"><Icon name="user" /></a>
      </div>
      <div className="content">
        {info.error && <ErrorBox error={info.error} />}
        {o && !o.publik_cek_tagihan && <ErrorBox error="Layanan cek tagihan belum diaktifkan oleh pengelola." />}
        {o?.info && <div className="banner blue"><Icon name="info" className="ico" /><span style={{ whiteSpace: 'pre-line' }}>{o.info}</span></div>}
        <form className="card" onSubmit={cari}>
          <label className="field"><span className="field-label">Nomor pelanggan (lihat di struk)</span>
            <input value={no} onChange={(e) => setNo(e.target.value.toUpperCase())} placeholder="SGG-0001" autoCapitalize="characters" /></label>
          <label className="field"><span className="field-label">4 digit terakhir nomor HP yang terdaftar</span>
            <input value={hp4} onChange={(e) => setHp4(e.target.value.replace(/\D/g, '').slice(0, 4))} inputMode="numeric" placeholder="0776" /></label>
          <button className="btn primary block lg" disabled={busy || !no || hp4.length !== 4}><Icon name="search" /> {busy ? 'Mencari…' : 'Cek tagihan'}</button>
        </form>
        {err && <ErrorBox error={err} />}
        {hasil && (
          <>
            <div className="card">
              <div className="card-title">{hasil.nama}</div>
              <div className="muted small">{hasil.no_pelanggan} · {hasil.area}</div>
              <div className="divider" />
              <div className="row between"><span>Total belum dibayar (termasuk denda)</span><b className={Number(hasil.tunggakan) ? 'red' : 'green'} style={{ fontSize: 20 }}>{rupiah(hasil.tunggakan)}</b></div>
              {Number(hasil.tunggakan) === 0 && <div className="green small">Semua tagihan sudah lunas. Terima kasih!</div>}
            </div>
            <div className="table-wrap">
              <table className="tbl">
                <thead><tr><th>Periode</th><th className="num">m³</th><th className="num">Tagihan</th><th>Jatuh tempo</th><th>Status</th></tr></thead>
                <tbody>{hasil.tagihan.map((t: any, i: number) => (
                  <tr key={i}><td style={{ whiteSpace: 'normal' }}>{labelTagihan(t, true)}</td><td className="num">{t.jenis === 'saldo_awal' ? '-' : angka(t.pemakaian)}</td>
                    <td className="num">{rupiah(t.total)}{t.status === 'belum_lunas' && Number(t.sisa) < Number(t.total) && <div className="tiny blue">sisa {rupiah(t.sisa)}</div>}{Number(t.denda) > 0 && <div className="tiny red">+ denda {rupiah(t.denda)}</div>}</td>
                    <td>{tanggal(t.jatuh_tempo)}</td><td><StatusPill status={t.status} /></td></tr>
                ))}</tbody>
              </table>
            </div>
          </>
        )}
        {(hasil?.no_aduan || o?.no_aduan) && (
          <p style={{ textAlign: 'center', marginTop: 20 }}>
            <a className="btn green" href={`https://wa.me/${normalizeHp(hasil?.no_aduan || o?.no_aduan)}`} target="_blank" rel="noreferrer"><Icon name="wa" /> Layanan aduan</a>
          </p>
        )}
      </div>
    </div>
  )
}
