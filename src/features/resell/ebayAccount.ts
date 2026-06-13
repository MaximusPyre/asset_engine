/**
 * eBay seller connection — tokens and listing defaults stored on-device only.
 * OAuth client secret stays on Manticore Cloud; refresh token never leaves the device
 * except when sent to our worker to proxy eBay API calls.
 */

export interface EbayPolicies {
  fulfillmentPolicyId: string
  paymentPolicyId: string
  returnPolicyId: string
}

export interface EbayConnection {
  accessToken: string
  refreshToken: string
  /** Unix ms when accessToken expires. */
  expiresAt: number
  username?: string
  policies?: EbayPolicies
  /** Cached policy names for dropdowns (refreshed on sync). */
  policyCatalog?: {
    fulfillment: { id: string; name: string }[]
    payment: { id: string; name: string }[]
    returns: { id: string; name: string }[]
  }
  /** eBay category id — defaults to general "Other" if unset. */
  categoryId?: string
  condition?: string
}

const KEY = 'manticore.ebay.connection'

export function getEbayConnection(): EbayConnection | null {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as EbayConnection
    return parsed?.refreshToken ? parsed : null
  } catch {
    return null
  }
}

export function saveEbayConnection(conn: EbayConnection): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(conn))
  } catch {
    // storage unavailable
  }
}

export function clearEbayConnection(): void {
  try {
    localStorage.removeItem(KEY)
  } catch {
    // ignore
  }
}

export function isEbayConnected(conn: EbayConnection | null = getEbayConnection()): boolean {
  return Boolean(conn?.refreshToken)
}

export function isEbayReadyToList(conn: EbayConnection | null = getEbayConnection()): boolean {
  if (!conn?.refreshToken) return false
  const p = conn.policies
  return Boolean(p?.fulfillmentPolicyId && p?.paymentPolicyId && p?.returnPolicyId)
}
