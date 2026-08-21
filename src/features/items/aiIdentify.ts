import { CapacitorHttp } from '@capacitor/core'
import { isNativePlatform } from '@/lib/platform'
import { MANTICORE_3D_ENDPOINT, MANTICORE_3D_APP_KEY } from '@/features/scan3d/mesh3d'
import { identifyItemDiamondCost } from '@/features/game/economy'
import { effectiveDiamondBalance, grantDiamondsSecure, spendDiamondsSecure } from '@/features/account/walletCloud'
import { confirmDiamondSpend } from '@/features/game/diamondConfirm'
import type { ItemKind } from '@/types'

/**
 * AI Identify — one product photo → name, notes, and optional resale value.
 * Uses Manticore Cloud vision (gpt-4o-mini). Charged in diamonds up front,
 * refunded on failure (mirrors receipt import / appraiser).
 */

export interface IdentifiedItem {
  name: string
  notes?: string
  value?: number
  itemKind?: ItemKind
  diamondsCharged: number
}

export class IdentifyError extends Error {}

export const identifyItemEnabled = () => Boolean(MANTICORE_3D_ENDPOINT)

async function blobToBase64(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer()
  const bytes = new Uint8Array(buf)
  let binary = ''
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!)
  return btoa(binary)
}

async function postJson(path: string, body: unknown) {
  const url = `${MANTICORE_3D_ENDPOINT}${path}`
  const headers = { 'X-MAE-App': MANTICORE_3D_APP_KEY, 'Content-Type': 'application/json' }
  if (isNativePlatform()) {
    const res = await CapacitorHttp.request({ method: 'POST', url, headers, data: body })
    return { status: res.status, data: (res.data ?? {}) as Record<string, unknown> }
  }
  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  })
  return { status: res.status, data: (await res.json().catch(() => ({}))) as Record<string, unknown> }
}

/** Send a product photo through the AI identifier. */
export async function identifyItemFromPhoto(photo: Blob): Promise<IdentifiedItem> {
  if (!identifyItemEnabled()) {
    throw new IdentifyError('AI Identify needs Manticore Cloud — check Settings → AI & Cloud.')
  }

  const cost = identifyItemDiamondCost()
  if (cost > 0) {
    if (effectiveDiamondBalance() < cost) {
      throw new IdentifyError(
        `AI Identify costs ${cost} 💎 and you have ${effectiveDiamondBalance()} 💎 — watch a rewarded ad for diamonds, or go Pro for monthly grants.`,
      )
    }
    if (!(await confirmDiamondSpend(cost, 'Identify this item from its photo'))) {
      throw new IdentifyError('Cancelled — no diamonds were spent.')
    }
    if (!(await spendDiamondsSecure(cost))) {
      throw new IdentifyError('Could not charge diamonds.')
    }
  }

  const imageBase64 = await blobToBase64(photo)
  const mime = photo.type.startsWith('image/') ? photo.type : 'image/jpeg'

  let data: Record<string, unknown>
  try {
    const res = await postJson('/api/identify-item', { imageBase64, mime })
    if (res.status >= 400) {
      throw new IdentifyError(
        typeof res.data.error === 'string'
          ? res.data.error
          : `Identify failed (${res.status}).`,
      )
    }
    data = res.data
  } catch (err) {
    if (cost > 0) {
      void grantDiamondsSecure(cost, 'identify_refund', `identify-refund:${Date.now()}`)
    }
    throw err instanceof IdentifyError
      ? err
      : new IdentifyError('Identify failed — check your connection.')
  }

  const name = typeof data.name === 'string' ? data.name.trim().slice(0, 120) : ''
  if (!name) {
    if (cost > 0) {
      void grantDiamondsSecure(cost, 'identify_refund', `identify-empty:${Date.now()}`)
    }
    throw new IdentifyError(
      "The AI couldn't recognize that item — try a clearer, well-lit photo.",
    )
  }

  const notesRaw = typeof data.notes === 'string' ? data.notes.trim().slice(0, 500) : ''
  const valueNum = Number(data.value)
  const kindRaw = data.itemKind === 'food' ? 'food' : 'general'

  return {
    name,
    notes: notesRaw || undefined,
    value: Number.isFinite(valueNum) && valueNum > 0 ? Math.round(valueNum * 100) / 100 : undefined,
    itemKind: kindRaw,
    diamondsCharged: cost,
  }
}
