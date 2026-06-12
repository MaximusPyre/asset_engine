import { CapacitorHttp } from '@capacitor/core'
import { isNativePlatform } from '@/lib/platform'
import { db } from '@/db/database'
import { MANTICORE_3D_ENDPOINT, MANTICORE_3D_APP_KEY } from '@/features/scan3d/mesh3d'
import { addDiamonds, diamondBalance, spendDiamonds } from '@/features/game/wallet'
import { confirmDiamondSpend } from '@/features/game/diamondConfirm'
import { appraiseDiamondCost } from '@/features/game/economy'
import type { Item } from '@/types'

/**
 * AI Appraiser (Pro): estimates resale values for unpriced items so the
 * whole inventory becomes an AI-valued digital twin.
 *
 * Two modes:
 * - Manticore Cloud (default once the AI proxy is deployed): zero setup,
 *   charged in diamonds — 1 💎 per 20 items, per 40 with the Pro discount.
 *   Diamonds are charged up front and the unused share is refunded if a
 *   batch fails mid-run.
 * - BYO OpenAI key (advanced, Settings → AI & Cloud): direct calls, free
 *   from us, user pays OpenAI.
 *
 * Estimates land in `item.value`, so every valuation rollup updates live.
 */

const KEY_STORAGE = 'manticore.appraiser.apiKey'
const API_URL = 'https://api.openai.com/v1/chat/completions'
const MODEL = 'gpt-4o-mini'
const BATCH_SIZE = 20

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

type ItemPayload = { id: string; name: string; notes?: string; quantity?: number }
type Valued = { id?: string; value?: number }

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

/** One batch via the Manticore AI proxy (our key, server-side prompt). */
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

/** One batch straight to OpenAI with the user's own key. */
async function byoBatch(items: ItemPayload[], key: string): Promise<Valued[]> {
  const listing = items
    .map(
      (i) =>
        `- id: ${i.id} | name: ${i.name}${i.notes ? ` | notes: ${i.notes.slice(0, 120)}` : ''}${
          (i.quantity ?? 1) > 1 ? ` | qty: ${i.quantity} (value PER UNIT)` : ''
        }`,
    )
    .join('\n')

  const { status, data } = await httpJson({
    url: API_URL,
    headers: { Authorization: `Bearer ${key}` },
    body: {
      model: MODEL,
      response_format: { type: 'json_object' },
      temperature: 0.2,
      messages: [
        {
          role: 'system',
          content:
            'You are a secondhand-market appraiser. Estimate fair used resale value in USD for household items based on their names and notes. Be realistic: generic used goods are cheap; only known brands/models carry premiums. Respond ONLY with JSON: {"values": [{"id": "<item id>", "value": <number>}]}. Use 0 if an item is unidentifiable.',
        },
        { role: 'user', content: `Appraise these items:\n${listing}` },
      ],
    },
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
  const choices = data.choices as { message?: { content?: string } }[] | undefined
  const content = choices?.[0]?.message?.content
  if (!content) throw new AppraiseError('The AI returned an empty response.')
  try {
    const parsed = JSON.parse(content)
    return Array.isArray(parsed.values) ? parsed.values : []
  } catch {
    throw new AppraiseError('Could not parse the AI response — try again.')
  }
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
    diamondsSpent = appraiseDiamondCost(items.length)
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

  for (let start = 0; start < items.length; start += BATCH_SIZE) {
    const batch = items.slice(start, start + BATCH_SIZE)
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

    onProgress(Math.min(start + BATCH_SIZE, items.length), items.length)
  }

  return { appraised, totalValue, diamondsSpent }
}
