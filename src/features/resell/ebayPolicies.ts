import type { EbayPolicies } from './ebayAccount'

/** Safe catch-all leaf category on EBAY_US (Everything Else → Other). */
export const DEFAULT_EBAY_CATEGORY_ID = '88433'

export interface EbayPolicyOption {
  id: string
  name: string
}

export interface EbayPolicyCatalog {
  fulfillment: EbayPolicyOption[]
  payment: EbayPolicyOption[]
  returns: EbayPolicyOption[]
}

const PICK_PATTERNS: Record<keyof EbayPolicies, RegExp[]> = {
  fulfillmentPolicyId: [/standard/i, /flat/i, /free ship/i, /domestic/i, /default/i],
  paymentPolicyId: [/managed/i, /immediate/i, /standard/i, /default/i, /paypal/i],
  returnPolicyId: [/30.?day/i, /returns accepted/i, /standard/i, /default/i],
}

function pickPolicyId(
  options: EbayPolicyOption[],
  kind: keyof EbayPolicies,
  current?: string,
): string {
  if (current && options.some((o) => o.id === current)) return current
  if (!options.length) return ''
  for (const re of PICK_PATTERNS[kind]) {
    const hit = options.find((o) => re.test(o.name))
    if (hit) return hit.id
  }
  return options[0]!.id
}

export function pickDefaultPolicies(
  catalog: EbayPolicyCatalog,
  current?: EbayPolicies,
): EbayPolicies {
  return {
    fulfillmentPolicyId: pickPolicyId(
      catalog.fulfillment,
      'fulfillmentPolicyId',
      current?.fulfillmentPolicyId,
    ),
    paymentPolicyId: pickPolicyId(catalog.payment, 'paymentPolicyId', current?.paymentPolicyId),
    returnPolicyId: pickPolicyId(catalog.returns, 'returnPolicyId', current?.returnPolicyId),
  }
}

export function policyLabel(
  options: EbayPolicyOption[],
  id: string | undefined,
  fallback: string,
): string {
  if (!id) return fallback
  return options.find((o) => o.id === id)?.name ?? fallback
}
