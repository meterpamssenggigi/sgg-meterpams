import { PageBar } from '../components/ui'
import { APP_VERSION } from '../lib/config'
import { useAuth } from '../lib/auth'

export function Tentang() {
  const { org } = useAuth()
  return (
    <>
      <PageBar title="Tentang Aplikasi" />
      <div className="content">
        <div className="card" style={{ textAlign: 'center' }}>
          <img src="./icon.svg" alt="" style={{ width: 96 }} />
          <div className="card-title" style={{ marginTop: 8 }}>MeterPAMS Web</div>
          <div className="muted small">versi {APP_VERSION}</div>
        </div>
        <div className="card">
          <p>Aplikasi pengelolaan sarana air bersih swadaya masyarakat berbasis web untuk <b>{org?.nama}</b> ({org?.area_desa}):
            data pelanggan, golongan & tarif bertingkat, catat meter (bisa offline), penerbitan tagihan, loket pembayaran
            dengan struk thermal, laporan keuangan, dan penagihan tunggakan.</p>
          <p>Data tersimpan di Supabase (PostgreSQL) dengan pembatasan akses per peran pengguna. Semua perubahan penting tercatat di Log Perubahan.</p>
          <p className="muted small">Dibangun dengan React + Vite, di-hosting di GitHub Pages.</p>
        </div>
      </div>
    </>
  )
}
