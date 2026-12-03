import { useState } from 'react'
import { AppHeader, Field, Modal, toast, toastErr } from '../components/ui'
import { Icon } from '../components/Icon'
import { useAuth } from '../lib/auth'
import { supabase, q, rpc, uploadFile, publicUrl } from '../lib/supabase'
import { tampilHp, roleLabel } from '../lib/config'
import { compressImage } from '../lib/image'

type Mode = null | 'nama' | 'email' | 'hp' | 'password'

export function Profil() {
  const { profile, reload, signOut } = useAuth()
  const [mode, setMode] = useState<Mode>(null)
  const [val, setVal] = useState('')
  const [val2, setVal2] = useState('')
  const [busy, setBusy] = useState(false)
  if (!profile) return null

  const open = (m: Mode, v = '') => { setMode(m); setVal(v); setVal2('') }

  async function simpan() {
    setBusy(true)
    try {
      if (mode === 'nama') await q(supabase.from('profiles').update({ nama: val.trim() }).eq('id', profile!.id))
      if (mode === 'email') await q(supabase.from('profiles').update({ email: val.trim() || null }).eq('id', profile!.id))
      if (mode === 'hp') {
        await rpc('ubah_no_hp_saya', { p_no_hp: val })
        toast('Nomor HP diubah. Silakan login ulang dengan nomor baru.')
        await signOut(); return
      }
      if (mode === 'password') {
        if (val.length < 6) throw new Error('Password minimal 6 karakter')
        if (val !== val2) throw new Error('Konfirmasi password tidak sama')
        const { error } = await supabase.auth.updateUser({ password: val })
        if (error) throw error
      }
      toast('Tersimpan'); setMode(null); reload()
    } catch (e) { toastErr(e) } finally { setBusy(false) }
  }

  async function gantiFoto(f: File | undefined) {
    if (!f) return
    try {
      const blob = await compressImage(f, 400, 0.8)
      const path = `avatar/${profile!.id}-${Date.now()}.jpg`
      await uploadFile('publik', path, blob)
      await q(supabase.from('profiles').update({ foto_url: publicUrl(path) }).eq('id', profile!.id))
      toast('Foto profil diperbarui'); reload()
    } catch (e) { toastErr(e) }
  }

  const items: [Mode, string, string, string][] = [
    ['nama', 'user', 'Ganti Nama Akun', profile.nama],
    ['email', 'mail', 'Ganti Email', profile.email ?? ''],
    ['hp', 'phone', 'Ganti Nomor HP', ''],
    ['password', 'lock', 'Ganti Password', ''],
  ]
  return (
    <>
      <AppHeader />
      <div className="sheet content">
        <div style={{ textAlign: 'center', paddingTop: 26 }}>
          <label style={{ display: 'inline-block', position: 'relative', cursor: 'pointer' }}>
            <div className="avatar" style={{ width: 120, height: 120, fontSize: 44, background: '#fff', color: 'var(--navy)', borderRadius: 16 }}>
              {profile.foto_url ? <img src={profile.foto_url} alt="" /> : <Icon name="user" size={80} />}
            </div>
            <span style={{ position: 'absolute', right: -40, top: 0, color: 'var(--navy-2)' }}><Icon name="camera" size={30} /></span>
            <input type="file" accept="image/*" hidden onChange={(e) => gantiFoto(e.target.files?.[0])} />
          </label>
          <div className="card-title" style={{ marginTop: 12, fontSize: 19 }}>{profile.nama}</div>
          <div className="muted">{profile.email}</div>
          <div className="muted"><Icon name="phone" size={14} /> {tampilHp(profile.no_hp)}</div>
          <div style={{ marginTop: 6 }}>{profile.roles.map((r) => <span key={r} className="role-tag">{roleLabel(r)}</span>)}</div>
        </div>
        <div className="card" style={{ marginTop: 16, padding: 0 }}>
          {items.map(([m, ic, label, v], i) => (
            <button key={m} className="row" onClick={() => open(m, v)}
              style={{ width: '100%', border: 'none', background: 'none', padding: '16px', borderTop: i ? '1px solid var(--line)' : 'none', textAlign: 'left' }}>
              <Icon name={ic} /> <span className="grow">{label}</span> <Icon name="chevron" />
            </button>
          ))}
        </div>
        <p className="muted small" style={{ textAlign: 'center' }}>Untuk menonaktifkan akun, hubungi administrator (riwayat transaksi tetap tersimpan).</p>
      </div>
      <Modal open={mode !== null} onClose={() => setMode(null)} title={items.find((x) => x[0] === mode)?.[2] ?? ''}
        footer={<><button className="btn" onClick={() => setMode(null)}>Batal</button><button className="btn primary" disabled={busy} onClick={simpan}>Simpan</button></>}>
        {mode === 'password' ? (
          <>
            <Field label="Password baru"><input type="password" value={val} onChange={(e) => setVal(e.target.value)} autoComplete="new-password" /></Field>
            <Field label="Ulangi password baru"><input type="password" value={val2} onChange={(e) => setVal2(e.target.value)} autoComplete="new-password" /></Field>
          </>
        ) : (
          <Field label={mode === 'hp' ? 'Nomor HP baru (dipakai untuk login)' : mode === 'email' ? 'Email' : 'Nama'}>
            <input value={val} onChange={(e) => setVal(e.target.value)} inputMode={mode === 'hp' ? 'tel' : mode === 'email' ? 'email' : 'text'} autoFocus />
          </Field>
        )}
      </Modal>
    </>
  )
}
