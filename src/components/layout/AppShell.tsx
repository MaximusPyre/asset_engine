import { useEffect } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import { App as CapApp } from '@capacitor/app'
import { ArrivalDetectionProvider } from '@/features/location/ArrivalDetectionProvider'
import { AchievementToast } from '@/features/game/AchievementToast'
import { usePro } from '@/features/pro/ProContext'
import { startWidgetStatsPublisher } from '@/features/widgets/widgetStats'
import { useDecorTaskDriver } from '@/features/decor/useDecorTasks'
import { isNativePlatform } from '@/lib/platform'
import { completeEbayOAuth } from '@/features/resell/ebayApi'
import { cn } from '@/lib/cn'
import { BottomNav } from './BottomNav'
import { ScanFab } from './ScanFab'

/**
 * Top-level layout: a scrollable content area framed by the persistent
 * bottom navigation. Individual screens render their own TopBar.
 */
export function AppShell() {
  const location = useLocation()
  const navigate = useNavigate()
  const { isPro } = usePro()
  // Re-key the content on navigation so each screen animates in.
  const routeKey = location.pathname.split('/').slice(0, 3).join('/')
  const isTransfer = location.pathname === '/transfer'

  // Homescreen widgets: keep the native stats file fresh.
  useEffect(() => {
    startWidgetStatsPublisher(isPro)
  }, [isPro])

  // Decor packs keep forging in the cloud wherever the user is.
  useDecorTaskDriver()

  // Widget deep links + eBay OAuth return.
  useEffect(() => {
    if (!isNativePlatform()) return
    const sub = CapApp.addListener('appUrlOpen', ({ url }) => {
      if (url.startsWith('manticore://ebay/oauth')) {
        const pending = new URL(url).searchParams.get('pending')
        if (pending) {
          void completeEbayOAuth(pending)
            .then(() => window.dispatchEvent(new Event('manticore:ebay-connected')))
            .catch(() => {})
        }
        navigate('/settings')
        return
      }
      const match = /^manticore:\/\/([a-z-]+)/.exec(url)
      if (match) navigate(match[1] === 'home' ? '/' : `/${match[1]}`)
    })
    return () => {
      void sub.then((s) => s.remove())
    }
  }, [navigate])

  return (
    <ArrivalDetectionProvider>
      <div
        className="mx-auto flex h-full w-full max-w-2xl flex-col bg-canvas"
        style={{ paddingBottom: 'var(--ad-banner-height, 0px)' }}
      >
        <main
          className={cn(
            'no-scrollbar flex flex-1 flex-col',
            isTransfer ? 'min-h-0 overflow-hidden' : 'overflow-y-auto',
          )}
        >
          <div
            key={routeKey}
            className={cn(
              'animate-page flex flex-1 flex-col',
              isTransfer && 'min-h-0 overflow-hidden',
            )}
          >
            <Outlet />
          </div>
        </main>
        <ScanFab />
        <BottomNav />
        <AchievementToast />
      </div>
    </ArrivalDetectionProvider>
  )
}
