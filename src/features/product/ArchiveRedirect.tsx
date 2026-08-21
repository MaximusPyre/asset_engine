import { Navigate, useLocation } from 'react-router-dom'
import type { ReactNode } from 'react'
import { isArchivedPath } from '@/features/product/surface'

/** Redirects archived product surfaces to Home when their flag is off. */
export function ArchiveRedirect({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()
  if (isArchivedPath(pathname)) {
    return <Navigate to="/" replace />
  }
  return <>{children}</>
}
