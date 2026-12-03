import { useState, type FormEvent } from 'react'
import { supabase, errMsg } from '../lib/supabase'
import { hpToEmail, normalizeHp, APP_VERSION } from '../lib/config'
import { useAuth } from '../lib/auth'
import { navigate } from '../lib/router'
import { Icon } from '../components/Icon'

export function Login() {
  const { publik } = useAuth()
  const [hp, setHp] = useState('')
  const [pw, setPw] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [lupa, setLupa] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setErr('')
    if (!normalizeHp(hp)) return setErr('Isi nomor HP')
    setBusy(true)
    const { error } = await supabase.auth.signInWithPassword({ email: hpToEmail(hp), password: pw })
    setBusy(false)
    if (error) setErr(errMsg(error))
    else navigate('/', true)
  }

  const wa = publik?.kontak_wa as string | undefined
  return (
    <div className="login-page">
      <div className="login-box">
        <img src={publik?.logo_url || './icon.svg'} alt="" className="login-logo" />
        <div className="login-title">MeterPAMS Web</div>
        <div className="login-sub">ver. {APP_VERSION}</div>
        <div className="login-sub" style={{ marginTop: 10 }}>
          Aplikasi Pengelola Air Bersih Swadaya Masyarakat<br />
          <b style={{ opacity: 1 }}>{publik?.nama ?? 'KPSPAMS'}</b> · {publik?.area_desa}
        </div>
        <div style={{ textAlign: 'center', fontWeight: 700, margin: '22px 0 18px' }}>Selamat Datang</div>
        <form onSubmit={submit}>
          <label className="field">
            <span className="field-label">Nomor HP</span>
            <div className="input-group">
              <span className="ig-icon"><Icon name="phone" /></span>
              <input inputMode="tel" autoComplete="username" placeholder="08xx xxxx xxxx" value={hp} onChange={(e) => setHp(e.target.value)} />
            </div>
          </label>
          <label className="field">
            <span className="field-label">Password</span>
            <div className="input-group">
              <span className="ig-icon"><Icon name="lock" /></span>
              <input type={show ? 'text' : 'password'} autoComplete="current-password" placeholder="Password" value={pw} onChange={(e) => setPw(e.target.value)} />
              <button type="button" onClick={() => setShow(!show)} aria-label="Tampilkan password"><Icon name={show ? 'eye' : 'eyeOff'} /></button>
            </div>
          </label>
          {err && <div className="error-box">{err}</div>}
          <div className="row between" style={{ marginTop: 14 }}>
            <button type="button" className="btn ghost" style={{ color: '#fff', padding: 0 }} onClick={() => setLupa(!lupa)}>
              <span style={{ textAlign: 'left' }}>Lupa password?</span>
            </button>
            <button className="btn green lg" disabled={busy} style={{ minWidth: 130 }}>
              <Icon name="logout" /> {busy ? 'Masuk…' : 'Login'}
            </button>
          </div>
          {lupa && (
            <div className="card" style={{ color: 'var(--text)', marginTop: 14 }}>
              Password direset oleh <b>administrator</b> pengelola lewat menu Admin → User.
              {wa && <> Hubungi: <a href={`https://wa.me/${normalizeHp(wa)}`} target="_blank" rel="noreferrer">{wa}</a></>}
            </div>
          )}
        </form>
        <div style={{ textAlign: 'center', marginTop: 26, opacity: .8, fontSize: 14 }}>
          Belum punya akun? Akun petugas dibuat oleh administrator.
        </div>
        {publik?.publik_cek_tagihan && (
          <div style={{ textAlign: 'center', marginTop: 14 }}>
            <a href="#/cek" className="btn outline" style={{ color: 'var(--navy)' }}><Icon name="search" /> Cek tagihan pelanggan</a>
          </div>
        )}
      </div>
      <div className="login-foot">
        <div>Informasi Aplikasi<br />{wa ? <a href={`https://wa.me/${normalizeHp(wa)}`} target="_blank" rel="noreferrer"><Icon name="wa" size={16} /> {wa}</a> : '-'}</div>
        {publik?.panduan_url && <div className="right">Panduan Aplikasi<br /><a href={publik.panduan_url} target="_blank" rel="noreferrer" style={{ color: '#ff5a4e' }}><Icon name="play" size={16} /> Video</a></div>}
      </div>
    </div>
  )
}
