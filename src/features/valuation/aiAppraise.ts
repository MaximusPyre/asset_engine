import { CapacitorHttp } from '@capacitor/core'
import { isNativePlatform } from '@/lib/platform'
import { db } from '@/db/database'
import { MANTICORE_3D_ENDPOINT, MANTICORE_3D_APP_KEY } from '@/features/scan3d/mesh3d'
import { addDiamonds, diamondBalance, spendDiamonds } from '@/features/game/wallet'
import { confirmDiamondSpend } from '@/features/game/diamondConfirm'
import { appraiseDiamondCost } from '@/features/game/economy'
import type { Item } from '@/types'
import {
  APPRAISE_BATCH_SIZE,
  APPRAISE_RESPONSES_URL,
  buildAppraiseRequest,
  parseAppraisalResponse,
  type ItemPayload,
  type Valued,
} from './appraiseApi'

/**
 * AI Appraiser (Pro): estimates resale values for unpriced items so the
 * whole inventory becomes an AI-valued digital twin.
 *
 * Uses OpenAI Responses API with hosted **web_search** — looks up current
 * used prices on eBay, Mercari, etc. before estimating.
 *
 * Two modes:
 * - Manticore Cloud (default): zero setup, charged in diamonds.
 * - BYO OpenAI key (Settings → AI & Cloud): direct calls, user pays OpenAI.
 *
 * Estimates land in `item.value`, so every valuation rollup updates live.
 */

const KEY_STORAGE = 'manticore.appraiser.apiKey'

export class AppraiseError extends Error {}

export const appraiseCloudEnabled = () => Boolean(MANTICORE_3D_ENDPOINT)

export function getAppraiserKey(): string {
  try {
    return localStorage.getItem(KEY_STORAGE) ?? ''
  } catch {
    return ''
  }
}

export function setAppraiserKey(key: string) {
  try {
    if (key.trim()) localStorage.setItem(KEY_STORAGE, key.trim())
    else localStorage.removeItem(KEY_STORAGE)
  } catch {
    // storage unavailable
  }
}

/** Active mode: cloud (diamonds) unless the user saved their own key. */
export function appraiserMode(): 'manticore' | 'byo' {
  if (getAppraiserKey()) return 'byo'
  if (appraiseCloudEnabled()) return 'manticore'
  return 'byo'
}

/** Items eligible for appraisal: no value set yet. */
export function unpricedItems(items: Item[]): Item[] {
  return items.filter((i) => i.value == null || i.value === 0)
}

async function httpJson(opts: {
  url: string
  headers: Record<string, string>
  body: unknown
}): Promise<{ status: number; data: Record<string, unknown> }> {
  if (isNativePlatform()) {
    const res = await CapacitorHttp.request({
      method: 'POST',
      url: opts.url,
      headers: { ...opts.headers, 'Content-Type': 'application/json' },
      data: opts.body,
    })
    return { status: res.status, data: res.data ?? {} }
  }
  const res = await fetch(opts.url, {
    method: 'POST',
    headers: { ...opts.headers, 'Content-Type': 'application/json' },
    body: JSON.stringify(opts.body),
  })
  return { status: res.status, data: await res.json().catch(() => ({})) }
}

/** One batch via the Manticore AI proxy (our key, server-side web search). */
async function cloudBatch(items: ItemPayload[]): Promise<Valued[]> {
  const { status, data } = await httpJson({
    url: `${MANTICORE_3D_ENDPOINT}/api/appraise`,
    headers: { 'X-MAE-App': MANTICORE_3D_APP_KEY },
    body: { items },
  })
  if (status >= 400) {
    throw new AppraiseError(
      typeof data.error === 'string' ? data.error : `Appraisal failed (${status}).`,
    )
  }
  return Array.isArray(data.values) ? (data.values as Valued[]) : []
}

