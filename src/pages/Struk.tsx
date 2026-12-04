import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { PageBar, Spinner, ErrorBox, toast, toastErr } from '../components/ui'
import { Icon } from '../components/Icon'
import { useAsync } from '../lib/hooks'
import { rpc, supabase, q } from '../lib/supabase'
import { angka, labelTagihan, rupiah, tanggal, tanggalJam } from '../lib/format'
import { useQueryParams, navigate } from '../lib/router'
import { useAuth } from '../lib/auth'
import { waLink } from '../lib/wa'
import { bagikanGambar, barisDariDom, bluetoothTersedia, cetakBluetooth, strukKeGambar } from '../lib/receipt'

/** aktifkan mode cetak struk 58mm selama halaman terbuka */
function usePrintReceipt() {
  useEffect(() => {
    const style = document.createElement('style')
    style.textContent = '@media print { @page { size: 58mm auto; margin: 0; } }'
    document.head.appendChild(style)
    document.body.classList.add('print-receipt')
    return () => { style.remove(); document.body.classList.remove('print-receipt') }
  }, [])
}

const isIos = typeof navigator !== 'undefined' && /iPhone|iPad|iPod/.test(navigator.userAgent)

/** tombol cetak: dialog cetak browser, printer Bluetooth langsung (Android), atau gambar struk untuk aplikasi printer */
function AksiCetak({ target, nama, children }: { target: RefObject<HTMLDivElement>; nama: string; children?: ReactNode }) {
  const [busy, setBusy] = useState('')
  async function bt() {
    if (!target.current) return
    setBusy('bt')
    try { const n = await cetakBluetooth(barisDariDom(target.current)); toast(`Terkirim ke ${n}`) }
    catch (e: any) { if (e?.name !== 'NotFoundError') toastErr(e) } finally { setBusy('') }
  }
  async function gambar() {
    if (!target.current) return
    setBusy('img')
    try {
      const r = await bagikanGambar(await strukKeGambar(barisDariDom(target.current)), nama)
      if (r === 'download') toast('Gambar struk diunduh')
    } catch (e) { toastErr(e) } finally { setBusy('') }
  }
  return (
    <div className="no-print" style={{ marginTop: 16 }}>
      <div className="btn-row" style={{ justifyContent: 'center' }}>
        {bluetoothTersedia() && <button className="btn primary lg" disabled={busy !== ''} onClick={bt}><Icon name="printer" /> {busy === 'bt' ? 'Mengirim…' : 'Cetak Bluetooth'}</button>}
        <button className={`btn lg ${bluetoothTersedia() ? '' : 'primary'}`} disabled={busy !== ''} onClick={gambar}><Icon name="upload" /> {busy === 'img' ? 'Menyiapkan…' : 'Gambar struk'}</button>
        <button className="btn lg" onClick={() => window.print()}><Icon name="file" /> Cetak / PDF</button>
        {children}
      </div>
      <div className="card small" style={{ marginTop: 14 }}>
        {isIos ? (
          <>
            <b>Mencetak dari iPhone</b>
            <p className="muted" style={{ margin: '4px 0 0' }}>
              iPhone hanya bisa mencetak lewat dialog Cetak ke printer <b>AirPrint</b>, jadi printer thermal Bluetooth tidak akan muncul di sana.
              Pasang aplikasi gratis <b>Express Thermal Print</b> dari App Store dan sambungkan printer di sana sekali.
              Setelah itu tekan <b>Gambar struk</b> → pilih <b>Express Thermal Print</b> di menu Bagikan.
              Atau gunakan HP Android untuk loket agar bisa langsung <b>Cetak Bluetooth</b>.
            </p>
          </>
        ) : bluetoothTersedia() ? (
          <>
            <b>Printer thermal Bluetooth</b>
            <p className="muted" style={{ margin: '4px 0 0' }}>Nyalakan printer & Bluetooth HP (izinkan akses <i>Perangkat sekitar</i>/Lokasi untuk Chrome), tekan <b>Cetak Bluetooth</b>, lalu pilih nama printer (sekali saja per sesi). Tutup aplikasi printer lain yang sedang tersambung. Bila printer tidak muncul, pakai <b>Gambar struk</b> dan buka di aplikasi printer.</p>
          </>
        ) : (
          <p className="muted" style={{ margin: 0 }}>Browser ini tidak mendukung Bluetooth. Pakai <b>Gambar struk</b> lalu buka di aplikasi printer, atau buka aplikasi ini di <b>Chrome Android</b>.</p>
        )}
      </div>
    </div>
  )
}

const LR = ({ l, r, b }: { l: ReactNode; r: ReactNode; b?: boolean }) => <div className={`lr ${b ? 'b' : ''}`}><span>{l}</span><span>{r}</span></div>

function Kop({ org }: { org: any }) {
  return (
    <>
      <div className="c b big">{org?.nama ?? 'KPSPAMS'}</div>
      <div className="c">{org?.area_desa}</div>
      {org?.alamat && <div className="c">{org.alamat}</div>}
      <div className="hr" />
    </>
  )
}

