import { useEffect, useState } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import { App as CapApp } from '@capacitor/app'
import { ArrivalDetectionProvider } from '@/features/location/ArrivalDetectionProvider'
import { AchievementToast } from '@/features/game/AchievementToast'
import { usePro } from '@/features/pro/ProContext'
import { startWidgetStatsPublisher } from '@/features/widgets/widgetStats'
import { useCloudBackupDriver } from '@/features/account/useCloudBackupDriver'
import { useDecorTaskDriver } from '@/features/decor/useDecorTasks'
import { isNativePlatform } from '@/lib/platform'
import { completeEbayOAuth } from '@/features/resell/ebayApi'
import { queuePendingAuth, parseAuthPending } from '@/features/account/googleAuthPending'
import { FirstLaunchGuide } from '@/features/guide/FirstLaunchGuide'
import { hasCompletedFirstLaunch } from '@/features/guide/firstLaunchStorage'
import { maybeRunDailyReappraise } from '@/features/valuation/dailyReappraise'
import { isSurfaceEnabled } from '@/features/product/surface'
import { goBack } from '@/lib/navigation'
import { cn } from '@/lib/cn'
import { BottomNav } from './BottomNav'
import { ScanFab } from './ScanFab'
import { SideNav } from './SideNav'

/** Full-screen 3D routes hide the shell chrome on desktop. */
function isImmersiveRoute(pathname: string): boolean {
  return /\/(world|walk)$/.test(pathname)
}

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
  const immersive = isImmersiveRoute(location.pathname)

  const [showFirstLaunch, setShowFirstLaunch] = useState(() => !hasCompletedFirstLaunch())

  // Homescreen widgets: keep the native stats file fresh.
  useEffect(() => {
    startWidgetStatsPublisher(isPro)
  }, [isPro])

  // Decor packs keep forging in the cloud wherever the user is.
  useDecorTaskDriver()
  useCloudBackupDriver()

  // Optional Pro daily bulk reappraisal (Settings toggle; off by default).
  useEffect(() => {
    if (!isPro || !isSurfaceEnabled('autoReappraise')) return
    void maybeRunDailyReappraise(true)
    const onFocus = () => void maybeRunDailyReappraise(true)
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onFocus)
    return () => {
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onFocus)
    }
  }, [isPro])

  // Widget deep links + OAuth returns (eBay, Google cloud backup).
  useEffect(() => {
    if (!isNativePlatform()) return

    const handleDeepLink = (url: string) => {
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
      if (url.startsWith('manticore://auth') || url.includes('manticore://auth')) {
        const pending = parseAuthPending(url)
        if (pending) queuePendingAuth(pending)
        navigate('/settings')
        return
      }
      const match = /^manticore:\/\/([a-z-]+)/.exec(url)
      if (match) navigate(match[1] === 'home' ? '/' : `/${match[1]}`)
    }

    void CapApp.getLaunchUrl().then((res) => {
      if (res?.url) handleDeepLink(res.url)
    })

    const sub = CapApp.addListener('appUrlOpen', ({ url }) => handleDeepLink(url))
    return () => {
      void sub.then((s) => s.remove())
    }
  }, [navigate])

  // Android system back → in-app smart back (never dead-end / surprise exit mid-flow).
  useEffect(() => {
    if (!isNativePlatform()) return
    const sub = CapApp.addListener('backButton', ({ canGoBack }) => {
      const path = location.pathname
      if (path === '/' || path === '') {
        if (!canGoBack) void CapApp.exitApp()
        else window.history.back()
        return
      }
      goBack(navigate, path)
    })
    return () => {
      void sub.then((s) => s.remove())
    }
  }, [navigate, location.pathname])

  return (
    <ArrivalDetectionProvider>
      {showFirstLaunch && <FirstLaunchGuide onDone={() => setShowFirstLaunch(false)} />}
      <div className="flex h-full w-full lg:bg-slate-200">
        {!immersive && <SideNav />}
        <div
          className={cn(
            'mx-auto flex h-full w-full flex-1 flex-col bg-canvas',
            !immersive && 'max-w-2xl lg:max-w-none',
          )}
          style={{ paddingBottom: 'var(--ad-banner-height, 0px)' }}
        >
          <main
            className={cn(
              'no-scrollbar flex flex-1 flex-col',
              isTransfer || immersive ? 'min-h-0 overflow-hidden' : 'overflow-y-auto',
            )}
          >
            <div
              key={routeKey}
              className={cn(
                'animate-page flex flex-1 flex-col',
                (isTransfer || immersive) && 'min-h-0 overflow-hidden',
              )}
            >
              <Outlet />
            </div>
          </main>
          {!immersive && <ScanFab />}
          {!immersive && <BottomNav />}
          <AchievementToast />
        </div>
      </div>
    </ArrivalDetectionProvider>
  )
}
