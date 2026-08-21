import { CapacitorHttp } from '@capacitor/core'
import { isNativePlatform } from '@/lib/platform'
import { MANTICORE_3D_ENDPOINT, MANTICORE_3D_APP_KEY } from '@/features/scan3d/mesh3d'
import { receiptImportDiamondCost } from '@/features/game/economy'
import { effectiveDiamondBalance, grantDiamondsSecure, spendDiamondsSecure } from '@/features/account/walletCloud'
import { confirmDiamondSpend } from '@/features/game/diamondConfirm'
import type { ReceiptScan } from './receiptOcr'

/**
 * AI receipt import — one scanned receipt becomes a reviewable list of line
 * items that bulk-add into a container, each pre-documented with purchase
 * date, unit cost, and the receipt photo (the provenance trifecta).
 *
 * The OCR happens on-device (free, ML Kit); only the resulting TEXT goes to
 * the Manticore AI proxy, never the photo. Charged in diamonds up front and
 * refunded on failure, mirroring the appraiser.
 */

export interface ParsedReceiptItem {
  name: string
  quantity: number
  /** Unit price when the model could attribute one. */
  price?: number
}

export interface ParsedReceipt {
  merchant?: string
  /** ISO date (YYYY-MM-DD). */
  date?: string
  total?: number
  items: ParsedReceiptItem[]
  /** Diamonds actually charged (after refunds), for UI messaging. */
  diamondsCharged: number
}

export class ReceiptImportError extends Error {}

export const receiptImportEnabled = () =>
  isNativePlatform() && MANTICORE_3D_ENDPOINT !== ''

async function postJson(path: string, body: unknown) {
  const res = await CapacitorHttp.request({
    method: 'POST',
    url: `${MANTICORE_3D_ENDPOINT}${path}`,
    headers: { 'X-MAE-App': MANTICORE_3D_APP_KEY, 'Content-Type': 'application/json' },
    data: body,
  })
  return { status: res.status, data: (res.data ?? {}) as Record<string, unknown> }
}

function sanitizeItems(raw: unknown): ParsedReceiptItem[] {
  if (!Array.isArray(raw)) return []
  const out: ParsedReceiptItem[] = []
  for (const r of raw as Array<Record<string, unknown>>) {
    const name = typeof r?.name === 'string' ? r.name.trim().slice(0, 120) : ''
    if (!name) continue
    const q = Number(r?.quantity)
    const p = Number(r?.price)
    out.push({
      name,
      quantity: Number.isFinite(q) && q >= 1 ? Math.min(Math.round(q), 999) : 1,
      price: Number.isFinite(p) && p > 0 ? Math.round(p * 100) / 100 : undefined,
    })
    if (out.length >= 80) break
  }
  return out
}

/**
 * Send a captured receipt's OCR text through the AI parser. Charges diamonds
 * (free for Pro) before the call and refunds when the call fails or finds
 * nothing usable.
 */
export async function parseReceiptWithAI(scan: ReceiptScan): Promise<ParsedReceipt> {
  if (!receiptImportEnabled()) {
    throw new ReceiptImportError('Receipt import needs the app + Manticore Cloud.')
  }
  if (scan.rawText.trim().length < 10) {
    throw new ReceiptImportError(
      "Couldn't read any text on that receipt — try a flatter, brighter shot.",
    )
  }

  const cost = receiptImportDiamondCost()
  if (cost > 0) {
    if (effectiveDiamondBalance() < cost) {
      throw new ReceiptImportError(
        `Receipt import costs ${cost} 💎 and you have ${effectiveDiamondBalance()} 💎 — grab a pack in the Coin Store (or go Pro: free imports).`,
      )
    }
    if (!(await confirmDiamondSpend(cost, 'AI-read this receipt into items'))) {
      throw new ReceiptImportError('Cancelled — no diamonds were spent.')
    }
    if (!(await spendDiamondsSecure(cost))) {
      throw new ReceiptImportError('Could not charge diamonds.')
    }
  }

  let data: Record<string, unknown>
  try {
    const res = await postJson('/api/receipt-parse', { text: scan.rawText })
    if (res.status >= 400) {
      throw new ReceiptImportError(
        typeof res.data.error === 'string'
          ? res.data.error
          : `Receipt parse failed (${res.status}).`,
      )
    }
    data = res.data
  } catch (err) {
    if (cost > 0) {
      void grantDiamondsSecure(cost, 'receipt_refund', `receipt-refund:${Date.now()}`)
    }
    throw err instanceof ReceiptImportError
      ? err
      : new ReceiptImportError('Receipt parse failed — check your connection.')
  }

  const items = sanitizeItems(data.items)
  if (items.length === 0) {
    if (cost > 0) {
      void grantDiamondsSecure(cost, 'receipt_refund', `receipt-empty:${Date.now()}`)
    }
    throw new ReceiptImportError(
      "The AI couldn't find line items on that receipt. You can still attach it to an item manually.",
    )
  }

  return {
    merchant: typeof data.merchant === 'string' ? data.merchant.slice(0, 80) : undefined,
    date: typeof data.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data.date)
      ? data.date
      : scan.purchaseDate,
    total: typeof data.total === 'number' && data.total > 0 ? data.total : scan.purchaseCost,
    items,
    diamondsCharged: cost,
  }
}
