import { useEffect, useState, type ReactNode } from 'react'
import { Icon } from './Icon'
import { goBack, navigate } from '../lib/router'
import { useAuth } from '../lib/auth'
import { tampilHp } from '../lib/config'
import { errMsg } from '../lib/supabase'
import { BULAN_PENDEK } from '../lib/format'

// ---------------------------------------------------------------- Toast
type ToastItem = { id: number; text: string; type: 'ok' | 'err' | 'info' }
let toastId = 0
const listeners = new Set<(t: ToastItem) => void>()

export function toast(text: string, type: ToastItem['type'] = 'ok') {
  const t = { id: ++toastId, text, type }
  listeners.forEach((l) => l(t))
}
export const toastErr = (e: unknown) => toast(errMsg(e), 'err')

export function Toaster() {
  const [items, setItems] = useState<ToastItem[]>([])
  useEffect(() => {
    const on = (t: ToastItem) => {
      setItems((x) => [...x, t])
      setTimeout(() => setItems((x) => x.filter((i) => i.id !== t.id)), t.type === 'err' ? 6000 : 3000)
    }
    listeners.add(on)
    return () => { listeners.delete(on) }
  }, [])
  return (
    <div className="toaster no-print">
      {items.map((t) => <div key={t.id} className={`toast toast-${t.type}`}>{t.text}</div>)}
    </div>
  )
}

// ---------------------------------------------------------------- Header & navigasi
export function AppHeader() {
  const { org, profile, hasRole, reload } = useAuth()
  return (
    <header className="app-header">
      <div className="app-header-row">
        <img src={org?.logo_url || './icon.svg'} alt="" className="app-logo" />
        <div className="grow">
          <div className="app-org">{org?.nama ?? 'MeterPAMS'}</div>
          <div className="app-area">{org?.area_desa}</div>
        </div>
        <button className="avatar-btn" onClick={() => navigate('/profil')} aria-label="Profil">
          {profile?.foto_url ? <img src={profile.foto_url} alt="" /> : <Icon name="user" size={26} />}
        </button>
      </div>
      <div className="app-header-row small">
        <div className="grow">
          <div>{tampilHp(profile?.no_hp)} {hasRole('administrator') && <span className="crown"><Icon name="crown" size={15} /></span>} {profile?.nama}</div>
          <div className="muted-on-blue">{profile?.email}</div>
        </div>
        <button className="icon-btn light" onClick={() => { reload(); window.dispatchEvent(new Event('muat-ulang')); toast('Data dimuat ulang', 'info') }} aria-label="Muat ulang">
          <Icon name="refresh" />
        </button>
      </div>
    </header>
  )
}

export function PageBar({ title, subtitle, right, back = true, backTo }: {
  title: string; subtitle?: string; right?: ReactNode; back?: boolean; backTo?: string
}) {
  return (
    <div className="page-bar no-print">
      {back && (
        <button className="icon-btn light" onClick={() => (backTo ? navigate(backTo) : goBack())} aria-label="Kembali">
          <Icon name="back" />
        </button>
      )}
      <div className="grow">
        <div className="page-title">{title}</div>
        {subtitle && <div className="page-sub">{subtitle}</div>}
      </div>
      {right}
    </div>
  )
}

export function BottomNav({ active }: { active: string }) {
  const { hasRole, signOut, org } = useAuth()
  const item = (key: string, icon: string, label: string, to: string) => (
    <button className={`bn-item ${active === key ? 'active' : ''}`} onClick={() => navigate(to)}>
      <Icon name={icon} size={24} /><span>{label}</span>
    </button>
  )
  return (
    <nav className="bottom-nav no-print">
      <div className="bn-strip">
        {org?.kontak_wa ? (
          <a href={`https://wa.me/${org.kontak_wa.replace(/\D/g, '').replace(/^0/, '62')}`} target="_blank" rel="noreferrer">
            <small>WhatsApp (Bantuan)</small><span><Icon name="wa" size={14} /> {org.kontak_wa}</span>
          </a>
        ) : <span />}
        {org?.grup_url ? (
          <a href={org.grup_url} target="_blank" rel="noreferrer" className="right">
            <small>Grup Diskusi</small><span><Icon name="send" size={14} /> Buka</span>
          </a>
        ) : <span />}
      </div>
      <div className="bn-row">
        {item('home', 'home', 'Beranda', '/')}
        {item('catat', 'gauge', 'Catat Meter', '/catat')}
        {hasRole('administrator') ? (
          <button className={`bn-center ${active === 'admin' ? 'active' : ''}`} onClick={() => navigate('/admin')}>
            <Icon name="grid" size={26} /><span>Admin</span>
          </button>
        ) : <span className="bn-spacer" />}
        {item('profil', 'user', 'Profil', '/profil')}
        <button className="bn-item" onClick={async () => { if (confirm('Keluar dari aplikasi?')) { await signOut(); navigate('/login') } }}>
          <Icon name="logout" size={24} /><span>Keluar</span>
        </button>
      </div>
    </nav>
  )
}