/** One batch via OpenAI Responses + web_search with the user's own key. */
async function byoBatch(items: ItemPayload[], key: string): Promise<Valued[]> {
  const { status, data } = await httpJson({
    url: APPRAISE_RESPONSES_URL,
    headers: { Authorization: `Bearer ${key}` },
    body: buildAppraiseRequest(items),
  })

  if (status === 401 || status === 403) {
    throw new AppraiseError('The API key was rejected — check it and try again.')
  }
  if (status === 429) {
    throw new AppraiseError('Rate limited / out of API credit — wait a bit or top up.')
  }
  if (status >= 400) {
    const err = data.error as { message?: string } | undefined
    throw new AppraiseError(err?.message ?? `Appraisal request failed (${status}).`)
  }
  const values = parseAppraisalResponse(data)
  if (values.length === 0) {
    throw new AppraiseError('The AI returned an empty response — try again.')
  }
  return values
}

export interface AppraiseResult {
  appraised: number
  totalValue: number
  diamondsSpent: number
}

/**
 * Appraise the given items in batches, writing each estimate as it lands.
 * Cloud mode charges diamonds up front and refunds the unprocessed share if
 * a batch fails. `onProgress(done, total)` fires after every batch.
 */
export async function appraiseItems(
  items: Item[],
  onProgress: (done: number, total: number) => void,
  isPro = false,
): Promise<AppraiseResult> {
  const mode = appraiserMode()
  const key = getAppraiserKey()
  if (mode === 'byo' && !key) {
    throw new AppraiseError(
      appraiseCloudEnabled()
        ? 'No API key configured.'
        : 'Manticore Cloud appraisals are coming online — until then add your own OpenAI key in Settings → AI & Cloud.',
    )
  }

  // Cloud mode: charge diamonds for the whole run up front.
  let diamondsSpent = 0
  if (mode === 'manticore') {
    diamondsSpent = appraiseDiamondCost(items.length, isPro)
    if (diamondBalance() < diamondsSpent) {
      throw new AppraiseError(
        `This run costs ${diamondsSpent} 💎 and you have ${diamondBalance()} 💎 — grab a pack in the Coin Store.`,
      )
    }
    if (
      !(await confirmDiamondSpend(
        diamondsSpent,
        `AI-appraise ${items.length} item${items.length === 1 ? '' : 's'}`,
      ))
    ) {
      throw new AppraiseError('Cancelled — no diamonds were spent.')
    }
    spendDiamonds(diamondsSpent)
  }

  let appraised = 0
  let totalValue = 0

  for (let start = 0; start < items.length; start += APPRAISE_BATCH_SIZE) {
    const batch = items.slice(start, start + APPRAISE_BATCH_SIZE)
    const payload: ItemPayload[] = batch.map((i) => ({
      id: i.id,
      name: i.name,
      notes: i.notes,
      quantity: i.quantity,
    }))

    let values: Valued[]
    try {
      values = mode === 'manticore' ? await cloudBatch(payload) : await byoBatch(payload, key)
    } catch (err) {
      // Refund the share of diamonds covering items we never processed.
      if (mode === 'manticore') {
        const unprocessed = items.length - start
        const refund = Math.min(diamondsSpent, appraiseDiamondCost(unprocessed))
        if (refund > 0) {
          addDiamonds(refund)
          diamondsSpent -= refund
        }
      }
      throw err
    }

    const byId = new Map(batch.map((i) => [i.id, i]))
    for (const v of values) {
      if (!v.id || typeof v.value !== 'number' || !byId.has(v.id)) continue
      const value = Math.max(0, Math.round(v.value * 100) / 100)
      if (value <= 0) continue
      await db.items.update(v.id, { value })
      appraised++
      totalValue += value * (byId.get(v.id)!.quantity ?? 1)
    }

    onProgress(Math.min(start + APPRAISE_BATCH_SIZE, items.length), items.length)
  }

  return { appraised, totalValue, diamondsSpent }
}
