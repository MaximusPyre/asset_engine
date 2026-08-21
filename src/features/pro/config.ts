/**
 * Central monetization configuration.
 *
 * Manticore Asset Engine is free to download. The Pro subscription removes
 * ads and lifts the free-tier capacity limits while unlocking the
 * professional output features.
 */

/**
 * Pro subscription — matches the LIVE Google Play Console configuration:
 * subscription product `manticore_asset_engine` with base plan
 * `manticore-asset-engine-pro-monthly`.
 */
export const PRO_SUBSCRIPTION_ID = 'manticore_asset_engine'
export const PRO_BASE_PLAN_ID = 'manticore-asset-engine-pro-monthly'

/** Shown until the real localized price is loaded from the store. */
export const PRO_PRICE_FALLBACK = '$4.99/mo'

/** Diamonds granted to Pro members each month. */
export const PRO_MONTHLY_DIAMONDS = 60

/**
 * Diamonds granted per rewarded ad watch, with a hard daily cap.
 *
 * ECONOMY MATH: rewarded eCPM runs ~$10-40 → ~$0.01-0.04 revenue per view.
 * 1 💎/ad means a 12 💎 3D build takes 12 ads (~$0.12-0.48 revenue) against
 * ~$0.05-0.10 of fal.ai cost — ad-grinders still make us money. At the old
 * 10 💎/ad we LOST money on every ad-funded build.
 */
export const REWARDED_AD_DIAMONDS = 1
export const REWARDED_AD_DAILY_CAP = 20

/**
 * Master switch for ads. Free tier sees a banner + can watch rewarded ads
 * for diamonds; Pro removes all ads. Ships with Google TEST ad units — swap
 * in real AdMob ids (ads.ts + AndroidManifest) before the production release.
 */
export const ADS_ENABLED = true

/** Free-tier structural capacity. Pro lifts all of these. */
export const FREE_LIMITS = {
  buildings: 1,
  rooms: 5,
  containers: 25,
  items: 40,
} as const

export type LimitedEntity = keyof typeof FREE_LIMITS

/** Rewarded-ad slot packs — grind more capacity without matching Pro. */
export const SLOT_PACKS: Record<
  'items' | 'containers',
  { bonus: number; adsRequired: number; label: string }
> = {
  items: { bonus: 5, adsRequired: 3, label: '+5 item slots' },
  containers: { bonus: 5, adsRequired: 3, label: '+5 container slots' },
}

/** Soft interstitial: at most one per session, min gap between shows. */
export const INTERSTITIAL_COOLDOWN_MS = 4 * 60 * 1000

/** Pro-only features, used for paywall messaging. */
export type ProFeature =
  | 'report'
  | 'label'
  | 'background-removal'
  | 'valuation'
  | 'capacity'
  | 'ar-scan'
  | 'item-3d'
  | 'guided-find'
  | 'lending'
  | 'ai-value'
  | 'insurance'

export const PRO_FEATURE_LABELS: Record<ProFeature, string> = {
  report: 'PDF inventory reports',
  label: 'Label printing & the label designer',
  'background-removal': 'One-tap photo background removal',
  valuation: 'Inventory valuation',
  capacity: 'Unlimited buildings, rooms & containers',
  'ar-scan': 'AR structure scanning & 3D maps',
  'item-3d': '3D container scanning (spin models)',
  'guided-find': 'Guided find with origin points',
  'lending': 'Lending Ledger (track lent-out items)',
  'ai-value': 'AI Appraiser (auto-value your whole inventory)',
  insurance: 'Insurance Package export (full provenance dossier)',
}

/** Marketing bullet list shown on the paywall. */
export const PRO_BENEFITS: string[] = [
  ...(ADS_ENABLED ? ['Remove all ads — stop the grind'] : []),
  `${PRO_MONTHLY_DIAMONDS} 💎 diamonds every month`,
  'Member pricing on AI: appraisals 2× cheaper',
  'Unlimited items, buildings, rooms & containers',
  'Optional daily bulk inventory reappraisal',
  'Lending Ledger — track who borrowed what',
  'PDF inventory reports (insurance-ready)',
  'Label printing & custom label designer',
  'One-tap photo background removal',
  'All future Pro features included',
]

const DEV_OVERRIDE_KEY = 'manticore.pro.devOverride'

import { isNativePlatform } from '@/lib/platform'

/**
 * Web/dev escape hatch so Pro can be toggled without a real purchase while
 * developing in the browser. Defaults to ON in the browser so desktop use
 * isn't paywalled. Never affects native release builds (billing is the
 * source of truth there).
 */
export function getDevOverride(): boolean {
  try {
    const stored = localStorage.getItem(DEV_OVERRIDE_KEY)
    if (stored === 'false') return false
    if (!isNativePlatform()) return true
    return stored === 'true'
  } catch {
    return !isNativePlatform()
  }
}

export function setDevOverride(on: boolean): void {
  try {
    localStorage.setItem(DEV_OVERRIDE_KEY, String(on))
  } catch {
    // ignore
  }
}
