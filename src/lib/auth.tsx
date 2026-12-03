import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase, q, rpc, supabaseConfigured } from './supabase'
import type { Role } from './config'

export interface Profile {
  id: string; nama: string; no_hp: string; email: string | null; foto_url: string | null
  aktif: boolean; created_at: string; roles: Role[]
}
export interface Organization {
  nama: string; area_desa: string; alamat: string | null; logo_url: string | null; kontak_wa: string | null
  grup_url: string | null; panduan_url: string | null; ketua: string | null; bendahara: string | null
  sekretaris: string | null; info: string | null
}
export interface Settings {
  denda_nominal: number; denda_mode: 'harian' | 'bulanan'; denda_kali_bulan: boolean
  jatuh_tempo_tgl: number; jatuh_tempo_bulan: 'bulan_ini' | 'bulan_depan'; satuan: string
  publik_cek_tagihan: boolean; wajib_foto: boolean; cetak_belum_lunas: boolean
  ppn_persen: number; fee_loket: number; no_aduan: string | null; anomali_faktor: number
  prefix_pelanggan: string; template_wa: string; izinkan_cicilan: boolean
}

interface AuthCtx {
  ready: boolean
  session: Session | null
  profile: Profile | null
  org: Organization | null
  settings: Settings | null
  publik: any
  hasRole: (r: Role) => boolean
  hasAny: (r: Role[]) => boolean
  reload: () => Promise<void>
  signOut: () => Promise<void>
}

const Ctx = createContext<AuthCtx>(null as unknown as AuthCtx)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false)
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [org, setOrg] = useState<Organization | null>(null)
  const [settings, setSettings] = useState<Settings | null>(null)
  const [publik, setPublik] = useState<any>(null)

  const loadUser = useCallback(async (s: Session | null) => {
    if (!s) { setProfile(null); setOrg(null); setSettings(null); return }
    try {
      const [p, o, st] = await Promise.all([
        q<Profile>(supabase.from('v_users').select('*').eq('id', s.user.id).maybeSingle()),
        q<Organization>(supabase.from('organization').select('*').eq('id', 1).maybeSingle()),
        q<Settings>(supabase.from('settings').select('*').eq('id', 1).maybeSingle()),
      ])
      if (p && !p.aktif) {
        await supabase.auth.signOut(); setProfile(null)
        alert('Akun Anda dinonaktifkan. Hubungi administrator.')
        return
      }
      setProfile(p); setOrg(o)
      setSettings(st ? { ...st, denda_nominal: Number(st.denda_nominal), fee_loket: Number(st.fee_loket),
        ppn_persen: Number(st.ppn_persen), anomali_faktor: Number(st.anomali_faktor) } : null)
      try { localStorage.setItem('meterpams-cache-user', JSON.stringify({ p, o, st })) } catch { /* abaikan */ }
    } catch {
      // offline: pakai data terakhir
      try {
        const c = JSON.parse(localStorage.getItem('meterpams-cache-user') || 'null')
        if (c?.p?.id === s.user.id) { setProfile(c.p); setOrg(c.o); setSettings(c.st) }
      } catch { /* abaikan */ }
    }
  }, [])

  useEffect(() => {
    if (!supabaseConfigured) { setReady(true); return }
    rpc('info_publik').then(setPublik).catch(() => {})
    supabase.auth.getSession().then(async ({ data }) => {
      setSession(data.session); await loadUser(data.session); setReady(true)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((ev, s) => {
      setSession(s)
      if (ev === 'SIGNED_IN' || ev === 'SIGNED_OUT' || ev === 'USER_UPDATED') loadUser(s)
    })
    return () => sub.subscription.unsubscribe()
  }, [loadUser])

  const roles = profile?.roles ?? []
  const value: AuthCtx = {
    ready, session, profile, org, settings, publik,
    hasRole: (r) => roles.includes(r),
    hasAny: (rs) => rs.some((r) => roles.includes(r)),
    reload: () => loadUser(session),
    signOut: async () => { await supabase.auth.signOut(); localStorage.removeItem('meterpams-cache-user') },
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export const useAuth = () => useContext(Ctx)
