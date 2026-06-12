import { CapacitorHttp } from '@capacitor/core'
import { isNativePlatform } from '@/lib/platform'
import { db } from '@/db/database'
import type { Item } from '@/types'

/**
 * AI Appraiser (Pro): estimates resale values for unpriced items using an
 * OpenAI-compatible chat API (BYO key). Items are appraised in batches from
 * name + notes + quantity; estimates land in `item.value` so every existing
 * valuation rollup (rooms, buildings, net worth) lights up immediately.
 */

const KEY_STORAGE = 'manticore.appraiser.apiKey'
const API_URL = 'https://api.openai.com/v1/chat/completions'
const MODEL = 'gpt-4o-mini'
const BATCH_SIZE = 20

export class AppraiseError extends Error {}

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

/** Items eligible for appraisal: no value set yet. */
export function unpricedItems(items: Item[]): Item[] {
  return items.filter((i) => i.value == null || i.value === 0)
}

async function chat(key: string, prompt: string): Promise<string> {
  const body = {
    model: MODEL,
    response_format: { type: 'json_object' },
    temperature: 0.2,
    messages: [
      {
        role: 'system',
        content:
          'You are a secondhand-market appraiser. Estimate fair used resale value in USD for household items based on their names and notes. Be realistic: generic used goods are cheap; only known brands/models carry premiums. Respond ONLY with JSON: {"values": [{"id": "<item id>", "value": <number>}]}. Use 0 if an item is unidentifiable.',
      },
      { role: 'user', content: prompt },
    ],
  }

  let status: number
  let data: { choices?: { message?: { content?: string } }[]; error?: { message?: string } }
  if (isNativePlatform()) {
    const res = await CapacitorHttp.request({
      method: 'POST',
      url: API_URL,
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
      },
      data: body,
    })
    status = res.status
    data = res.data
  } else {
    const res = await fetch(API_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    })
    status = res.status
    data = await res.json().catch(() => ({}))
  }

  if (status === 401 || status === 403) {
    throw new AppraiseError('The API key was rejected — check it and try again.')
  }
  if (status === 429) {
    throw new AppraiseError('Rate limited / out of API credit — wait a bit or top up.')
  }
  if (status >= 400) {
    throw new AppraiseError(data.error?.message ?? `Appraisal request failed (${status}).`)
  }
  const content = data.choices?.[0]?.message?.content
  if (!content) throw new AppraiseError('The AI returned an empty response.')
  return content
}

export interface AppraiseResult {
  appraised: number
  totalValue: number
}

/**
 * Appraise the given items in batches, writing each estimate to the
 * database as it lands. `onProgress(done, total)` fires after every batch.
 */
export async function appraiseItems(
  items: Item[],
  onProgress: (done: number, total: number) => void,
): Promise<AppraiseResult> {
  const key = getAppraiserKey()
  if (!key) throw new AppraiseError('No API key configured.')

  let appraised = 0
  let totalValue = 0

  for (let start = 0; start < items.length; start += BATCH_SIZE) {
    const batch = items.slice(start, start + BATCH_SIZE)
    const listing = batch
      .map(
        (i) =>
          `- id: ${i.id} | name: ${i.name}${i.notes ? ` | notes: ${i.notes.slice(0, 120)}` : ''}${
            (i.quantity ?? 1) > 1 ? ` | qty: ${i.quantity} (value PER UNIT)` : ''
          }`,
      )
      .join('\n')

    const content = await chat(key, `Appraise these items:\n${listing}`)

    let parsed: { values?: { id?: string; value?: number }[] }
    try {
      parsed = JSON.parse(content)
    } catch {
      throw new AppraiseError('Could not parse the AI response — try again.')
    }

    const byId = new Map(batch.map((i) => [i.id, i]))
    for (const v of parsed.values ?? []) {
      if (!v.id || typeof v.value !== 'number' || !byId.has(v.id)) continue
      const value = Math.max(0, Math.round(v.value * 100) / 100)
      if (value <= 0) continue
      await db.items.update(v.id, { value })
      appraised++
      totalValue += value * (byId.get(v.id)!.quantity ?? 1)
    }

    onProgress(Math.min(start + BATCH_SIZE, items.length), items.length)
  }

  return { appraised, totalValue }
}
