/**
 * Central monetization configuration.
 *
 * Manticore Asset Engine is free to download. A one-time "Pro" unlock removes
 * ads and lifts the free-tier capacity limits while unlocking the professional
 * output features.
 */

/** Legacy one-time Pro product id — existing owners stay entitled forever. */
export const PRO_PRODUCT_ID = 'pro_unlock'

/**
 * Pro subscription id. Create a monthly subscription with this id in Play
 * Console; new users subscribe, legacy one-time owners are grandfathered.
 */
export const PRO_SUBSCRIPTION_ID = 'pro_monthly'

/** Shown until the real localized price is loaded from the store. */
export const PRO_PRICE_FALLBACK = '$4.99/mo'

/** Diamonds granted to Pro members each month. */
export const PRO_MONTHLY_DIAMONDS = 60

/** Diamonds granted per rewarded ad watch. */
export const REWARDED_AD_DIAMONDS = 10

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
} as const

export type LimitedEntity = keyof typeof FREE_LIMITS

/** Pro-only features, used for paywall messaging. */
export type ProFeature =
  | 'report'
  | 'label'
  | 'background-removal'
  | 'valuation'
  | 'backup'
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
  backup: 'Full backup, restore & CSV export',
  capacity: 'Unlimited buildings, rooms & containers',
  'ar-scan': 'AR room scanning & 3D maps',
  'item-3d': '3D container scanning (spin models)',
  'guided-find': 'Guided find with origin points',
  'lending': 'Lending Ledger (track lent-out items)',
  'ai-value': 'AI Appraiser (auto-value your whole inventory)',
  insurance: 'Insurance Package export (full provenance dossier)',
}

/** Marketing bullet list shown on the paywall. */
export const PRO_BENEFITS: string[] = [
  ...(ADS_ENABLED ? ['Remove all ads'] : []),
  `${PRO_MONTHLY_DIAMONDS} 💎 diamonds every month`,
  'Member pricing on AI: 3D builds 12→8 💎, appraisals 2× cheaper',
  'Unlimited buildings, rooms & containers',
  'AR room scanning + 3D room maps',
  '3D container scans — spin models on your maps',
  'Guided find — scan an origin point, get walked to the box',
  'Lending Ledger — track who borrowed what, with due reminders',
  'AI Appraiser — value your entire inventory automatically',
  'Insurance Package — one-tap dossier: digital twin, receipts, ledger',
  'PDF inventory reports (insurance-ready)',
  'Label printing & custom label designer',
  'One-tap photo background removal',
  'Live inventory valuation',
  'Full backup, restore & CSV export',
  'All future Pro features included',
]

const DEV_OVERRIDE_KEY = 'manticore.pro.devOverride'

/**
 * Web/dev escape hatch so Pro can be toggled without a real purchase while
 * developing in the browser. Never affects native release builds (billing is
 * the source of truth there).
 */
export function getDevOverride(): boolean {
  try {
    return localStorage.getItem(DEV_OVERRIDE_KEY) === 'true'
  } catch {
    return false
  }
}

export function setDevOverride(on: boolean): void {
  try {
    localStorage.setItem(DEV_OVERRIDE_KEY, String(on))
  } catch {
    // ignore
  }
}
