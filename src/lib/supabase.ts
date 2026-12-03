import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const supabaseConfigured = Boolean(url && key)

export const supabase = createClient(url || 'https://belum-diatur.supabase.co', key || 'belum-diatur', {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: 'meterpams-auth' },
})

type Res = { data: any; error: any }

/** jalankan query Supabase, lempar error bila gagal */
export async function q<T = any>(p: PromiseLike<Res>): Promise<T> {
  const { data, error } = await p
  if (error) throw error
  return data as T
}

/**
 * ambil SEMUA baris (Supabase membatasi 1.000 baris per permintaan).
 * `make` harus membuat query baru setiap kali dipanggil dan sudah diurutkan.
 */
export async function qAll<T = any>(make: () => any, pageSize = 1000): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await make().range(from, from + pageSize - 1)
    if (error) throw error
    out.push(...(data as T[]))
    if (!data || data.length < pageSize) return out
  }
}

export async function rpc<T = any>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw error
  return data as T
}

export function errMsg(e: unknown): string {
  if (!e) return 'Terjadi kesalahan'
  if (typeof e === 'string') return e
  const anyE = e as any
  const m: string = anyE.message || anyE.error_description || String(e)
  if (/Invalid login credentials/i.test(m)) return 'Nomor HP atau password salah'
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return 'Tidak ada koneksi internet'
  if (/JWT expired/i.test(m)) return 'Sesi berakhir, silakan login ulang'
  if (/row-level security/i.test(m)) return 'Anda tidak memiliki akses untuk aksi ini'
  if (/duplicate key/i.test(m)) return 'Data sudah ada (duplikat)'
  if (/violates foreign key/i.test(m)) return 'Data masih dipakai oleh data lain sehingga tidak bisa dihapus'
  return m
}

export function isNetworkError(e: unknown): boolean {
  const m = String((e as any)?.message ?? e)
  return (typeof navigator !== 'undefined' && !navigator.onLine) || /Failed to fetch|NetworkError|Load failed|fetch failed/i.test(m)
}

export async function uploadFile(bucket: string, path: string, file: Blob): Promise<string> {
  const { error } = await supabase.storage.from(bucket).upload(path, file, {
    upsert: true, contentType: (file as File).type || 'image/jpeg',
  })
  if (error) throw error
  return path
}

const signedCache = new Map<string, { url: string; exp: number }>()

export async function signedUrl(bucket: string, path: string | null | undefined): Promise<string | null> {
  if (!path) return null
  const k = bucket + '/' + path
  const hit = signedCache.get(k)
  if (hit && hit.exp > Date.now()) return hit.url
  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, 3600)
  if (error || !data) return null
  signedCache.set(k, { url: data.signedUrl, exp: Date.now() + 3000_000 })
  return data.signedUrl
}

export function publicUrl(path: string): string {
  return supabase.storage.from('publik').getPublicUrl(path).data.publicUrl
}
