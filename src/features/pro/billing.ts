import { isNativePlatform } from '@/lib/platform'
import { PRO_BASE_PLAN_ID, PRO_PRODUCT_ID, PRO_SUBSCRIPTION_ID } from './config'
import { DIAMOND_PACKS } from '@/features/game/economy'
import { addDiamonds, emitLoot } from '@/features/game/wallet'

/**
 * Thin wrapper around `capacitor-plugin-cdv-purchase` (direct Google Play
 * Billing). The plugin is imported dynamically and only on native, so it never
 * enters the web bundle or runs in the browser dev server.
 *
 * Entitlement source of truth on device: Google Play caches owned purchases,
 * so `store.owned(PRO_PRODUCT_ID)` survives offline and reinstalls.
 */

type StoreModule = typeof import('capacitor-plugin-cdv-purchase')

interface BillingState {
  owned: boolean
  /** Localized price string, e.g. "$14.99". */
  price?: string
  /** Localized prices for diamond packs, keyed by product id. */
  packPrices: Record<string, string>
}

let storeMod: StoreModule | null = null
let initialized = false
let onChange: ((state: BillingState) => void) | null = null

function currentState(): BillingState {
  if (!storeMod) return { owned: false, packPrices: {} }
  const { store, Platform } = storeMod
  // Subscription is the lead offer; legacy one-time owners stay entitled.
  const sub = store.get(PRO_SUBSCRIPTION_ID, Platform.GOOGLE_PLAY)
  const legacy = store.get(PRO_PRODUCT_ID, Platform.GOOGLE_PLAY)
  const packPrices: Record<string, string> = {}
  for (const pack of DIAMOND_PACKS) {
    const price = store.get(pack.id, Platform.GOOGLE_PLAY)?.pricing?.price
    if (price) packPrices[pack.id] = price
  }
  return {
    owned: store.owned(PRO_SUBSCRIPTION_ID) || store.owned(PRO_PRODUCT_ID),
    price: sub?.pricing?.price ?? legacy?.pricing?.price,
    packPrices,
  }
}

/* ----------------------- diamond pack fulfillment ----------------------- */

const GRANTED_TX_KEY = 'manticore.iap.grantedTx'

function grantedTxIds(): string[] {
  try {
    return JSON.parse(localStorage.getItem(GRANTED_TX_KEY) ?? '[]')
  } catch {
    return []
  }
}

/** Credit a purchased pack exactly once per Play transaction id. */
function grantPack(productId: string, txId: string) {
  const pack = DIAMOND_PACKS.find((p) => p.id === productId)
  if (!pack) return
  const granted = grantedTxIds()
  if (granted.includes(txId)) return
  addDiamonds(pack.diamonds)
  emitLoot(`💎 +${pack.diamonds} diamonds — thank you!`)
  try {
    localStorage.setItem(
      GRANTED_TX_KEY,
      JSON.stringify([...granted, txId].slice(-100)),
    )
  } catch {
    // storage unavailable — worst case a re-grant on the same device
  }
}

function emit() {
  onChange?.(currentState())
}

/**
 * Initialize billing on native. Safe to call once; subsequent calls are no-ops.
 * Calls `listener` whenever ownership or pricing changes.
 */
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
      // Legacy one-time unlock: kept registered so early buyers stay Pro.
      {
        id: PRO_PRODUCT_ID,
        type: ProductType.NON_CONSUMABLE,
        platform: Platform.GOOGLE_PLAY,
      },
      // Diamond packs (consumable currency).
      ...DIAMOND_PACKS.map((pack) => ({
        id: pack.id,
        type: ProductType.CONSUMABLE,
        platform: Platform.GOOGLE_PLAY,
      })),
    ])

    // No server-side validation: this is a local-only app, so we finish the
    // transaction directly once Play approves it. Diamond packs are credited
    // before finishing (idempotent per transaction id).
    store
      .when()
      .approved((tx) => {
        for (const p of tx.products) grantPack(p.id, tx.transactionId)
        tx.finish()
      })
      .finished(() => emit())
      .productUpdated(() => emit())
      .receiptUpdated(() => emit())

    await store.initialize([Platform.GOOGLE_PLAY])
    emit()
  } catch (err) {
    console.error('[billing] init failed', err)
    initialized = false
  }
}

/** Launch the Google Play purchase flow for the Pro subscription. */
export async function purchasePro(): Promise<void> {
  if (!storeMod) throw new Error('Store unavailable on this device.')
  const { store, Platform } = storeMod
  const sub = store.get(PRO_SUBSCRIPTION_ID, Platform.GOOGLE_PLAY)
  const legacy = store.get(PRO_PRODUCT_ID, Platform.GOOGLE_PLAY)
  // Prefer the configured base plan (Play offer ids embed the base plan id);
  // fall back to the product's default offer if the lookup misses.
  const planOffer = sub?.offers?.find((o) => o.id.includes(PRO_BASE_PLAN_ID))
  const offer = planOffer ?? sub?.getOffer() ?? legacy?.getOffer()
  if (!offer) throw new Error('Pro is not available right now. Try again later.')
  await store.order(offer)
}

/** Launch the Google Play purchase flow for a diamond pack. */
export async function purchaseDiamondPack(productId: string): Promise<void> {
  if (!storeMod) throw new Error('Store unavailable on this device.')
  const { store, Platform } = storeMod
  const offer = store.get(productId, Platform.GOOGLE_PLAY)?.getOffer()
  if (!offer) throw new Error('That pack is not available right now. Try again later.')
  await store.order(offer)
}

/** Re-sync owned purchases from Google Play (restore on a new device). */
export async function restorePurchases(): Promise<void> {
  if (!storeMod) throw new Error('Store unavailable on this device.')
  await storeMod.store.restorePurchases()
  emit()
}

export function getBillingState(): BillingState {
  return currentState()
}
