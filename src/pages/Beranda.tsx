import { useEffect } from 'react'
import { AppHeader, MenuGrid, Stat } from '../components/ui'
import { Icon } from '../components/Icon'
import { useAuth } from '../lib/auth'
import { useAsync } from '../lib/hooks'
import { rpc } from '../lib/supabase'
import { angka, periodeLabel, rupiah } from '../lib/format'
import { navigate } from '../lib/router'
import { perluBackup } from './Backup'

export function Beranda() {
  const { hasAny, hasRole } = useAuth()
  const dash = useAsync(() => rpc<any>('dashboard_ringkas'), [])
  useEffect(() => {
    const on = () => dash.reload()
    window.addEventListener('muat-ulang', on)
    return () => window.removeEventListener('muat-ulang', on)
  }, [dash.reload])
  const d = dash.data
  const lihatUang = hasAny(['administrator', 'keuangan', 'laporan', 'mitra_loket'])

  return (
    <>
      <AppHeader />
      <div className="sheet content">
        <div style={{ height: 14 }} />
        {d?.perlu_konfirmasi > 0 && hasRole('administrator') && (
          <button className="banner" style={{ width: '100%', border: 'none', textAlign: 'left' }} onClick={() => navigate('/admin/konfirmasi')}>
            <Icon name="alert" className="ico" /> <span className="grow">{d.perlu_konfirmasi} catatan meter perlu dikonfirmasi</span><Icon name="chevron" />
          </button>
        )}
        {hasRole('administrator') && perluBackup() && (
          <button className="banner blue" style={{ width: '100%', border: 'none', textAlign: 'left' }} onClick={() => navigate('/admin/backup')}>
            <Icon name="download" className="ico" /> <span className="grow">Sudah lebih dari 30 hari belum backup data. Unduh backup sekarang.</span><Icon name="chevron" />
          </button>
        )}
        {d && (
          <div className="stats">
            <Stat label={d.periode ? `Catat ${periodeLabel(d.periode.tahun, d.periode.bulan, true)}` : 'Catat meter'}
              value={`${d.tercatat}/${d.pelanggan_aktif}`} sub={`${angka(d.total_m3)} m³`} />
            {lihatUang && <Stat label="Tagihan periode" value={rupiah(d.tagihan_periode)} />}
            {lihatUang && <Stat label="Terbayar bulan ini" value={rupiah(d.bayar_bulan_ini)} sub={`${d.transaksi_bulan_ini} transaksi`} tone="green" />}
            <Stat label="Pelanggan menunggak" value={d.menunggak} tone={d.menunggak ? 'red' : undefined} />
          </div>
        )}
        <div className="menu-title">Halaman Akses Operator</div>
        <MenuGrid items={[
          { label: 'Keuangan', icon: 'book', color: '#0b2740', to: '/keuangan', show: hasAny(['administrator', 'keuangan', 'laporan', 'mitra_loket']) },
          { label: 'Data Pelanggan', icon: 'users', color: '#7c4dff', to: '/pelanggan' },
          { label: 'Catat Meter', icon: 'gauge', color: '#0a84e0', to: '/catat', show: hasAny(['administrator', 'catat_meter']) },
          { label: 'Loket', icon: 'store', color: '#464646', to: '/loket', show: hasAny(['administrator', 'keuangan', 'mitra_loket']) },
          { label: 'Laporan', icon: 'chart', color: '#e01e1e', to: '/laporan', show: hasAny(['administrator', 'laporan', 'keuangan']) },
          { label: 'Penagihan', icon: 'send', color: '#9c27b0', to: '/penagihan', badge: d?.menunggak || undefined, show: hasAny(['administrator', 'penagihan', 'keuangan']) },
          { label: 'Log Perubahan', icon: 'history', color: '#161e26', to: '/logs', show: hasRole('administrator') },
          { label: 'Pengguna Aplikasi', icon: 'user', color: '#4caf50', to: '/admin/users', show: hasRole('administrator') },
          { label: 'Tes Cetak', icon: 'printer', color: '#ff9800', to: '/tes-cetak', show: hasAny(['administrator', 'keuangan', 'mitra_loket']) },
        ]} />
      </div>
    </>
  )
}
