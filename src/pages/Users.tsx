import { useMemo, useState } from 'react'
import { Chip, Fab, Field, Loadable, Modal, PageBar, SearchBox, toast, toastErr } from '../components/ui'
import { Icon } from '../components/Icon'
import { useAsync } from '../lib/hooks'
import { supabase, q, rpc } from '../lib/supabase'
import { ROLES, roleLabel, tampilHp, type Role } from '../lib/config'
import { tanggalJam } from '../lib/format'
import { useAuth } from '../lib/auth'

interface U { id: string; nama: string; no_hp: string; email: string | null; foto_url: string | null; aktif: boolean; created_at: string; roles: Role[] }

export function Users() {
  const { profile } = useAuth()
  const state = useAsync(() => q<U[]>(supabase.from('v_users').select('*').order('created_at')), [])
  const [cari, setCari] = useState('')
  const [aktif, setAktif] = useState(true)
  const [pengelola, setPengelola] = useState(true)
  const [edit, setEdit] = useState<Partial<U> | null>(null)
  const [reset, setReset] = useState<U | null>(null)

  const list = useMemo(() => (state.data ?? []).filter((u) =>
    u.aktif === aktif && (!pengelola || u.roles.length > 0) &&
    (!cari || (u.nama + u.no_hp + (u.email ?? '')).toLowerCase().includes(cari.toLowerCase()))), [state.data, cari, aktif, pengelola])

  return (
    <>
      <PageBar title="User Akun" subtitle="Pengelola & petugas" />
      <div className="content">
        <div className="row">
          <SearchBox value={cari} onChange={setCari} placeholder="Cari nama / nomor HP" />
          <div className="right small muted">Hasil<br /><b className="blue">{list.length}</b></div>
        </div>
        <div className="chips">
          <Chip active={aktif} onClick={() => setAktif(true)}>Aktif</Chip>
          <Chip active={!aktif} onClick={() => setAktif(false)}>Non Aktif</Chip>
          <span className="grow" />
          <Chip active={!pengelola} onClick={() => setPengelola(false)}>Semua</Chip>
          <Chip active={pengelola} onClick={() => setPengelola(true)}>Pengelola</Chip>
        </div>
        <Loadable state={state}>{() => list.map((u, i) => (
          <div key={u.id} className="card click" onClick={() => setEdit(u)}>
            <div className="row top">
              <div className="avatar" style={{ background: '#fff', color: '#000', border: '2px solid #000' }}>
                {u.foto_url ? <img src={u.foto_url} alt="" /> : <Icon name="user" size={30} />}
              </div>
              <div className="grow">
                <div className="row between">
                  <div><span className="muted">{i + 1} │</span> <b>{u.nama}</b></div>
                  <div className="small muted right">{tanggalJam(u.created_at)}</div>
                </div>
                <div className="small muted">{u.email}</div>
                <div className="row between"><span>{tampilHp(u.no_hp)}</span><span className={u.aktif ? 'green' : 'red'}>{u.aktif ? 'Aktif' : 'Non aktif'}</span></div>
                <div>{u.roles.map((r) => <span key={r} className="role-tag">{r === 'administrator' && <Icon name="crown" size={13} />}{roleLabel(r)}</span>)}</div>
              </div>
            </div>
          </div>
        ))}</Loadable>
      </div>
      <Fab onClick={() => setEdit({ roles: [], aktif: true })} />
      {edit && <UserForm u={edit} self={edit.id === profile?.id} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); state.reload() }}
        onReset={() => { setReset(edit as U); setEdit(null) }} />}
      {reset && <ResetPassword u={reset} onClose={() => setReset(null)} />}
    </>
  )
}

function UserForm({ u, self, onClose, onSaved, onReset }: { u: Partial<U>; self: boolean; onClose: () => void; onSaved: () => void; onReset: () => void }) {
  const baru = !u.id
  const [f, setF] = useState({ nama: u.nama ?? '', no_hp: u.no_hp ? '0' + u.no_hp.slice(2) : '', email: u.email ?? '', password: '', roles: u.roles ?? [], aktif: u.aktif ?? true })
  const [busy, setBusy] = useState(false)
  const toggle = (r: Role) => setF({ ...f, roles: f.roles.includes(r) ? f.roles.filter((x) => x !== r) : [...f.roles, r] })

  async function save() {
    setBusy(true)
    try {
      if (baru) await rpc('admin_create_user', { p_nama: f.nama, p_no_hp: f.no_hp, p_password: f.password, p_roles: f.roles, p_email: f.email || null })
      else await rpc('admin_update_user', { p_user: u.id, p_nama: f.nama, p_no_hp: f.no_hp, p_email: f.email || null, p_roles: f.roles, p_aktif: f.aktif })
      toast(baru ? 'User dibuat. Login memakai nomor HP & password tadi.' : 'User diperbarui'); onSaved()
    } catch (e) { toastErr(e) } finally { setBusy(false) }
  }

  return (
    <Modal open title={baru ? 'Tambah User' : 'Edit User'} onClose={onClose}
      footer={<>
        {!baru && <button className="btn" onClick={onReset}><Icon name="lock" size={16} /> Reset password</button>}
        <span className="grow" />
        <button className="btn" onClick={onClose}>Batal</button>
        <button className="btn primary" disabled={busy} onClick={save}>Simpan</button>
      </>}>
      <Field label="Nama"><input value={f.nama} onChange={(e) => setF({ ...f, nama: e.target.value })} /></Field>
      <Field label="Nomor HP (untuk login)"><input inputMode="tel" value={f.no_hp} onChange={(e) => setF({ ...f, no_hp: e.target.value })} /></Field>
      <Field label="Email (opsional)"><input inputMode="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
      {baru && <Field label="Password awal" hint="Minimal 6 karakter. Minta user menggantinya di menu Profil."><input value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>}
      <div className="field-label">Hak akses</div>
      <div className="chips">
        {ROLES.map((r) => <Chip key={r.key} active={f.roles.includes(r.key)} onClick={() => toggle(r.key)}>{r.label}</Chip>)}
      </div>
      {!baru && (
        <label className="check"><input type="checkbox" checked={f.aktif} disabled={self} onChange={(e) => setF({ ...f, aktif: e.target.checked })} /> Akun aktif</label>
      )}
      <p className="small muted">Petugas <b>Catat Meter</b> juga perlu ditugaskan ke area di menu Admin → Area.</p>
    </Modal>
  )
}

function ResetPassword({ u, onClose }: { u: U; onClose: () => void }) {
  const [pw, setPw] = useState('')
  const [busy, setBusy] = useState(false)
  async function save() {
    setBusy(true)
    try { await rpc('admin_reset_password', { p_user: u.id, p_password: pw }); toast('Password direset'); onClose() }
    catch (e) { toastErr(e) } finally { setBusy(false) }
  }
  return (
    <Modal open title={`Reset password — ${u.nama}`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" disabled={busy} onClick={save}>Reset</button></>}>
      <Field label="Password baru" hint="Minimal 6 karakter, beritahukan ke user."><input value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
    </Modal>
  )
}
