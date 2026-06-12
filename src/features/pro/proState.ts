import { getBillingState } from './billing'
import { getDevOverride } from './config'
import { getAdminCodeUnlock } from './adminCodes'

/**
 * Non-hook Pro check for modules outside the React tree (pricing, billing
 * grants, AI request charging). Mirrors ProContext's `isPro` derivation.
 */
export function isProActive(): boolean {
  return getBillingState().owned || getDevOverride() || getAdminCodeUnlock()
}
