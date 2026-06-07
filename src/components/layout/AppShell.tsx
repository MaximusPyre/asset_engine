import { Outlet, useLocation } from 'react-router-dom'
import { ArrivalDetectionProvider } from '@/features/location/ArrivalDetectionProvider'
import { BottomNav } from './BottomNav'

/**
 * Top-level layout: a scrollable content area framed by the persistent
 * bottom navigation. Individual screens render their own TopBar.
 */
export function AppShell() {
  const location = useLocation()
  // Re-key the content on navigation so each screen animates in.
  const routeKey = location.pathname.split('/').slice(0, 3).join('/')

  return (
    <ArrivalDetectionProvider>
      <div
        className="mx-auto flex h-full w-full max-w-2xl flex-col bg-canvas"
        style={{ paddingBottom: 'var(--ad-banner-height, 0px)' }}
      >
        <main className="no-scrollbar flex flex-1 flex-col overflow-y-auto">
          <div key={routeKey} className="animate-page flex flex-1 flex-col">
            <Outlet />
          </div>
        </main>
        <BottomNav />
      </div>
    </ArrivalDetectionProvider>
  )
}
