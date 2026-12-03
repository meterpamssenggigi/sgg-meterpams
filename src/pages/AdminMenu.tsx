import { AppHeader, MenuGrid } from '../components/ui'
import { useAuth } from '../lib/auth'
import { useAsync } from '../lib/hooks'
import { supabase } from '../lib/supabase'
import { perluBackup } from './Backup'

export function AdminMenu() {
  const { org } = useAuth()
  const konf = useAsync(async () => {
    const { count } = await supabase.from('catat_meter').select('id', { count: 'exact', head: true }).eq('status', 'perlu_konfirmasi')
    return count ?? 0
  }, [])
  return (
    <>
      <AppHeader />
      <div className="sheet content">
        <div style={{ height: 14 }} />
        <div className="menu-title">Halaman Akses Admin</div>
        <MenuGrid items={[
          { label: 'Panduan', icon: 'play', color: '#f44336', href: org?.panduan_url || 'https://github.com', show: Boolean(org?.panduan_url) },
          { label: 'User', icon: 'user', color: '#2e8b2e', to: '/admin/users' },
          { label: 'Konfirmasi', icon: 'bell', color: '#0b2740', to: '/admin/konfirmasi', badge: konf.data || undefined },
          { label: 'Area', icon: 'grid', color: '#1976d2', to: '/admin/area' },
          { label: 'Golongan & Tarif', icon: 'layers', color: '#6b6b6b', to: '/admin/golongan' },
          { label: 'Data Meter', icon: 'gauge', color: '#00bcd4', to: '/admin/data-meter' },
          { label: 'Setting', icon: 'settings', color: '#9c27b0', to: '/admin/setting' },
          { label: 'Import Data', icon: 'upload', color: '#795548', to: '/pelanggan/import' },
          { label: 'Backup Data', icon: 'download', color: '#00897b', to: '/admin/backup', badge: perluBackup() ? '!' : undefined },
          { label: 'Tentang Aplikasi', icon: 'info', color: '#ff9800', to: '/tentang' },
        ]} />
      </div>
    </>
  )
}