// ---------------------------------------------------------------- Menu grid
export interface MenuItem { label: string; icon: string; color: string; to?: string; href?: string; badge?: number | string; show?: boolean }

export function MenuGrid({ items }: { items: MenuItem[] }) {
  const list = items.filter((i) => i.show !== false)
  return (
    <div className="menu-grid">
      {list.map((m, i) => (
        <button key={m.label} className="menu-card" style={{ background: m.color }}
          onClick={() => (m.href ? window.open(m.href, '_blank') : m.to && navigate(m.to))}>
          <span className="menu-no">{i + 1}</span>
          {m.badge ? <span className="menu-badge">{m.badge}</span> : null}
          <Icon name={m.icon} size={32} />
          <span className="menu-label">{m.label}</span>
        </button>
      ))}
    </div>
  )
}

// ---------------------------------------------------------------- Umum
export function Spinner({ text = 'Memuat…' }: { text?: string }) {
  return <div className="center-box"><div className="spinner" /><span>{text}</span></div>
}

export function Empty({ text = 'Belum ada data', icon = 'file' }: { text?: string; icon?: string }) {
  return <div className="center-box muted"><Icon name={icon} size={36} /><span>{text}</span></div>
}

export function ErrorBox({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <div className="error-box">
      <Icon name="alert" /> <span className="grow">{errMsg(error)}</span>
      {onRetry && <button className="btn sm" onClick={onRetry}>Coba lagi</button>}
    </div>
  )
}

/** pembungkus status muat data */
export function Loadable<T>({ state, children, empty }: {
  state: { data: T | undefined; error: unknown; loading: boolean; reload: () => void }
  children: (d: T) => ReactNode; empty?: (d: T) => boolean
}) {
  if (state.error) return <ErrorBox error={state.error} onRetry={state.reload} />
  if (state.loading && state.data === undefined) return <Spinner />
  if (state.data === undefined) return null
  if (empty && empty(state.data)) return <Empty />
  return <>{children(state.data)}</>
}

export function Modal({ open, title, onClose, children, footer, wide }: {
  open: boolean; title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean
}) {
  useEffect(() => {
    if (!open) return
    const on = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', on)
    document.body.classList.add('modal-open')
    return () => { document.removeEventListener('keydown', on); document.body.classList.remove('modal-open') }
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="modal-back no-print" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-label={title}>
        <div className="modal-head">
          <div className="grow modal-title">{title}</div>
          <button className="icon-btn" onClick={onClose} aria-label="Tutup"><Icon name="x" /></button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  )
}

export function Field({ label, children, hint, className }: { label: string; children: ReactNode; hint?: ReactNode; className?: string }) {
  return (
    <label className={`field ${className ?? ''}`}>
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  )
}

export function Fab({ onClick, icon = 'plus', label = 'Tambah' }: { onClick: () => void; icon?: string; label?: string }) {
  return <button className="fab no-print" onClick={onClick} aria-label={label}><Icon name={icon} size={28} /></button>
}

export function SearchBox({ value, onChange, placeholder = 'Cari…' }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <div className="search-box">
      <Icon name="search" />
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} type="search" />
    </div>
  )
}

export function Chip({ active, onClick, children }: { active?: boolean; onClick?: () => void; children: ReactNode }) {
  return (
    <button type="button" className={`chip ${active ? 'active' : ''}`} onClick={onClick}>
      <span className="chip-dot">{active && <Icon name="check" size={14} stroke={3} />}</span>{children}
    </button>
  )
}