export function Struk({ params }: { params: Record<string, string> }) {
  usePrintReceipt()
  const qp = useQueryParams()
  const { hasRole } = useAuth()
  const ref = useRef<HTMLDivElement>(null)
  const state = useAsync(() => rpc<any>('struk_json', { p_pembayaran: params.id }), [params.id])
  useEffect(() => {
    if (state.data && qp.get('cetak') === '1' && !isIos && !bluetoothTersedia()) { const t = setTimeout(() => window.print(), 400); return () => clearTimeout(t) }
  }, [state.data])

  if (state.error) return <><PageBar title="Struk" /><div className="content"><ErrorBox error={state.error} /></div></>
  if (!state.data) return <><PageBar title="Struk" /><Spinner /></>
  const s = state.data
  const b = s.pembayaran

  function wa() {
    const text = `*${s.organisasi?.nama}*\nBukti pembayaran air\nNo: ${b.no_struk}\nTanggal: ${tanggalJam(b.dibayar_at)}\n` +
      `Pelanggan: ${s.pelanggan.nama} (${s.pelanggan.no_pelanggan})\n` +
      s.detail.map((d: any) => `- ${labelTagihan(d)}: ${d.jenis === 'saldo_awal' ? '' : angka(d.pemakaian) + ' m³ '}${rupiah(d.total)}${Number(d.denda) ? ` + denda ${rupiah(d.denda)}` : ''}${Number(d.sisa) > 0 ? ` (sisa ${rupiah(d.sisa)})` : ''}`).join('\n') +
      `\n${Number(b.fee_loket) ? `Fee loket: ${rupiah(b.fee_loket)}\n` : ''}*Total: ${rupiah(b.total_bayar)}* — ${s.detail.some((d: any) => Number(d.sisa) > 0) ? 'CICILAN' : 'LUNAS'}\nTerima kasih.`
    window.open(waLink(s.pelanggan.no_hp, text), '_blank')
  }

  async function batal() {
    const alasan = prompt('Alasan membatalkan pembayaran ini:')
    if (!alasan) return
    try { await rpc('batal_pembayaran', { p_pembayaran: b.id, p_alasan: alasan }); toast('Pembayaran dibatalkan, tagihan kembali belum lunas'); state.reload() } catch (e) { toastErr(e) }
  }

  return (
    <>
      <PageBar title="Struk Pembayaran" subtitle={b.no_struk} />
      <div className="content">
        <div className="receipt-area">
          <div className="receipt" ref={ref}>
            <Kop org={s.organisasi} />
            <div className="c b">BUKTI PEMBAYARAN AIR</div>
            <LR l="No" r={b.no_struk} />
            <LR l="Tgl" r={tanggalJam(b.dibayar_at)} />
            <LR l="Petugas" r={s.petugas ?? '-'} />
            <div className="hr" />
            <LR l="ID" r={s.pelanggan.no_pelanggan} />
            <div className="b">{s.pelanggan.nama}</div>
            {s.pelanggan.alamat && <div>{s.pelanggan.alamat}</div>}
            <div>{s.pelanggan.golongan} · {s.pelanggan.area}</div>
            <div className="hr" />
            {s.detail.map((d: any, i: number) => (
              <div key={i} style={{ marginBottom: 3 }}>
                <div className="b">{labelTagihan(d)}</div>
                {d.jenis !== 'saldo_awal' && <>
                  <LR l="Meter" r={`${angka(d.meter_awal)} - ${angka(d.meter_akhir)}`} />
                  <LR l="Pakai" r={`${angka(d.pemakaian)} m3`} />
                  <LR l="Biaya air" r={rupiah(d.biaya_air)} />
                  <LR l="Non air" r={rupiah(d.biaya_non_air)} />
                  {Number(d.biaya_lain) > 0 && <LR l="Biaya lain" r={rupiah(d.biaya_lain)} />}
                  {Number(d.ppn) > 0 && <LR l="PPN" r={rupiah(d.ppn)} />}
                </>}
                {Number(d.total) !== Number(d.total_tagihan) && <LR l="Tagihan" r={rupiah(d.total_tagihan)} />}
                <LR l="Dibayar" r={rupiah(d.total)} />
                {Number(d.denda) > 0 && <LR l="Denda" r={rupiah(d.denda)} />}
                {Number(d.sisa) > 0 && <LR l="Sisa" r={rupiah(d.sisa)} b />}
              </div>
            ))}
            <div className="hr" />
            <LR l="Tagihan" r={rupiah(b.total_tagihan)} />
            {Number(b.denda) > 0 && <LR l="Denda" r={rupiah(b.denda)} />}
            {Number(b.fee_loket) > 0 && <LR l="Fee loket" r={rupiah(b.fee_loket)} />}
            <LR l="TOTAL" r={rupiah(b.total_bayar)} b />
            <LR l="Metode" r={b.metode === 'tunai' ? 'Tunai' : 'Transfer'} />
            <div className="c"><span className="stamp">{b.batal ? 'BATAL' : s.detail.some((d: any) => Number(d.sisa) > 0) ? 'CICILAN' : 'LUNAS'}</span></div>
            {b.batal && <div className="c">Dibatalkan: {b.alasan_batal}</div>}
            <div className="hr" />
            <div className="c">Terima kasih</div>
            {s.no_aduan && <div className="c">Aduan WA: {s.no_aduan}</div>}
          </div>
        </div>
        <AksiCetak target={ref} nama={`struk-${b.no_struk.replace(/\//g, '-')}`}>
          {s.pelanggan.no_hp && <button className="btn green lg" onClick={wa}><Icon name="wa" /> Kirim WA</button>}
          <button className="btn lg" onClick={() => navigate('/loket')}><Icon name="store" /> Loket</button>
        </AksiCetak>
        {hasRole('administrator') && !b.batal && (
          <div className="no-print" style={{ textAlign: 'center', marginTop: 20 }}><button className="btn ghost red" style={{ color: 'var(--red)' }} onClick={batal}>Batalkan pembayaran</button></div>
        )}
      </div>
    </>
  )
}

