import { supabase, uploadFile, isNetworkError } from './supabase'

// Antrean catat meter saat offline (IndexedDB). Disinkronkan otomatis ketika online.
export interface AntreanCatat {
  client_id: string
  periode_id: string
  pelanggan_id: string
  catat_id?: string | null
  label: string
  meter_akhir: number
  ganti_meter: boolean
  meter_lama_akhir: number | null
  meter_baru_awal: number | null
  catatan: string | null
  foto?: Blob | null
  dibuat: number
  error?: string
}

const DB = 'meterpams', STORE = 'antrean_catat'

function openDb(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1)
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'client_id' })
    r.onsuccess = () => res(r.result)
    r.onerror = () => rej(r.error)
  })
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb()
  return new Promise((res, rej) => {
    const t = db.transaction(STORE, mode)
    const req = fn(t.objectStore(STORE))
    req.onsuccess = () => res(req.result)
    req.onerror = () => rej(req.error)
  })
}

export const antrean = {
  simpan: (a: AntreanCatat) => tx('readwrite', (s) => s.put(a)),
  hapus: (id: string) => tx('readwrite', (s) => s.delete(id)),
  semua: () => tx<AntreanCatat[]>('readonly', (s) => s.getAll() as IDBRequest<AntreanCatat[]>),
}

export function newId(): string {
  return crypto.randomUUID ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0; return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16)
    })
}

/** kirim satu catatan ke Supabase (insert atau update) */
export async function kirimCatat(a: AntreanCatat): Promise<void> {
  let foto_path: string | undefined
  if (a.foto) {
    foto_path = `${a.periode_id}/${a.pelanggan_id}-${Date.now()}.jpg`
    await uploadFile('foto-meter', foto_path, a.foto)
  }
  const payload: Record<string, unknown> = {
    meter_akhir: a.meter_akhir,
    ganti_meter: a.ganti_meter,
    meter_lama_akhir: a.ganti_meter ? a.meter_lama_akhir : null,
    meter_baru_awal: a.ganti_meter ? a.meter_baru_awal : null,
    catatan: a.catatan || null,
    ...(foto_path ? { foto_path } : {}),
  }
  let catatId = a.catat_id
  if (!catatId) {
    const { error } = await supabase.from('catat_meter').insert({
      ...payload, periode_id: a.periode_id, pelanggan_id: a.pelanggan_id, client_id: a.client_id,
    })
    if (!error) return
    if (error.code !== '23505') throw error
    if (/client_id/.test(error.message)) return // sudah pernah terkirim
    const { data } = await supabase.from('catat_meter').select('id')
      .eq('periode_id', a.periode_id).eq('pelanggan_id', a.pelanggan_id).maybeSingle()
    catatId = data?.id
    if (!catatId) throw error
  }
  // status dievaluasi ulang oleh database bila angka berubah
  const { error } = await supabase.from('catat_meter').update(payload).eq('id', catatId)
  if (error) throw error
}

let syncing = false

/** kirim semua antrean; kembalikan jumlah yang berhasil & gagal */
export async function sinkronAntrean(): Promise<{ ok: number; gagal: number }> {
  if (syncing || !navigator.onLine) return { ok: 0, gagal: 0 }
  syncing = true
  let ok = 0, gagal = 0
  try {
    for (const a of await antrean.semua()) {
      try {
        await kirimCatat(a); await antrean.hapus(a.client_id); ok++
      } catch (e) {
        if (isNetworkError(e)) break
        gagal++
        await antrean.simpan({ ...a, error: (e as any)?.message ?? String(e) })
      }
    }
  } finally {
    syncing = false
  }
  window.dispatchEvent(new Event('antrean-berubah'))
  return { ok, gagal }
}
