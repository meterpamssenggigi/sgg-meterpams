import { useState } from 'react'
import { ErrorBox, Field, PageBar, Spinner, Tabs } from '../components/ui'
import { Icon } from '../components/Icon'
import { useAsync } from '../lib/hooks'
import { supabase, q, qAll } from '../lib/supabase'
import { angka, labelTagihan, nowWita, periodeLabel, rupiah, tanggal, tanggalJam, todayWita } from '../lib/format'
import { exportXlsx } from '../lib/xlsx'
import { useAuth } from '../lib/auth'
import { navigate } from '../lib/router'

type Jenis = 'catat' | 'tagihan' | 'pembayaran' | 'tunggakan' | 'tahunan' | 'kehilangan'
type Col = { key: string; label: string; type?: 'rp' | 'm3' | 'date' | 'datetime'; total?: boolean }
interface Report { judul: string; cols: Col[]; rows: Record<string, any>[] }

const fmtCell = (v: any, t?: Col['type']) =>
  t === 'rp' ? rupiah(v) : t === 'm3' ? angka(v) : t === 'date' ? tanggal(v) : t === 'datetime' ? tanggalJam(v) : v ?? ''

export function Laporan() {
  const { org } = useAuth()
  const now = nowWita()
  const [jenis, setJenis] = useState<Jenis>('tagihan')
  const [periodeId, setPeriodeId] = useState('')
  const [dari, setDari] = useState(`${now.tahun}-${String(now.bulan).padStart(2, '0')}-01`)
  const [sampai, setSampai] = useState(todayWita())
  const [area, setArea] = useState('')

  const opsi = useAsync(async () => ({
    periode: await q<any[]>(supabase.from('periode').select('*').order('tahun', { ascending: false }).order('bulan', { ascending: false })),
    areas: await q<any[]>(supabase.from('areas').select('id,nama').order('nama')),
  }), [])
  const pid = periodeId || opsi.data?.periode[0]?.id || ''

  const rep = useAsync<Report | null>(async () => {
    if (jenis === 'catat' || jenis === 'tagihan') {
      if (!pid) return null
      const per = opsi.data!.periode.find((p) => p.id === pid)
      const label = per ? periodeLabel(per.tahun, per.bulan) : ''
      if (jenis === 'catat') {
        const d = await qAll<any>(() => { let qq = supabase.from('v_catat_meter').select('*').eq('periode_id', pid).order('no_pelanggan'); if (area) qq = qq.eq('area_id', area); return qq })
        return { judul: `Rekap Catat Meter ${label}`, cols: [
          { key: 'no_pelanggan', label: 'No.' }, { key: 'pelanggan_nama', label: 'Nama' }, { key: 'area_nama', label: 'Area' },
          { key: 'meter_awal', label: 'Awal', type: 'm3' }, { key: 'meter_akhir', label: 'Akhir', type: 'm3' },
          { key: 'pemakaian', label: 'Pakai (m³)', type: 'm3', total: true }, { key: 'status', label: 'Status' },
          { key: 'petugas_nama', label: 'Petugas' }, { key: 'dicatat_at', label: 'Waktu', type: 'datetime' }, { key: 'catatan', label: 'Catatan' },
        ], rows: d }
      }
      const d = await qAll<any>(() => { let qq = supabase.from('v_tagihan').select('*').eq('periode_id', pid).neq('status', 'batal').order('no_pelanggan'); if (area) qq = qq.eq('area_id', area); return qq })
      return { judul: `Rekap Tagihan ${label}`, cols: [
        { key: 'no_pelanggan', label: 'No.' }, { key: 'pelanggan_nama', label: 'Nama' }, { key: 'jenis_label', label: 'Jenis' },
        { key: 'pemakaian', label: 'Pakai (m³)', type: 'm3', total: true },
        { key: 'biaya_air', label: 'Biaya air', type: 'rp', total: true }, { key: 'biaya_non_air', label: 'Non air', type: 'rp', total: true },
        { key: 'biaya_lain', label: 'Lain', type: 'rp', total: true }, { key: 'ppn', label: 'PPN', type: 'rp', total: true },
        { key: 'total', label: 'Total', type: 'rp', total: true }, { key: 'terbayar', label: 'Terbayar', type: 'rp', total: true },
        { key: 'sisa', label: 'Sisa', type: 'rp', total: true },
        { key: 'status_label', label: 'Status' }, { key: 'lunas_at', label: 'Tgl lunas', type: 'datetime' },
      ], rows: d.map((t) => ({ ...t, jenis_label: t.jenis === 'saldo_awal' ? labelTagihan(t) : 'Air',
        status_label: t.status === 'lunas' ? 'Lunas' : Number(t.terbayar) > 0 ? 'Sebagian' : 'Belum lunas' })) }
    }
    if (jenis === 'pembayaran') {
      const d = await qAll<any>(() => { let qq = supabase.from('v_pembayaran').select('*').eq('batal', false).gte('tanggal', dari).lte('tanggal', sampai).order('dibayar_at').order('id'); if (area) qq = qq.eq('area_id', area); return qq })
      return { judul: `Pembayaran ${tanggal(dari)} – ${tanggal(sampai)}`, cols: [
        { key: 'dibayar_at', label: 'Waktu', type: 'datetime' }, { key: 'no_struk', label: 'No. struk' }, { key: 'no_pelanggan', label: 'No.' },
        { key: 'pelanggan_nama', label: 'Nama' }, { key: 'periode_dibayar', label: 'Periode' }, { key: 'total_tagihan', label: 'Tagihan', type: 'rp', total: true },
        { key: 'denda', label: 'Denda', type: 'rp', total: true }, { key: 'fee_loket', label: 'Fee', type: 'rp', total: true },
        { key: 'total_bayar', label: 'Total', type: 'rp', total: true }, { key: 'metode', label: 'Metode' }, { key: 'petugas_nama', label: 'Petugas' },
      ], rows: d }
    }
    if (jenis === 'tunggakan') {
      const d = await qAll<any>(() => { let qq = supabase.from('v_tunggakan').select('*').order('total_tunggakan', { ascending: false }).order('pelanggan_id'); if (area) qq = qq.eq('area_id', area); return qq })
      return { judul: `Daftar Tunggakan per ${tanggal(todayWita())}`, cols: [
        { key: 'no_pelanggan', label: 'No.' }, { key: 'nama', label: 'Nama' }, { key: 'alamat', label: 'Alamat' }, { key: 'no_hp', label: 'HP' },
        { key: 'jumlah_bulan', label: 'Bulan', total: true }, { key: 'total_tunggakan', label: 'Tunggakan', type: 'rp', total: true },
        { key: 'jatuh_tempo_tertua', label: 'Tempo tertua', type: 'date' },
      ], rows: d }
    }
    if (jenis === 'kehilangan') {
      const d = await q<any[]>(supabase.from('v_kehilangan_air').select('*').order('tahun').order('bulan'))
      return { judul: 'Kehilangan Air (meter induk vs meter pelanggan)', cols: [
        { key: 'periode', label: 'Periode' }, { key: 'produksi', label: 'Air keluar (m³)', type: 'm3', total: true },
        { key: 'terjual', label: 'Terjual (m³)', type: 'm3', total: true }, { key: 'hilang', label: 'Hilang (m³)', type: 'm3', total: true },
        { key: 'persen', label: 'Hilang (%)' }, { key: 'tercatat', label: 'Pelanggan tercatat' },
      ], rows: d.map((r) => {
        const hilang = Number(r.produksi) - Number(r.terjual)
        return { ...r, periode: periodeLabel(r.tahun, r.bulan), hilang, persen: Number(r.produksi) > 0 ? angka((hilang / Number(r.produksi)) * 100, 1) + '%' : '-' }
      }) }
    }
    // tahunan: data aplikasi ini + rekap dari aplikasi lama (dipakai hanya untuk bulan yang belum ada datanya di sini)
    const [per, bayar, hist] = await Promise.all([
      q<any[]>(supabase.from('v_rekap_periode').select('tahun,bulan,total_m3,total_tagihan,tercatat')),
      q<any[]>(supabase.from('v_rekap_pembayaran_bulanan').select('*')),
      q<any[]>(supabase.from('rekap_historis').select('*')),
    ])
    const key = (t: number, b: number) => t * 100 + b
    const bulanSet = new Set([...per, ...bayar, ...hist].map((x) => key(x.tahun, x.bulan)))
    const bulanan = [...bulanSet].sort().map((k) => {
      const t = Math.floor(k / 100), b = k % 100
      const p = per.find((x) => x.tahun === t && x.bulan === b), y = bayar.find((x) => x.tahun === t && x.bulan === b)
      const h = hist.find((x) => x.tahun === t && x.bulan === b)
      const pakaiBaru = Boolean(p && (Number(p.total_m3) || Number(p.total_tagihan))), bayarBaru = Boolean(y)
      return {
        tahun: t, bulan: b, sumber: pakaiBaru || bayarBaru ? (h ? 'gabungan' : 'aplikasi ini') : 'aplikasi lama',
        m3: pakaiBaru ? Number(p.total_m3) : Number(h?.total_m3 ?? 0),
        tagihan: pakaiBaru ? Number(p.total_tagihan) : Number(h?.total_tagihan ?? 0),
        transaksi: bayarBaru ? Number(y.jumlah) : Number(h?.transaksi ?? 0),
        bayar: bayarBaru ? Number(y.total) : Number(h?.total_bayar ?? 0),
        denda: bayarBaru ? Number(y.denda) : 0,
      }
    })
    const tahunList = [...new Set(bulanan.map((r) => r.tahun))]
    const rows = tahunList.map((t) => {
      const xs = bulanan.filter((r) => r.tahun === t)
      const sum = (k: 'm3' | 'tagihan' | 'transaksi' | 'bayar' | 'denda') => xs.reduce((s, r) => s + r[k], 0)
      return { label: `Tahun ${t}`, m3: sum('m3'), tagihan: sum('tagihan'), transaksi: sum('transaksi'), bayar: sum('bayar'), denda: sum('denda'), sumber: '' }
    })
    return { judul: 'Perbandingan Tahunan', cols: [
      { key: 'label', label: 'Tahun / bulan' }, { key: 'm3', label: 'Pemakaian (m³)', type: 'm3' }, { key: 'tagihan', label: 'Tagihan terbit', type: 'rp' },
      { key: 'transaksi', label: 'Transaksi' }, { key: 'bayar', label: 'Uang diterima', type: 'rp' }, { key: 'denda', label: 'Denda', type: 'rp' },
      { key: 'sumber', label: 'Sumber data' },
    ], rows: [...rows, ...bulanan.map((r) => ({ ...r, label: periodeLabel(r.tahun, r.bulan, true) }))] }
  }, [jenis, pid, dari, sampai, area, opsi.data])

  function exportFile() {
    const r = rep.data
    if (!r) return
    exportXlsx(r.judul.replace(/[^\w\- ]+/g, '').replace(/\s+/g, '-').toLowerCase(), [{
      name: r.judul.slice(0, 31), rows: r.rows.map((row) => Object.fromEntries(r.cols.map((c) => [c.label, c.type === 'rp' || c.type === 'm3' ? Number(row[c.key] ?? 0) : c.type === 'datetime' && row[c.key] ? tanggalJam(row[c.key]) : row[c.key] ?? '']))),
    }])
  }

  const r = rep.data
  return (
    <>
      <PageBar title="Laporan" right={<>
        <button className="icon-btn light" onClick={exportFile} title="Export Excel"><Icon name="download" /></button>
        <button className="icon-btn light" onClick={() => window.print()} title="Cetak / simpan PDF"><Icon name="printer" /></button>
      </>} />
      <div className="content">
        <div className="no-print">
          <Tabs value={jenis} onChange={setJenis} items={[
            { key: 'tagihan', label: 'Tagihan' }, { key: 'catat', label: 'Catat' }, { key: 'pembayaran', label: 'Bayar' },
            { key: 'tunggakan', label: 'Tunggak' }, { key: 'tahunan', label: 'Tahunan' }, { key: 'kehilangan', label: 'Hilang' },
          ]} />
          <div className="card">
            <div className="grid2">
              {(jenis === 'catat' || jenis === 'tagihan') && (
                <Field label="Periode"><select value={pid} onChange={(e) => setPeriodeId(e.target.value)}>
                  {(opsi.data?.periode ?? []).map((p) => <option key={p.id} value={p.id}>{periodeLabel(p.tahun, p.bulan)}</option>)}</select></Field>
              )}
              {jenis === 'pembayaran' && <>
                <Field label="Dari"><input type="date" value={dari} onChange={(e) => setDari(e.target.value)} /></Field>
                <Field label="Sampai"><input type="date" value={sampai} onChange={(e) => setSampai(e.target.value)} /></Field>
              </>}
              {jenis !== 'tahunan' && jenis !== 'kehilangan' && (opsi.data?.areas.length ?? 0) > 1 && (
                <Field label="Area"><select value={area} onChange={(e) => setArea(e.target.value)}><option value="">Semua</option>{opsi.data!.areas.map((a) => <option key={a.id} value={a.id}>{a.nama}</option>)}</select></Field>
              )}
            </div>
            <button className="btn sm ghost" style={{ padding: 0 }} onClick={() => navigate('/keuangan/kas')}><Icon name="chart" size={16} /> Laporan kas (pemasukan & pengeluaran) →</button>
          </div>
        </div>
        {rep.error ? <ErrorBox error={rep.error} onRetry={rep.reload} /> : rep.loading && !r ? <Spinner /> : r && (
          <>
            <div className="print-only"><h2 style={{ marginBottom: 0 }}>{org?.nama}</h2><div>{org?.area_desa}</div></div>
            <h2>{r.judul} <span className="muted small">({r.rows.length} baris)</span></h2>
            <div className="table-wrap">
              <table className="tbl">
                <thead><tr><th>#</th>{r.cols.map((c) => <th key={c.key} className={c.type === 'rp' || c.type === 'm3' ? 'num' : ''}>{c.label}</th>)}</tr></thead>
                <tbody>{r.rows.map((row, i) => (
                  <tr key={i}><td>{i + 1}</td>{r.cols.map((c) => <td key={c.key} className={c.type === 'rp' || c.type === 'm3' ? 'num' : ''}>{fmtCell(row[c.key], c.type)}</td>)}</tr>
                ))}</tbody>
                {r.cols.some((c) => c.total) && (
                  <tfoot><tr><td>Σ</td>{r.cols.map((c) => <td key={c.key} className={c.type ? 'num' : ''}>{c.total ? fmtCell(r.rows.reduce((s, x) => s + Number(x[c.key] ?? 0), 0), c.type) : ''}</td>)}</tr></tfoot>
                )}
              </table>
            </div>
            <div className="print-only" style={{ marginTop: 30 }}>
              <div>Dicetak {tanggalJam(new Date())}</div>
              <div className="row between" style={{ marginTop: 20 }}><div style={{ textAlign: 'center' }}>Ketua<br /><br /><br />{org?.ketua ?? '(..................)'}</div><div style={{ textAlign: 'center' }}>Bendahara<br /><br /><br />{org?.bendahara ?? '(..................)'}</div></div>
            </div>
          </>
        )}
      </div>
    </>
  )
}
