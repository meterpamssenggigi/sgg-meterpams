import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { Loadable, PageBar } from '../components/ui'
import { Icon } from '../components/Icon'
import { useAsync } from '../lib/hooks'
import { supabase, qAll } from '../lib/supabase'
import { useQueryParams } from '../lib/router'
import { useAuth } from '../lib/auth'

/** link cek tagihan yang dicetak sebagai QR: dipindai HP pelanggan → buka halaman cek tagihan; dipindai loket → buka pembayaran */
export function linkCek(no: string): string {
  return `${window.location.origin}${window.location.pathname}#/cek?no=${encodeURIComponent(no)}`
}

function QrImg({ text }: { text: string }) {
  const [src, setSrc] = useState('')
  useEffect(() => { QRCode.toDataURL(text, { margin: 1, width: 240, errorCorrectionLevel: 'M' }).then(setSrc).catch(() => setSrc('')) }, [text])
  return src ? <img className="qr" src={src} alt={text} /> : <div className="qr" style={{ width: 110, height: 110 }} />
}

export function Kartu() {
  const { org, settings } = useAuth()
  const qp = useQueryParams()
  const id = qp.get('id'), area = qp.get('area')
  const state = useAsync(() => qAll<any>(() => {
    let x = supabase.from('v_pelanggan').select('id,no_pelanggan,nama,alamat,area_nama,golongan_nama,status').order('no_pelanggan')
    if (id) x = x.eq('id', id)
    else { x = x.eq('status', 'aktif'); if (area) x = x.eq('area_id', area) }
    return x
  }), [id, area])
  return (
    <>
      <PageBar title="Kartu Pelanggan" subtitle={state.data ? `${state.data.length} kartu` : undefined}
        right={<button className="icon-btn light" onClick={() => window.print()} title="Cetak"><Icon name="printer" /></button>} />
      <div className="content">
        <p className="small muted no-print" style={{ marginTop: 0 }}>
          Ukuran kartu ATM (85,6 × 54 mm), 2 kolom per halaman A4. QR berisi link cek tagihan: pelanggan bisa memindainya dengan kamera HP,
          dan petugas loket bisa memindainya untuk langsung membuka pembayaran.
        </p>
        <Loadable state={state} empty={(d) => d.length === 0}>{(d) => (
          <div className="kartu-grid">
            {d.map((p) => (
              <div key={p.id} className="kartu">
                <div className="kartu-head"><img src={org?.logo_url || './icon.svg'} alt="" /><div><b>{org?.nama}</b><div className="tiny">{org?.area_desa}</div></div></div>
                <div className="kartu-body">
                  <QrImg text={linkCek(p.no_pelanggan)} />
                  <div className="grow">
                    <div className="tiny muted">No. pelanggan</div>
                    <div className="kartu-no">{p.no_pelanggan}</div>
                    <div className="bold">{p.nama}</div>
                    <div className="small muted">{p.alamat || p.area_nama}</div>
                    <div className="tiny muted">{p.golongan_nama}</div>
                  </div>
                </div>
                <div className="kartu-foot">Pindai QR untuk cek tagihan{settings?.no_aduan ? ` · Aduan WA ${settings.no_aduan}` : ''}</div>
              </div>
            ))}
          </div>
        )}</Loadable>
      </div>
    </>
  )
}
