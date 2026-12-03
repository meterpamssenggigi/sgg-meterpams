import { useEffect, useState, type ReactNode, type MouseEvent } from 'react'

// Hash router sederhana (#/path) — cocok untuk GitHub Pages tanpa konfigurasi server.
function currentPath(): string {
  const h = window.location.hash.replace(/^#/, '')
  return h.split('?')[0] || '/'
}

export function useHashPath(): string {
  const [path, setPath] = useState(currentPath)
  useEffect(() => {
    const on = () => { setPath(currentPath()); window.scrollTo(0, 0) }
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  return path
}

export function useQueryParams(): URLSearchParams {
  useHashPath()
  return new URLSearchParams(window.location.hash.split('?')[1] ?? '')
}

export function navigate(to: string, replace = false) {
  const target = '#' + to
  if (replace) window.location.replace(target)
  else window.location.hash = to
}

export function goBack(fallback = '/') {
  if (window.history.length > 1) window.history.back()
  else navigate(fallback)
}

export function matchRoute(pattern: string, path: string): Record<string, string> | null {
  const p = pattern.split('/').filter(Boolean)
  const a = path.split('/').filter(Boolean)
  if (p.length !== a.length) return null
  const params: Record<string, string> = {}
  for (let i = 0; i < p.length; i++) {
    if (p[i].startsWith(':')) params[p[i].slice(1)] = decodeURIComponent(a[i])
    else if (p[i] !== a[i]) return null
  }
  return params
}

export function Link({ to, children, className }: { to: string; children: ReactNode; className?: string }) {
  return (
    <a href={'#' + to} className={className} onClick={(e: MouseEvent) => { e.preventDefault(); navigate(to) }}>
      {children}
    </a>
  )
}
