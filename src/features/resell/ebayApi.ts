import { CapacitorHttp } from '@capacitor/core'
import { isNativePlatform } from '@/lib/platform'
import { openExternal } from '@/lib/openExternal'
import { MANTICORE_3D_ENDPOINT, MANTICORE_3D_APP_KEY } from '@/features/scan3d/mesh3d'
import type { ListingDraft } from './listingDraft'
import { suggestListingPrice } from './listingDraft'
import type { Item } from '@/types'
import {
  getEbayConnection,
  isEbayConnected,
  saveEbayConnection,
  type EbayConnection,
} from './ebayAccount'
import { DEFAULT_EBAY_CATEGORY_ID, pickDefaultPolicies } from './ebayPolicies'
import { itemPhotoList } from '@/features/items/itemPhotos'

export class EbayError extends Error {}

export interface EbayListingResult {
  listingUrl: string
  listingId: string
  sku?: string
}

async function cloudJson<T>(
  path: string,
  body?: Record<string, unknown>,
  method = 'POST',
): Promise<T> {
  if (!MANTICORE_3D_ENDPOINT) {
    throw new EbayError('Manticore Cloud is offline — eBay listing needs the cloud proxy.')
  }
  const url = `${MANTICORE_3D_ENDPOINT}${path}`
  let status: number
  let data: Record<string, unknown>
  if (isNativePlatform()) {
    const res = await CapacitorHttp.request({
      method,
      url,
      headers: { 'Content-Type': 'application/json', 'X-MAE-App': MANTICORE_3D_APP_KEY },
      ...(method !== 'GET' && body ? { data: body } : {}),
    })
    status = res.status
    data = (res.data ?? {}) as Record<string, unknown>
  } else {
    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-MAE-App': MANTICORE_3D_APP_KEY },
      body: method !== 'GET' && body ? JSON.stringify(body) : undefined,
    })
    status = res.status
    data = (await res.json().catch(() => ({}))) as Record<string, unknown>
  }
  if (status >= 400) {
    throw new EbayError(typeof data.error === 'string' ? data.error : `eBay request failed (${status}).`)
  }
  return data as T
}

export interface EbayConfig {
  configured: boolean
  sandbox: boolean
  clientId?: string
}

export async function getEbayConfig(): Promise<EbayConfig> {
  return cloudJson<EbayConfig>('/api/ebay/config', undefined, 'GET')
}

/** Open eBay OAuth consent in the browser. */
export async function startEbayConnect(): Promise<void> {
  const state = crypto.randomUUID()
  sessionStorage.setItem('manticore.ebay.oauth-state', state)
  const start = await cloudJson<{ authUrl: string }>('/api/ebay/oauth/start', { state })
  if (!start.authUrl) throw new EbayError('eBay is not configured on Manticore Cloud — see OPERATOR-TODO.')
  await openExternal(start.authUrl)
}

/** Finish OAuth after deep link `manticore://ebay/oauth?pending=…`. */
export async function completeEbayOAuth(pending: string): Promise<EbayConnection> {
  const data = await cloudJson<{
    accessToken: string
    refreshToken: string
    expiresIn: number
    username?: string
  }>('/api/ebay/oauth/claim', { pending })
  const existing = getEbayConnection()
  const conn: EbayConnection = {
    accessToken: data.accessToken,
    refreshToken: data.refreshToken,
    expiresAt: Date.now() + data.expiresIn * 1000,
    username: data.username,
    policies: existing?.policies,
    policyCatalog: existing?.policyCatalog,
    categoryId: existing?.categoryId,
    condition: existing?.condition ?? 'USED_EXCELLENT',
  }
  saveEbayConnection(conn)
  try {
    return await ensureEbayReady(conn)
  } catch {
    return conn
  }
}

export async function listEbayPolicies(refreshToken: string): Promise<{
  fulfillment: { id: string; name: string }[]
  payment: { id: string; name: string }[]
  returns: { id: string; name: string }[]
}> {
  return cloudJson('/api/ebay/policies', { refreshToken })
}

/** Pull policies from eBay (creating safe defaults server-side if none exist). */
export async function syncEbayListingDefaults(conn: EbayConnection): Promise<EbayConnection> {
  const catalog = await listEbayPolicies(conn.refreshToken)
  const policies = pickDefaultPolicies(catalog, conn.policies)
  const next: EbayConnection = {
    ...conn,
    policies,
    policyCatalog: catalog,
    categoryId: conn.categoryId?.trim() || DEFAULT_EBAY_CATEGORY_ID,
    condition: conn.condition ?? 'USED_EXCELLENT',
  }
  saveEbayConnection(next)
  return next
}

export async function ensureEbayReady(conn?: EbayConnection | null): Promise<EbayConnection> {
  const base = conn ?? getEbayConnection()
  if (!base?.refreshToken) throw new EbayError('Connect eBay in Settings first.')
  if (
    base.policies?.fulfillmentPolicyId &&
    base.policies.paymentPolicyId &&
    base.policies.returnPolicyId
  ) {
    return base
  }
  return syncEbayListingDefaults(base)
}

async function blobToBase64(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer()
  const bytes = new Uint8Array(buf)
  let binary = ''
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!)
  return btoa(binary)
}

async function photosToPayload(photos: Blob[]) {
  return Promise.all(
    photos.map(async (blob) => ({
      mime: blob.type || 'image/jpeg',
      base64: await blobToBase64(blob),
    })),
  )
}

