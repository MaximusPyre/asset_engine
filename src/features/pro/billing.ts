import { isNativePlatform } from '@/lib/platform'
import { PRO_BASE_PLAN_ID, PRO_SUBSCRIPTION_ID } from './config'
import { DIAMOND_PACKS } from '@/features/game/economy'
import { grantDiamondsSecure } from '@/features/account/walletCloud'
import { emitLoot } from '@/features/game/wallet'

/**
 * Thin wrapper around `capacitor-plugin-cdv-purchase` (direct Google Play
 * Billing). Subscriptions are checked via receipt expiry — not just
 * store.owned(), which can flicker false before Play responds.
 */

type StoreModule = typeof import('capacitor-plugin-cdv-purchase')

interface BillingState {
  owned: boolean
  price?: string
  packPrices: Record<string, string>
}

interface ProEntitlementCache {
  active: boolean
  /** ms — subscription expiry + grace; keep Pro until this passes. */
  until?: number
  checkedAt: number
}

const PRO_CACHE_KEY = 'manticore.pro.entitlement'
/** Grace after last confirmed active check (covers Play receipt lag). */
const PRO_STICKY_MS = 72 * 60 * 60 * 1000

let storeMod: StoreModule | null = null
let initialized = false
let receiptsReady = false
let onChange: ((state: BillingState) => void) | null = null

function readProCache(): ProEntitlementCache | null {
  try {
    const raw = localStorage.getItem(PRO_CACHE_KEY)
    return raw ? (JSON.parse(raw) as ProEntitlementCache) : null
  } catch {
    return null
  }
}

function writeProCache(cache: ProEntitlementCache) {
  try {
    localStorage.setItem(PRO_CACHE_KEY, JSON.stringify(cache))
    localStorage.setItem(
      'manticore.pro.owned',
      String(Boolean(cache.active && (cache.until ?? 0) > Date.now())),
    )
  } catch {
    // ignore
  }
}

function cacheSaysActive(): boolean {
  const c = readProCache()
  if (!c?.active) return false
  return (c.until ?? 0) > Date.now()
}

function getSubscriptionExpiryMs(
  store: StoreModule['store'],
  Platform: StoreModule['Platform'],
): number | null {
  const product = store.get(PRO_SUBSCRIPTION_ID, Platform.GOOGLE_PLAY)
  if (!product) return null

  const local = store.findInLocalReceipts(product)
  if (local?.expirationDate) return local.expirationDate.getTime()

  for (const tx of store.localTransactions ?? []) {
    const match = tx.products?.some((p) => p.id === PRO_SUBSCRIPTION_ID)
    if (match && tx.expirationDate) return tx.expirationDate.getTime()
  }
  return null
}

/** True when Play reports an active monthly subscription. */
function isSubscriptionActive(
  store: StoreModule['store'],
  Platform: StoreModule['Platform'],
): boolean {
  if (store.owned(PRO_SUBSCRIPTION_ID)) return true

  const product = store.get(PRO_SUBSCRIPTION_ID, Platform.GOOGLE_PLAY)
  if (product?.owned) return true

  const expiry = getSubscriptionExpiryMs(store, Platform)
  if (expiry != null && expiry > Date.now()) return true

  // Auto-renewing Google Play sub before expiryTime is populated.
  if (product) {
    const tx = store.findInLocalReceipts(product)
    if (tx && !tx.isConsumed && !tx.isPending && !tx.expirationDate) {
      const state = String(tx.state ?? '')
      if (state === 'approved' || state === 'finished') return true
    }
  }

  return false
}

function currentState(): BillingState {
  if (!storeMod) {
    return { owned: cacheSaysActive(), packPrices: {} }
  }

  const { store, Platform } = storeMod
  const sub = store.get(PRO_SUBSCRIPTION_ID, Platform.GOOGLE_PLAY)
  const packPrices: Record<string, string> = {}
  for (const pack of DIAMOND_PACKS) {
    const price = store.get(pack.id, Platform.GOOGLE_PLAY)?.pricing?.price
    if (price) packPrices[pack.id] = price
  }

  const active = isSubscriptionActive(store, Platform)
  const expiry = getSubscriptionExpiryMs(store, Platform)
  const stickyUntil = Math.max(
    Date.now() + PRO_STICKY_MS,
    expiry != null ? expiry + 24 * 60 * 60 * 1000 : 0,
  )

  if (active) {
    writeProCache({ active: true, until: stickyUntil, checkedAt: Date.now() })
    return { owned: true, price: sub?.pricing?.price, packPrices }
  }

  // Play still loading — don't strip Pro on a transient false.
  if (!receiptsReady && cacheSaysActive()) {
    return { owned: true, price: sub?.pricing?.price, packPrices }
  }

  if (cacheSaysActive()) {
    return { owned: true, price: sub?.pricing?.price, packPrices }
  }

  writeProCache({ active: false, checkedAt: Date.now() })
  return { owned: false, price: sub?.pricing?.price, packPrices }
}

