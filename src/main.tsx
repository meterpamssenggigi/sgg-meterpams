import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { sinkronAntrean } from './lib/offline'
import './styles.css'

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}))
}

// kirim antrean catat meter offline ketika sinyal kembali
window.addEventListener('online', () => { sinkronAntrean() })
setTimeout(() => { sinkronAntrean() }, 3000)
