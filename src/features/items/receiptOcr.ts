import { Camera, CameraResultType, CameraSource } from '@capacitor/camera'
import { CapacitorPluginMlKitTextRecognition } from '@pantrist/capacitor-plugin-ml-kit-text-recognition'
import { isNativePlatform } from '@/lib/platform'

/**
 * Receipt capture for the provenance ledger: photograph a receipt, OCR it
 * on-device (ML Kit), and pre-fill purchase date + amount. The receipt photo
 * itself is stored on the item — the paper trail insurers actually want.
 */

export interface ReceiptScan {
  receipt: Blob
  /** ISO date (YYYY-MM-DD) when one was confidently found. */
  purchaseDate?: string
  /** The receipt total, when one was confidently found. */
  purchaseCost?: number
  /** Raw OCR text, for debugging/confirmation UI. */
  rawText: string
}

export class ReceiptError extends Error {}

export const isReceiptScanSupported = () => isNativePlatform()

function base64ToBlob(base64: string, type = 'image/jpeg'): Blob {
  const bin = atob(base64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return new Blob([bytes], { type })
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
}

function plausible(y: number, m: number, d: number): string | null {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null
  const date = new Date(Date.UTC(y, m - 1, d))
  const now = Date.now()
  // Receipts live in the past — allow tomorrow (timezones) back to 1990.
  if (date.getTime() > now + 86_400_000) return null
  if (y < 1990) return null
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

/** Pull the most plausible purchase date out of OCR text. */
export function parseReceiptDate(text: string): string | undefined {
  const candidates: string[] = []

  // ISO: 2024-06-12
  for (const m of text.matchAll(/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/g)) {
    const iso = plausible(+m[1]!, +m[2]!, +m[3]!)
    if (iso) candidates.push(iso)
  }
  // US/EU numeric: 06/12/2024, 12.06.2024, 6-12-24
  for (const m of text.matchAll(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/g)) {
    const a = +m[1]!
    const b = +m[2]!
    let y = +m[3]!
    if (y < 100) y += 2000
    // Try MM/DD first (US receipts dominate), fall back to DD/MM.
    const iso = plausible(y, a, b) ?? plausible(y, b, a)
    if (iso) candidates.push(iso)
  }
  // Written: Jun 12, 2024 / 12 Jun 2024
  const mon = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*'
  for (const m of text.matchAll(new RegExp(`\\b${mon}\\.?\\s+(\\d{1,2})[,.]?\\s+(20\\d{2})`, 'gi'))) {
    const iso = plausible(+m[3]!, MONTHS[m[1]!.toLowerCase().slice(0, 3)]!, +m[2]!)
    if (iso) candidates.push(iso)
  }
  for (const m of text.matchAll(new RegExp(`\\b(\\d{1,2})\\s+${mon}\\.?\\s+(20\\d{2})`, 'gi'))) {
    const iso = plausible(+m[3]!, MONTHS[m[2]!.toLowerCase().slice(0, 3)]!, +m[1]!)
    if (iso) candidates.push(iso)
  }

  // Receipts usually print the transaction date once; take the most recent
  // plausible one (header reprints and "best before" dates skew older).
  return candidates.sort().at(-1)
}

/** Pull the receipt total out of OCR text. */
export function parseReceiptTotal(text: string): number | undefined {
  const lines = text.split(/\n+/)
  const amount = /(?:\$|€|£|USD\s*)?(\d{1,3}(?:[, ]\d{3})*[.,]\d{2})\b/g
  const toNum = (s: string) => {
    // Normalise 1,234.56 and 1.234,56 and "1 234,56".
    const cleaned = s.replace(/[ ,](?=\d{3}\b)/g, '')
    return Number(cleaned.replace(',', '.'))
  }

  // 1) Prefer lines mentioning a total (but not subtotal).
  let best: number | undefined
  for (const line of lines) {
    if (!/total|amount\s*due|balance/i.test(line) || /sub\s*-?total/i.test(line)) continue
    for (const m of line.matchAll(amount)) {
      const v = toNum(m[1]!)
      if (Number.isFinite(v) && v > 0 && (best === undefined || v > best)) best = v
    }
  }
  if (best !== undefined) return best

  // 2) Fall back to the largest money-looking number on the receipt.
  for (const m of text.matchAll(amount)) {
    const v = toNum(m[1]!)
    if (Number.isFinite(v) && v > 0 && v < 1_000_000 && (best === undefined || v > best)) {
      best = v
    }
  }
  return best
}

/**
 * Photograph a receipt and OCR it. Returns null if the user cancels the
 * camera. OCR failures still return the photo — the paper trail matters
 * more than the auto-fill.
 */
export async function captureReceipt(): Promise<ReceiptScan | null> {
  if (!isNativePlatform()) {
    throw new ReceiptError('Receipt scanning is only available in the app.')
  }

  let base64: string | undefined
  try {
    const photo = await Camera.getPhoto({
      quality: 85,
      allowEditing: false,
      resultType: CameraResultType.Base64,
      source: CameraSource.Prompt, // camera or an emailed-receipt screenshot
      correctOrientation: true,
    })
    base64 = photo.base64String
  } catch {
    return null
  }
  if (!base64) return null

  const receipt = base64ToBlob(base64)

  let rawText = ''
  try {
    const result = await CapacitorPluginMlKitTextRecognition.detectText({
      base64Image: base64,
    })
    rawText = result.text ?? ''
  } catch {
    // keep the photo even when OCR chokes
  }

  return {
    receipt,
    purchaseDate: parseReceiptDate(rawText),
    purchaseCost: parseReceiptTotal(rawText),
    rawText,
  }
}
