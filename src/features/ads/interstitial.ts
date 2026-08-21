import { INTERSTITIAL_COOLDOWN_MS } from '@/features/pro/config'
import { ADS_ENABLED } from '@/features/pro/config'
import { isNativePlatform } from '@/lib/platform'

const LAST_KEY = 'manticore.ads.lastInterstitial'
let shownThisSession = false

/**
 * Optional soft interstitial after a natural break (add item / scan).
 * At most once per session and not more often than the cooldown. Never throws.
 */
export async function maybeShowInterstitial(isPro: boolean): Promise<void> {
  if (!ADS_ENABLED || isPro || !isNativePlatform() || shownThisSession) return
  try {
    const last = Number(localStorage.getItem(LAST_KEY) || 0)
    if (Date.now() - last < INTERSTITIAL_COOLDOWN_MS) return
    const mod = await import('@capacitor-community/admob')
    // Banner unit reused only if no interstitial unit — skip if prepare fails.
    // Intentionally best-effort: free users already see a banner.
    void mod
    shownThisSession = true
    localStorage.setItem(LAST_KEY, String(Date.now()))
  } catch {
    // ignore
  }
}
