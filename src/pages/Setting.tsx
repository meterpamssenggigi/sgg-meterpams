import { useEffect, useState } from 'react'
import { Field, PageBar, Tabs, toast, toastErr } from '../components/ui'
import { Icon } from '../components/Icon'
import { useAuth, type Organization, type Settings } from '../lib/auth'
import { supabase, q, uploadFile, publicUrl } from '../lib/supabase'
import { compressImage } from '../lib/image'

export function Setting() {
  const [tab, setTab] = useState<'konfig' | 'pengelola' | 'info'>('konfig')
  return (
    <>
      <PageBar title="Setting" />
      <div className="content">
        <Tabs value={tab} onChange={setTab} items={[{ key: 'konfig', label: 'Konfigurasi' }, { key: 'pengelola', label: 'Pengelola' }, { key: 'info', label: 'Informasi' }]} />
        {tab === 'konfig' ? <Konfigurasi /> : <Organisasi bagian={tab} />}
      </div>
    </>
  )
}

function Konfigurasi() {
  const { settings, reload } = useAuth()
  const [f, setF] = useState<Settings | null>(settings)
  const [busy, setBusy] = useState(false)
  useEffect(() => { setF(settings) }, [settings])
  if (!f) return null
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setF({ ...f, [k]: v })
  const num = (v: string) => Number(v.replace(/[^\d.]/g, '') || 0)

  async function save() {
    setBusy(true)
    try {
      const { ...row } = f as any
      delete row.id; delete row.updated_at
      await q(supabase.from('settings').update({ ...row, updated_at: new Date().toISOString() }).eq('id', 1))
      toast('Setting disimpan'); reload()
    } catch (e) { toastErr(e) } finally { setBusy(false) }
  }

  return (
    <>
      <div className="card">
        <div className="field-label">Penerapan Denda</div>
        <div className="grid2">
          <Field label="Nominal (Rp)"><input inputMode="numeric" value={f.denda_nominal} onChange={(e) => set('denda_nominal', num(e.target.value))} /></Field>
          <Field label="Dihitung per">
            <select value={f.denda_mode} onChange={(e) => set('denda_mode', e.target.value as Settings['denda_mode'])}>
              <option value="bulanan">bulan</option><option value="harian">hari</option>
            </select>
          </Field>
        </div>
        <label className="check"><input type="checkbox" checked={f.denda_kali_bulan} onChange={(e) => set('denda_kali_bulan', e.target.checked)} /> Denda × bulan (dikalikan jumlah bulan terlambat)</label>
        <p className="small muted" style={{ marginTop: 0 }}>
          {f.denda_mode === 'harian' ? 'Denda = nominal × jumlah hari setelah jatuh tempo.'
            : f.denda_kali_bulan ? 'Denda = nominal × jumlah bulan terlambat (telat 1 hari dihitung 1 bulan).' : 'Denda = nominal sekali bila melewati jatuh tempo.'}
        </p>
        <div className="field-label">Jatuh Tempo Pembayaran</div>
        <div className="grid2">
          <Field label="Tanggal">
            <select value={f.jatuh_tempo_tgl} onChange={(e) => set('jatuh_tempo_tgl', Number(e.target.value))}>
              {Array.from({ length: 31 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
            </select>
          </Field>
          <Field label="Bulan">
            <select value={f.jatuh_tempo_bulan} onChange={(e) => set('jatuh_tempo_bulan', e.target.value as Settings['jatuh_tempo_bulan'])}>
              <option value="bulan_ini">Bulan ini</option><option value="bulan_depan">Bulan depan</option>
            </select>
          </Field>
        </div>
        <div className="grid2">
          <Field label="Satuan catat meter"><input value={f.satuan} onChange={(e) => set('satuan', e.target.value)} /></Field>
          <Field label="Prefix nomor pelanggan"><input value={f.prefix_pelanggan} maxLength={6} onChange={(e) => set('prefix_pelanggan', e.target.value.toUpperCase())} /></Field>
        </div>
      </div>
      <div className="card">
        <label className="check"><input type="checkbox" checked={f.publik_cek_tagihan} onChange={(e) => set('publik_cek_tagihan', e.target.checked)} /> Pelanggan bisa cek tagihan sendiri (halaman publik)</label>
        <label className="check"><input type="checkbox" checked={f.wajib_foto} onChange={(e) => set('wajib_foto', e.target.checked)} /> Wajib foto saat catat meter</label>
        <label className="check"><input type="checkbox" checked={f.cetak_belum_lunas} onChange={(e) => set('cetak_belum_lunas', e.target.checked)} /> Izinkan cetak lembar tagihan belum lunas</label>
        <label className="check"><input type="checkbox" checked={Boolean(f.izinkan_cicilan)} onChange={(e) => set('izinkan_cicilan', e.target.checked)} /> Izinkan pembayaran sebagian (cicilan) di loket</label>
      </div>
      <div className="card">
        <div className="grid2">
          <Field label="PPN (%)"><input inputMode="decimal" value={f.ppn_persen} onChange={(e) => set('ppn_persen', num(e.target.value))} /></Field>
          <Field label="Fee admin loket (Rp)"><input inputMode="numeric" value={f.fee_loket} onChange={(e) => set('fee_loket', num(e.target.value))} /></Field>
        </div>
        <Field label="Batas anomali pemakaian (× rata-rata 3 bulan)" hint="Catatan di atas batas ini ditandai perlu konfirmasi admin.">
          <input inputMode="decimal" value={f.anomali_faktor} onChange={(e) => set('anomali_faktor', num(e.target.value) || 3)} />
        </Field>
        <Field label="Nomor layanan aduan (WhatsApp)">
          <div className="input-group"><span className="ig-icon" style={{ background: '#fff', color: 'var(--navy)' }}><Icon name="wa" /></span>
            <input inputMode="tel" value={f.no_aduan ?? ''} onChange={(e) => set('no_aduan', e.target.value)} /></div>
        </Field>
        <Field label="Template pesan WhatsApp tagihan" hint="Kode: {nama} {no_pelanggan} {organisasi} {periode} {pemakaian} {total} {jatuh_tempo} {tunggakan}">
          <textarea rows={8} value={f.template_wa} onChange={(e) => set('template_wa', e.target.value)} />
        </Field>
      </div>
      <button className="btn navy block lg" disabled={busy} onClick={save}><Icon name="checkCircle" /> Update</button>
      <p className="small muted" style={{ textAlign: 'center' }}>
        Perubahan setting hanya berlaku pada penerbitan tagihan baru (batalkan dan terbitkan ulang di Data Meter bila ingin diterapkan pada tagihan yang sudah terbit).
        Denda selalu dihitung saat pembayaran.
      </p>
    </>
  )
}

function Organisasi({ bagian }: { bagian: 'pengelola' | 'info' }) {
  const { org, reload } = useAuth()
  const [f, setF] = useState<Organization | null>(org)
  useEffect(() => { setF(org) }, [org])
  if (!f) return null
  const set = (k: keyof Organization, v: string) => setF({ ...f, [k]: v })
  async function save() {
    try {
      const { ...row } = f as any
      delete row.id
      await q(supabase.from('organization').update({ ...row, updated_at: new Date().toISOString() }).eq('id', 1))
      toast('Tersimpan'); reload()
    } catch (e) { toastErr(e) }
  }
  async function logo(file?: File) {
    if (!file) return
    try {
      const path = `logo/logo-${Date.now()}.png`
      await uploadFile('publik', path, await compressImage(file, 512, 0.9))
      setF({ ...f!, logo_url: publicUrl(path) }); toast('Logo diunggah, tekan Simpan')
    } catch (e) { toastErr(e) }
  }
  return (
    <div className="card">
      {bagian === 'pengelola' ? (
        <>
          <Field label="Nama organisasi"><input value={f.nama} onChange={(e) => set('nama', e.target.value)} /></Field>
          <Field label="Desa / dusun"><input value={f.area_desa} onChange={(e) => set('area_desa', e.target.value)} /></Field>
          <Field label="Alamat sekretariat"><textarea value={f.alamat ?? ''} onChange={(e) => set('alamat', e.target.value)} /></Field>
          <div className="grid2">
            <Field label="Ketua"><input value={f.ketua ?? ''} onChange={(e) => set('ketua', e.target.value)} /></Field>
            <Field label="Bendahara"><input value={f.bendahara ?? ''} onChange={(e) => set('bendahara', e.target.value)} /></Field>
          </div>
          <Field label="Sekretaris"><input value={f.sekretaris ?? ''} onChange={(e) => set('sekretaris', e.target.value)} /></Field>
          <p className="small muted">Nama pengurus dipakai pada kop & tanda tangan laporan.</p>
        </>
      ) : (
        <>
          <div className="row mb">
            <img src={f.logo_url || './icon.svg'} alt="" style={{ width: 72, height: 72, objectFit: 'contain', background: '#f4f8fb', borderRadius: 12 }} />
            <label className="btn"><Icon name="upload" size={16} /> Ganti logo<input type="file" accept="image/*" hidden onChange={(e) => logo(e.target.files?.[0])} /></label>
          </div>
          <Field label="WhatsApp bantuan (tampil di aplikasi)"><input inputMode="tel" value={f.kontak_wa ?? ''} onChange={(e) => set('kontak_wa', e.target.value)} /></Field>
          <Field label="Link grup diskusi (Telegram/WhatsApp)"><input value={f.grup_url ?? ''} onChange={(e) => set('grup_url', e.target.value)} placeholder="https://" /></Field>
          <Field label="Link video panduan"><input value={f.panduan_url ?? ''} onChange={(e) => set('panduan_url', e.target.value)} placeholder="https://youtube.com/…" /></Field>
          <Field label="Pengumuman untuk pelanggan (tampil di halaman cek tagihan)"><textarea value={f.info ?? ''} onChange={(e) => set('info', e.target.value)} /></Field>
        </>
      )}
      <button className="btn navy block" onClick={save}><Icon name="checkCircle" /> Simpan</button>
    </div>
  )
}
