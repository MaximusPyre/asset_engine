import { getBillingState } from './billing'
import { getDevOverride } from './config'
import { isNativePlatform } from '@/lib/platform'

/**
 * Non-hook Pro check for modules outside the React tree (pricing, billing
 * grants, AI request charging). Mirrors ProContext's `isPro` derivation:
 * on device, Google Play billing is the ONLY source of truth; the dev
 * override is a web-browser development convenience.
 */
export function isProActive(): boolean {
  return getBillingState().owned || (!isNativePlatform() && getDevOverride())
}
