import { useEffect, useState } from 'react'
import { Loadable, PageBar, toast, toastErr } from '../components/ui'
import { Icon } from '../components/Icon'
import { useAsync } from '../lib/hooks'
import { supabase, q, rpc } from '../lib/supabase'

export function Rute({ params }: { params: Record<string, string> }) {
  const state = useAsync(async () => ({
    area: await q<any>(supabase.from('areas').select('*').eq('id', params.area).single()),
    list: await q<any[]>(supabase.from('pelanggan').select('id,no_pelanggan,nama,alamat,urutan').eq('area_id', params.area).eq('status', 'aktif')
      .order('urutan', { ascending: true, nullsFirst: false }).order('no_pelanggan')),
  }), [params.area])
  const [list, setList] = useState<any[]>([])
  const [ubah, setUbah] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (state.data) setList(state.data.list) }, [state.data])

  function pindah(i: number, ke: number) {
    if (ke < 0 || ke >= list.length) return
    const x = [...list]; const [it] = x.splice(i, 1); x.splice(ke, 0, it); setList(x); setUbah(true)
  }
  function keNomor(i: number) {
    const v = prompt(`Pindahkan "${list[i].nama}" ke urutan nomor (1–${list.length}):`, String(i + 1))
    const n = Number(v)
    if (v && Number.isInteger(n) && n >= 1 && n <= list.length) pindah(i, n - 1)
  }
  async function simpan() {
    setBusy(true)
    try { await rpc('simpan_urutan', { p_ids: list.map((p) => p.id) }); toast('Urutan rute disimpan'); setUbah(false) } catch (e) { toastErr(e) } finally { setBusy(false) }
  }

  return (
    <>
      <PageBar title="Atur Rute Catat Meter" subtitle={state.data?.area.nama} />
      <div className="content">
        <p className="small muted" style={{ marginTop: 0 }}>Susun sesuai jalur keliling petugas. Daftar di halaman Catat Meter akan mengikuti urutan ini, dan "Simpan & Lanjut" membuka rumah berikutnya di rute.</p>
        <Loadable state={state}>{() => list.map((p, i) => (
          <div key={p.id} className="card tight row">
            <button className="num-badge soft" style={{ minWidth: 40, height: 40, fontSize: 14, border: 'none' }} onClick={() => keNomor(i)} title="Pindah ke nomor…">{i + 1}</button>
            <div className="grow"><b>{p.nama}</b> <span className="small muted">{p.no_pelanggan}</span><div className="small muted">{p.alamat}</div></div>
            <button className="icon-btn" onClick={() => pindah(i, i - 1)} disabled={i === 0} aria-label="Naik"><Icon name="chevron" className="rot-up" /></button>
            <button className="icon-btn" onClick={() => pindah(i, i + 1)} disabled={i === list.length - 1} aria-label="Turun"><Icon name="chevron" className="rot-down" /></button>
          </div>
        ))}</Loadable>
        {ubah && <div className="sticky-bottom"><button className="btn green block lg" disabled={busy} onClick={simpan}><Icon name="check" /> Simpan urutan</button></div>}
      </div>
    </>
  )
}
