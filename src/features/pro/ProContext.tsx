import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { isNativePlatform } from '@/lib/platform'
import { initBilling, purchasePro, restorePurchases, getBillingState } from './billing'
import { hideBanner, initAds, showBanner } from '@/features/ads/ads'
import {
  getDevOverride,
  setDevOverride,
  PRO_PRICE_FALLBACK,
  ADS_ENABLED,
  type ProFeature,
} from './config'
import { PaywallModal } from './PaywallModal'

const OWNED_CACHE_KEY = 'manticore.pro.owned'

interface ProContextValue {
  /** True when the user has unlocked Pro (or dev override is on). */
  isPro: boolean
  /** Localized price string for the Pro unlock. */
  price: string
  /** A purchase/restore is in flight. */
  busy: boolean
  purchase: () => Promise<void>
  restore: () => Promise<void>
  /** Open the paywall, optionally noting which feature triggered it. */
  openPaywall: (feature?: ProFeature) => void
  /** Dev-only: force Pro on/off (web/dev builds). */
  devOverride: boolean
  setDevOverride: (on: boolean) => void
}

const ProContext = createContext<ProContextValue | null>(null)

function readCachedOwned(): boolean {
  try {
    if (localStorage.getItem(OWNED_CACHE_KEY) === 'true') return true
    const raw = localStorage.getItem('manticore.pro.entitlement')
    if (!raw) return false
    const c = JSON.parse(raw) as { active?: boolean; until?: number }
    return Boolean(c.active && (c.until ?? 0) > Date.now())
  } catch {
    return false
  }
}

export function ProProvider({ children }: { children: ReactNode }) {
  const [owned, setOwned] = useState(readCachedOwned)
  const [price, setPrice] = useState(PRO_PRICE_FALLBACK)
  const [busy, setBusy] = useState(false)
  const [devOverride, setDevOverrideState] = useState(getDevOverride)
  const [paywall, setPaywall] = useState<{ open: boolean; feature?: ProFeature }>({
    open: false,
  })
  const [, setBannerHeight] = useState(0)

  // Native entitlement comes ONLY from Google Play billing. The dev override
  // is a web-browser development convenience and never counts on device.
  const isPro = owned || (!isNativePlatform() && devOverride)
  const isProRef = useRef(isPro)
  isProRef.current = isPro

  // Initialize billing once; keep entitlement + price in sync.
  useEffect(() => {
    void initBilling((state) => {
      setOwned(state.owned)
      if (state.price) setPrice(state.price)
    })
    // Pick up any price already loaded.
    const current = getBillingState()
    if (current.price) setPrice(current.price)
  }, [])

  // Initialize ads; banner reserves bottom space via a CSS variable.
  useEffect(() => {
    if (!ADS_ENABLED || !isNativePlatform()) return
    void initAds((height) => {
      setBannerHeight(height)
      document.documentElement.style.setProperty('--ad-banner-height', `${height}px`)
    })
  }, [])

  // Show/hide the banner whenever entitlement changes.
  useEffect(() => {
    if (!ADS_ENABLED || !isNativePlatform()) return
    if (isPro) {
      void hideBanner()
      document.documentElement.style.setProperty('--ad-banner-height', '0px')
    } else {
      void showBanner()
    }
  }, [isPro])

  const purchase = useCallback(async () => {
    setBusy(true)
    try {
      if (!isNativePlatform()) {
        // Web/dev: no real billing; flip the dev override so the flow is testable.
        setDevOverride(true)
        setDevOverrideState(true)
        return
      }
      await purchasePro()
    } finally {
      setBusy(false)
    }
  }, [])

  const restore = useCallback(async () => {
    setBusy(true)
    try {
      if (isNativePlatform()) await restorePurchases()
    } finally {
      setBusy(false)
    }
  }, [])

  const openPaywall = useCallback((feature?: ProFeature) => {
    setPaywall({ open: true, feature })
  }, [])

  const handleSetDevOverride = useCallback((on: boolean) => {
    setDevOverride(on)
    setDevOverrideState(on)
  }, [])

  const value = useMemo<ProContextValue>(
    () => ({
      isPro,
      price,
      busy,
      purchase,
      restore,
      openPaywall,
      devOverride,
      setDevOverride: handleSetDevOverride,
    }),
    [isPro, price, busy, purchase, restore, openPaywall, devOverride, handleSetDevOverride],
  )

  return (
    <ProContext.Provider value={value}>
      {children}
      <PaywallModal
        open={paywall.open}
        feature={paywall.feature}
        onClose={() => setPaywall({ open: false })}
      />
    </ProContext.Provider>
  )
}

export function usePro(): ProContextValue {
  const ctx = useContext(ProContext)
  if (!ctx) throw new Error('usePro must be used within ProProvider')
  return ctx
}
