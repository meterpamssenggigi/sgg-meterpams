import type { ComponentType } from 'react'
import { AuthProvider, useAuth } from './lib/auth'
import { matchRoute, navigate, useHashPath } from './lib/router'
import { supabaseConfigured } from './lib/supabase'
import type { Role } from './lib/config'
import { BottomNav, Empty, PageBar, Spinner, Toaster } from './components/ui'
import { useOnline } from './lib/hooks'
import { Icon } from './components/Icon'

import { Login } from './pages/Login'
import { Beranda } from './pages/Beranda'
import { AdminMenu } from './pages/AdminMenu'
import { Profil } from './pages/Profil'
import { CatatPeriode, CatatList } from './pages/CatatMeter'
import { Konfirmasi } from './pages/Konfirmasi'
import { DataMeter, DataMeterDetail } from './pages/DataMeter'
import { PelangganList, PelangganDetail } from './pages/Pelanggan'
import { ImportData } from './pages/Import'
import { Loket } from './pages/Loket'
import { Struk, TesCetak, CetakTagihan } from './pages/Struk'
import { KeuanganMenu, Pembayaran, PembayaranBulan, Kas, Setoran } from './pages/Keuangan'
import { Penagihan } from './pages/Penagihan'
import { Laporan } from './pages/Laporan'
import { Logs } from './pages/Logs'
import { Users } from './pages/Users'
import { Area } from './pages/Area'
import { Golongan } from './pages/Golongan'
import { Setting } from './pages/Setting'
import { Tentang } from './pages/Tentang'
import { CekTagihan } from './pages/CekTagihan'
import { Backup } from './pages/Backup'
import { Rute } from './pages/Rute'
import { Kartu } from './pages/Kartu'

type R = { path: string; el: ComponentType<{ params: Record<string, string> }>; roles?: Role[]; nav?: string; wide?: boolean }

const ADMIN: Role[] = ['administrator']
const LOKET: Role[] = ['administrator', 'keuangan', 'mitra_loket']
const KEU: Role[] = ['administrator', 'keuangan', 'laporan', 'mitra_loket']

const routes: R[] = [
  { path: '/', el: Beranda, nav: 'home' },
  { path: '/admin', el: AdminMenu, roles: ADMIN, nav: 'admin' },
  { path: '/profil', el: Profil, nav: 'profil' },
  { path: '/catat', el: CatatPeriode, roles: ['administrator', 'catat_meter'], nav: 'catat' },
  { path: '/catat/:id', el: CatatList, roles: ['administrator', 'catat_meter'] },
  { path: '/pelanggan', el: PelangganList },
  { path: '/pelanggan/kartu', el: Kartu, wide: true },
  { path: '/pelanggan/import', el: ImportData, roles: ['administrator', 'kelola_pelanggan'], wide: true },
  { path: '/pelanggan/:id', el: PelangganDetail },
  { path: '/loket', el: Loket, roles: LOKET },
  { path: '/loket/:pelanggan', el: Loket, roles: LOKET },
  { path: '/struk/:id', el: Struk, roles: [...LOKET, 'laporan', 'penagihan'] },
  { path: '/cetak-tagihan/:id', el: CetakTagihan },
  { path: '/tes-cetak', el: TesCetak },
  { path: '/keuangan', el: KeuanganMenu, roles: KEU },
  { path: '/keuangan/pembayaran', el: Pembayaran, roles: [...KEU, 'penagihan'] },
  { path: '/keuangan/pembayaran/:tahun/:bulan', el: PembayaranBulan, roles: [...KEU, 'penagihan'], wide: true },
  { path: '/keuangan/kas', el: Kas, roles: ['administrator', 'keuangan', 'laporan'], wide: true },
  { path: '/keuangan/setoran', el: Setoran, roles: KEU },
  { path: '/penagihan', el: Penagihan, roles: ['administrator', 'penagihan', 'keuangan'] },
  { path: '/laporan', el: Laporan, roles: ['administrator', 'laporan', 'keuangan'], wide: true },
  { path: '/logs', el: Logs, roles: ADMIN, wide: true },
  { path: '/admin/users', el: Users, roles: ADMIN },
  { path: '/admin/area', el: Area, roles: ADMIN },
  { path: '/admin/golongan', el: Golongan, roles: ADMIN },
  { path: '/admin/data-meter', el: DataMeter, roles: ADMIN },
  { path: '/admin/data-meter/:id', el: DataMeterDetail, roles: ADMIN, wide: true },
  { path: '/admin/setting', el: Setting, roles: ADMIN },
  { path: '/admin/konfirmasi', el: Konfirmasi, roles: ADMIN },
  { path: '/admin/backup', el: Backup, roles: ADMIN },
  { path: '/admin/rute/:area', el: Rute, roles: ['administrator', 'kelola_pelanggan'] },
  { path: '/tentang', el: Tentang },
]

function find(path: string) {
  for (const r of routes) {
    const p = matchRoute(r.path, path)
    if (p) return { r, params: p }
  }
  return null
}

function Shell() {
  const path = useHashPath()
  const { ready, session, profile, hasAny } = useAuth()
  const online = useOnline()

  if (path === '/cek') return <CekTagihan />
  if (!ready) return <div className="app"><Spinner text="Membuka aplikasi…" /></div>
  if (!session) {
    if (path !== '/login') { navigate('/login', true); return null }
    return <Login />
  }
  if (path === '/login') { navigate('/', true); return null }
  if (!profile) {
    return <div className="app"><PageBar title="Akun" back={false} /><div className="content"><Spinner text="Memuat profil…" /></div></div>
  }

  const m = find(path)
  if (!m) return <div className="app"><PageBar title="Tidak ditemukan" backTo="/" /><Empty text="Halaman tidak ditemukan" /></div>
  if (m.r.roles && !hasAny(m.r.roles)) {
    return <div className="app"><PageBar title="Akses ditolak" backTo="/" /><Empty icon="lock" text="Anda tidak memiliki akses ke halaman ini. Hubungi administrator." /></div>
  }
  const El = m.r.el
  return (
    <div className={`app ${m.r.wide ? 'wide' : ''} ${m.r.nav ? '' : 'no-nav-page'}`}>
      {!online && <div className="offline-bar no-print"><Icon name="wifiOff" size={18} /> Offline — catat meter tetap bisa disimpan dan dikirim otomatis saat online.</div>}
      <El params={m.params} key={path} />
      {m.r.nav && <BottomNav active={m.r.nav} />}
    </div>
  )
}

function BelumDiatur() {
  return (
    <div className="app"><PageBar title="Pengaturan belum lengkap" back={false} />
      <div className="content">
        <div className="card">
          <p><b>Koneksi Supabase belum diatur.</b></p>
          <p>Isi <code>VITE_SUPABASE_URL</code> dan <code>VITE_SUPABASE_ANON_KEY</code> di file <code>.env</code> (lokal)
            atau di GitHub → Settings → Secrets and variables → Actions (untuk GitHub Pages), lalu build ulang.</p>
          <p>Panduan lengkap ada di README.md.</p>
        </div>
      </div>
    </div>
  )
}

export function App() {
  return (
    <AuthProvider>
      <Toaster />
      {supabaseConfigured ? <Shell /> : <BelumDiatur />}
    </AuthProvider>
  )
}
