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
import {
  getAdminCodeUnlock,
  isValidProAdminCode,
  normalizeProCode,
  setAdminCodeUnlock,
} from './adminCodes'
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
  /** Redeem a temporary admin unlock code. */
  redeemCode: (code: string) => Promise<{ ok: boolean; error?: string }>
  /** Open the paywall, optionally noting which feature triggered it. */
  openPaywall: (feature?: ProFeature) => void
  /** Dev-only: force Pro on/off (web/dev builds). */
  devOverride: boolean
  setDevOverride: (on: boolean) => void
}

const ProContext = createContext<ProContextValue | null>(null)

function readCachedOwned(): boolean {
  try {
    return localStorage.getItem(OWNED_CACHE_KEY) === 'true'
  } catch {
    return false
  }
}

function writeCachedOwned(owned: boolean) {
  try {
    localStorage.setItem(OWNED_CACHE_KEY, String(owned))
  } catch {
    // ignore
  }
}

export function ProProvider({ children }: { children: ReactNode }) {
  const [owned, setOwned] = useState(readCachedOwned)
  const [adminUnlocked, setAdminUnlocked] = useState(getAdminCodeUnlock)
  const [price, setPrice] = useState(PRO_PRICE_FALLBACK)
  const [busy, setBusy] = useState(false)
  const [devOverride, setDevOverrideState] = useState(getDevOverride)
  const [paywall, setPaywall] = useState<{ open: boolean; feature?: ProFeature }>({
    open: false,
  })
  const [, setBannerHeight] = useState(0)

  const isPro = owned || devOverride || adminUnlocked
  const isProRef = useRef(isPro)
  isProRef.current = isPro

  // Initialize billing once; keep entitlement + price in sync.
  useEffect(() => {
    void initBilling((state) => {
      setOwned(state.owned)
      writeCachedOwned(state.owned)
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

  const redeemCode = useCallback(async (raw: string) => {
    const code = normalizeProCode(raw)
    if (!code) return { ok: false, error: 'Enter a code.' }
    if (!isValidProAdminCode(code)) return { ok: false, error: 'Invalid code.' }
    setAdminCodeUnlock(true)
    setAdminUnlocked(true)
    return { ok: true }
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
      redeemCode,
      openPaywall,
      devOverride,
      setDevOverride: handleSetDevOverride,
    }),
    [isPro, price, busy, purchase, restore, redeemCode, openPaywall, devOverride, handleSetDevOverride],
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
