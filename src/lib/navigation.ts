import { useNavigate, useLocation, type NavigateFunction } from 'react-router-dom'

/**
 * Logical parent for a detail/form route — used when browser history can't
 * go back (cold start, WebView quirks, or tab `replace` resets).
 */
export function parentPath(pathname: string): string {
  const raw = pathname.startsWith('#') ? pathname.slice(1) : pathname
  const path = (raw.split('?')[0] ?? '/').replace(/\/+$/, '') || '/'
  const segs = path.split('/').filter(Boolean)
  if (segs.length === 0) return '/'

  const last = segs[segs.length - 1]!
  if (last === 'new' || last === 'edit' || last === 'walk' || last === 'world') {
    const up = segs.slice(0, -1)
    return up.length ? `/${up.join('/')}` : '/'
  }

  if (segs.length >= 2) {
    return `/${segs.slice(0, -1).join('/')}`
  }

  // Top-level secondary pages (appraise, guide, buildings, …) → Home
  return '/'
}

function historyIdx(): number {
  const state = window.history.state as { idx?: number } | null
  return typeof state?.idx === 'number' ? state.idx : 0
}

/**
 * Go back in-app: prefer history when available, otherwise the logical parent.
 * If `history.back` is a no-op (common in Capacitor WebViews), fall through
 * to the parent path so the chevron never feels dead.
 */
export function goBack(
  navigate: NavigateFunction,
  pathname: string,
  fallback?: string,
): void {
  const dest = fallback ?? parentPath(pathname)
  if (historyIdx() > 0) {
    const before = `${window.location.pathname}${window.location.hash}`
    navigate(-1)
    window.setTimeout(() => {
      const after = `${window.location.pathname}${window.location.hash}`
      if (after === before) {
        navigate(dest, { replace: true })
      }
    }, 40)
    return
  }
  navigate(dest)
}

/** Hook for TopBar / Android hardware back. */
export function useSmartBack(fallback?: string): () => void {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  return () => goBack(navigate, pathname, fallback)
}