export function TesCetak() {
  usePrintReceipt()
  const { org, profile } = useAuth()
  const ref = useRef<HTMLDivElement>(null)
  return (
    <>
      <PageBar title="Tes Cetak" />
      <div className="content">
        <div className="receipt-area">
          <div className="receipt" ref={ref}>
            <Kop org={org} />
            <div className="c b">TES PRINTER</div>
            <LR l="Tanggal" r={tanggalJam(new Date())} />
            <LR l="Petugas" r={profile?.nama} />
            <div className="hr" />
            <LR l="Kiri" r="Kanan" />
            <LR l="Rp 1.234.567" r="12,345 m3" b />
            <div className="c">0123456789 ABCDEFGHIJ</div>
            <div className="c"><span className="stamp">OK</span></div>
            <div className="hr" />
            <div className="c">Lebar kertas 58mm</div>
          </div>
        </div>
        <AksiCetak target={ref} nama="tes-printer" />
      </div>
    </>
  )
}

export function CetakTagihan({ params }: { params: Record<string, string> }) {
  usePrintReceipt()
  const { org, settings } = useAuth()
  const ref = useRef<HTMLDivElement>(null)
  const state = useAsync(async () => ({
    p: await q<any>(supabase.from('v_pelanggan').select('*').eq('id', params.id).single()),
    t: await rpc<any[]>('tagihan_terbuka', { p_pelanggan: params.id }),
  }), [params.id])
  if (!settings?.cetak_belum_lunas) return <><PageBar title="Cetak tagihan" /><div className="content"><ErrorBox error="Cetak tagihan belum lunas dinonaktifkan di Setting" /></div></>
  if (!state.data) return <><PageBar title="Cetak tagihan" />{state.error ? <ErrorBox error={state.error} /> : <Spinner />}</>
  const { p, t } = state.data
  const total = t.reduce((s, x) => s + Number(x.sisa) + Number(x.denda), 0)
  return (
    <>
      <PageBar title="Lembar Tagihan" subtitle={p.nama} />
      <div className="content">
        <div className="receipt-area">
          <div className="receipt" ref={ref}>
            <Kop org={org} />
            <div className="c b">LEMBAR TAGIHAN AIR</div>
            <div className="c">(bukan bukti pembayaran)</div>
            <div className="hr" />
            <LR l="ID" r={p.no_pelanggan} />
            <div className="b">{p.nama}</div>
            {p.alamat && <div>{p.alamat}</div>}
            <div className="hr" />
            {t.map((x) => (
              <div key={x.id} style={{ marginBottom: 3 }}>
                <div className="b">{labelTagihan(x)}</div>
                {x.jenis !== 'saldo_awal' && <>
                  <LR l="Meter" r={`${angka(x.meter_awal)} - ${angka(x.meter_akhir)}`} />
                  <LR l="Pakai" r={`${angka(x.pemakaian)} m3`} />
                </>}
                <LR l="Tagihan" r={rupiah(x.total)} />
                {Number(x.terbayar) > 0 && <LR l="Sudah dibayar" r={rupiah(x.terbayar)} />}
                {Number(x.denda) > 0 && <LR l="Denda" r={rupiah(x.denda)} />}
                <LR l="Jatuh tempo" r={tanggal(x.jatuh_tempo)} />
              </div>
            ))}
            <div className="hr" />
            <LR l="TOTAL" r={rupiah(total)} b />
            {Number(settings?.fee_loket) > 0 && <div>+ fee loket {rupiah(settings!.fee_loket)}</div>}
            <div className="hr" />
            <div className="c">Dicetak {tanggalJam(new Date())}</div>
            {settings?.no_aduan && <div className="c">Aduan WA: {settings.no_aduan}</div>}
          </div>
        </div>
        <AksiCetak target={ref} nama={`tagihan-${p.no_pelanggan}`} />
      </div>
    </>
  )
}