export function Tabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: { key: T; label: string }[] }) {
  return (
    <div className="tabs no-print">
      {items.map((i) => (
        <button key={i.key} className={`tab ${value === i.key ? 'active' : ''}`} onClick={() => onChange(i.key)}>{i.label}</button>
      ))}
    </div>
  )
}

export function YearTabs({ items, value, onChange }: {
  items: { tahun: number; badge?: number | string; sub?: string }[]; value: number; onChange: (t: number) => void
}) {
  return (
    <div className="year-tabs no-print">
      {items.map((y) => (
        <button key={y.tahun} className={`year-tab ${value === y.tahun ? 'active' : ''}`} onClick={() => onChange(y.tahun)}>
          <span className="year-num">{y.tahun}</span>
          {y.badge !== undefined && <span className="year-badge">{y.badge}</span>}
          {y.sub && <span className="year-sub">{y.sub}</span>}
        </button>
      ))}
    </div>
  )
}

/** grafik batang per bulan: batang hijau = target/maks, biru = nilai */
export function MonthBars({ data, height = 140 }: { data: { bulan: number; value: number; target?: number }[]; height?: number }) {
  const max = Math.max(1, ...data.map((d) => Math.max(d.target ?? 0, d.value)))
  return (
    <div className="month-bars" style={{ height: height + 22 }}>
      {data.map((d) => {
        const t = d.target ?? max
        return (
          <div key={d.bulan} className="mb-col" title={`${BULAN_PENDEK[d.bulan - 1]}: ${d.value}`}>
            <div className="mb-track" style={{ height: (t / max) * height }}>
              <div className="mb-fill" style={{ height: `${Math.min(100, (d.value / Math.max(t, 1)) * 100)}%` }} />
            </div>
            <span className="mb-label">{BULAN_PENDEK[d.bulan - 1]}</span>
          </div>
        )
      })}
    </div>
  )
}

/** grafik batang horizontal sederhana */
export function HBars({ data, format = (n: number) => String(n) }: { data: { label: string; value: number }[]; format?: (n: number) => string }) {
  const max = Math.max(1, ...data.map((d) => d.value))
  return (
    <div className="hbars">
      {data.map((d, i) => (
        <div key={i} className="hb-row">
          <span className="hb-label">{d.label}</span>
          <span className="hb-track"><span className="hb-fill" style={{ width: `${(d.value / max) * 100}%` }} /></span>
          <span className="hb-val">{format(d.value)}</span>
        </div>
      ))}
    </div>
  )
}

export function StatusPill({ status }: { status: string }) {
  const map: Record<string, [string, string]> = {
    publish: ['Publish', 'green'], draft: ['Draft', 'gray'], ditutup: ['Ditutup', 'navy'],
    lunas: ['Lunas', 'green'], belum_lunas: ['Belum lunas', 'red'], batal: ['Batal', 'gray'], sebagian: ['Dibayar sebagian', 'orange'],
    ok: ['OK', 'green'], perlu_konfirmasi: ['Perlu konfirmasi', 'orange'], dikonfirmasi: ['Dikonfirmasi', 'blue'],
    ditolak: ['Ditolak', 'red'], aktif: ['Aktif', 'green'], nonaktif: ['Nonaktif', 'gray'], putus: ['Putus', 'red'],
    diingatkan: ['Diingatkan', 'blue'], janji_bayar: ['Janji bayar', 'orange'], putus_sementara: ['Putus sementara', 'red'],
    lainnya: ['Lainnya', 'gray'],
  }
  const [label, color] = map[status] ?? [status, 'gray']
  return <span className={`pill pill-${color}`}>{label}</span>
}

export function Stat({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: string }) {
  return (
    <div className={`stat ${tone ? 'stat-' + tone : ''}`}>
      <span className="stat-label">{label}</span>
      <span className="stat-value">{value}</span>
      {sub && <span className="stat-sub">{sub}</span>}
    </div>
  )
}

export function Photo({ url, alt = 'Foto' }: { url: string | null; alt?: string }) {
  const [open, setOpen] = useState(false)
  if (!url) return null
  return (
    <>
      <img src={url} alt={alt} className="thumb" onClick={() => setOpen(true)} />
      {open && (
        <div className="modal-back" onClick={() => setOpen(false)}>
          <img src={url} alt={alt} className="photo-full" />
        </div>
      )}
    </>
  )
}