/** Create a live eBay listing via Sell Inventory API. */
export async function createEbayListing(opts: {
  sku: string
  draft: ListingDraft
  photos: Blob[]
  conn: EbayConnection
  weightLb?: number
}): Promise<EbayListingResult> {
  const { sku, draft, photos, conn: inputConn, weightLb } = opts
  const conn = await ensureEbayReady(inputConn)
  if (!conn.policies?.fulfillmentPolicyId) {
    throw new EbayError(
      'Could not load eBay business policies. Sign in to eBay on the web and create shipping, payment, and return policies under My eBay → Business policies.',
    )
  }
  if (photos.length === 0) throw new EbayError('Add at least one photo before listing on eBay.')
  if (draft.price == null || draft.price <= 0) {
    throw new EbayError('Set a value or purchase cost so we can suggest a listing price.')
  }
  if (weightLb == null || weightLb <= 0) {
    throw new EbayError('Set ship weight on the item first (Edit item → Ship weight).')
  }

  const images = await photosToPayload(photos)
  const data = await cloudJson<{
    listingUrl: string
    listingId: string
    sku?: string
    accessToken?: string
    expiresIn?: number
  }>(
    '/api/ebay/list',
    {
      refreshToken: conn.refreshToken,
      sku: sku.replace(/[^\w-]/g, '_').slice(0, 50),
      title: draft.title,
      description: draft.description,
      price: draft.price.toFixed(2),
      images,
      categoryId: conn.categoryId || DEFAULT_EBAY_CATEGORY_ID,
      condition: conn.condition ?? 'USED_EXCELLENT',
      policies: conn.policies,
      packageWeight: { weightLb },
    },
  )

  if (data.accessToken && data.expiresIn) {
    saveEbayConnection({
      ...conn,
      accessToken: data.accessToken,
      expiresAt: Date.now() + data.expiresIn * 1000,
    })
  }

  return { listingUrl: data.listingUrl, listingId: data.listingId, sku: data.sku }
}

/** Push a new ask price to a live eBay listing from the item's current value. */
export async function updateEbayListingPrice(opts: {
  conn: EbayConnection
  sku: string
  listingUrl?: string
  price: number
}): Promise<void> {
  const conn = opts.conn
  if (!conn.refreshToken) throw new EbayError('Connect eBay in Settings first.')
  if (opts.price <= 0) throw new EbayError('Set a value before syncing eBay price.')

  const data = await cloudJson<{ accessToken?: string; expiresIn?: number; price?: string }>(
    '/api/ebay/update-price',
    {
      refreshToken: conn.refreshToken,
      sku: opts.sku.replace(/[^\w-]/g, '_').slice(0, 50),
      listingUrl: opts.listingUrl,
      price: opts.price.toFixed(2),
    },
  )

  if (data.accessToken && data.expiresIn) {
    saveEbayConnection({
      ...conn,
      accessToken: data.accessToken,
      expiresAt: Date.now() + data.expiresIn * 1000,
    })
  }
}

/** Sync eBay listing price when item value changes (best-effort). */
export async function syncEbayListingPriceForItem(item: Item): Promise<boolean> {
  if (!item.resaleListingUrl) return false
  const conn = getEbayConnection()
  if (!conn || !isEbayConnected(conn)) return false
  const price = suggestListingPrice(item)
  if (price == null || price <= 0) return false
  await updateEbayListingPrice({
    conn,
    sku: item.resaleListingSku || item.id,
    listingUrl: item.resaleListingUrl,
    price,
  })
  return true
}

/** Push gallery photos to a live eBay listing. */
export async function syncEbayListingPhotosForItem(item: Item): Promise<boolean> {
  if (!item.resaleListingUrl) return false
  const conn = getEbayConnection()
  if (!conn || !isEbayConnected(conn)) return false
  const photos = itemPhotoList(item)
  if (photos.length === 0) return false

  const images = await photosToPayload(photos)
  const data = await cloudJson<{ accessToken?: string; expiresIn?: number }>(
    '/api/ebay/sync-images',
    {
      refreshToken: conn.refreshToken,
      sku: (item.resaleListingSku || item.id).replace(/[^\w-]/g, '_').slice(0, 50),
      images,
    },
  )

  if (data.accessToken && data.expiresIn) {
    saveEbayConnection({
      ...conn,
      accessToken: data.accessToken,
      expiresAt: Date.now() + data.expiresIn * 1000,
    })
  }
  return true
}

/** End a live eBay listing (withdraw + remove offer). */
export async function delistEbayListing(opts: {
  conn: EbayConnection
  sku?: string
  listingUrl?: string
  listingId?: string
}): Promise<void> {
  const conn = opts.conn
  if (!conn.refreshToken) throw new EbayError('Connect eBay in Settings first.')
  const data = await cloudJson<{ accessToken?: string; expiresIn?: number }>('/api/ebay/delist', {
    refreshToken: conn.refreshToken,
    sku: opts.sku?.replace(/[^\w-]/g, '_').slice(0, 50),
    listingUrl: opts.listingUrl,
    listingId: opts.listingId,
  })
  if (data.accessToken && data.expiresIn) {
    saveEbayConnection({
      ...conn,
      accessToken: data.accessToken,
      expiresAt: Date.now() + data.expiresIn * 1000,
    })
  }
}