const GRANTED_TX_KEY = 'manticore.iap.grantedTx'

function grantedTxIds(): string[] {
  try {
    return JSON.parse(localStorage.getItem(GRANTED_TX_KEY) ?? '[]')
  } catch {
    return []
  }
}

function grantPack(productId: string, txId: string) {
  const pack = DIAMOND_PACKS.find((p) => p.id === productId)
  if (!pack) return
  const granted = grantedTxIds()
  if (granted.includes(txId)) return
  void grantDiamondsSecure(pack.diamonds, 'iap', `iap:${productId}:${txId}`).then(() => {
    emitLoot(`💎 +${pack.diamonds} diamonds — thank you!`)
  })
  try {
    localStorage.setItem(
      GRANTED_TX_KEY,
      JSON.stringify([...granted, txId].slice(-100)),
    )
  } catch {
    // ignore
  }
}

function emit() {
  onChange?.(currentState())
}

export async function initBilling(
  listener: (state: BillingState) => void,
): Promise<void> {
  onChange = listener
  if (!isNativePlatform() || initialized) return
  initialized = true

  try {
    storeMod = await import('capacitor-plugin-cdv-purchase')
    const { store, ProductType, Platform, LogLevel } = storeMod

    store.verbosity = LogLevel.WARNING

    store.register([
      {
        id: PRO_SUBSCRIPTION_ID,
        type: ProductType.PAID_SUBSCRIPTION,
        platform: Platform.GOOGLE_PLAY,
      },
      ...DIAMOND_PACKS.map((pack) => ({
        id: pack.id,
        type: ProductType.CONSUMABLE,
        platform: Platform.GOOGLE_PLAY,
      })),
    ])

    store
      .when()
      .approved((tx) => {
        for (const p of tx.products) {
          if (p.id === PRO_SUBSCRIPTION_ID) {
            writeProCache({
              active: true,
              until: Date.now() + PRO_STICKY_MS,
              checkedAt: Date.now(),
            })
          } else {
            grantPack(p.id, tx.transactionId)
          }
        }
        tx.finish()
      })
      .finished(() => emit())
      .productUpdated(() => emit())
      .receiptUpdated(() => emit())
      .receiptsReady(() => {
        receiptsReady = true
        emit()
      })

    store.ready(() => {
      receiptsReady = true
      emit()
    })

    await store.initialize([Platform.GOOGLE_PLAY])
    receiptsReady = true
    emit()
  } catch (err) {
    console.error('[billing] init failed', err)
    initialized = false
  }
}

export async function purchasePro(): Promise<void> {
  if (!storeMod) throw new Error('Store unavailable on this device.')
  const { store, Platform } = storeMod
  const sub = store.get(PRO_SUBSCRIPTION_ID, Platform.GOOGLE_PLAY)
  const planOffer = sub?.offers?.find((o) => o.id.includes(PRO_BASE_PLAN_ID))
  const offer = planOffer ?? sub?.getOffer()
  if (!offer) throw new Error('Pro is not available right now. Try again later.')
  await store.order(offer)
}

export async function purchaseDiamondPack(productId: string): Promise<void> {
  if (!storeMod) throw new Error('Store unavailable on this device.')
  const { store, Platform } = storeMod
  const offer = store.get(productId, Platform.GOOGLE_PLAY)?.getOffer()
  if (!offer) throw new Error('That pack is not available right now. Try again later.')
  await store.order(offer)
}

export async function restorePurchases(): Promise<void> {
  if (!storeMod) throw new Error('Store unavailable on this device.')
  await storeMod.store.restorePurchases()
  receiptsReady = true
  emit()
}

export function getBillingState(): BillingState {
  return currentState()
}
