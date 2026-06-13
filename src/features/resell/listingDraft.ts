import { formatCurrency } from '@/lib/format'
import type { Item } from '@/types'

/** Listing copy generated from the inventory ledger — works with any marketplace. */
export interface ListingDraft {
  title: string
  description: string
  price: number | null
}

function suggestPrice(item: Item): number | null {
  const base = item.value ?? item.purchaseCost
  if (base == null || base <= 0) return null
  const padded = base * 1.15
  if (padded < 5) return Math.max(1, Math.round(padded))
  return Math.floor(padded) + 0.99
}

export function buildListingDraft(item: Item): ListingDraft {
  const title = item.name.slice(0, 80)

  const lines: string[] = []
  if (item.notes?.trim()) lines.push(item.notes.trim())
  if (item.purchaseDate) {
    lines.push(`Purchased ${item.purchaseDate}${item.receipt ? ' (original receipt on file)' : ''}.`)
  } else if (item.receipt) {
    lines.push('Original receipt on file.')
  }
  if (item.model3d) {
    lines.push('Fully documented with a 360° 3D scan — what you see is exactly what you get.')
  }
  lines.push('Tracked in a digital inventory ledger since acquisition — clean provenance, smoke-free storage.')
  if ((item.quantity ?? 1) > 1) lines.push(`Listing is for ONE unit (${item.quantity} available).`)

  return { title, description: lines.join('\n\n'), price: suggestPrice(item) }
}

export function buildListingDraftForDecor(name: string, rarity: string): ListingDraft {
  return {
    title: `${name} — 3D printed decor`.slice(0, 80),
    description: [
      `Unique AI-forged ${rarity} decor piece, 3D printed in full color from the original textured model.`,
      'One-of-a-kind digital design — you receive the physical print shown.',
      'Ships carefully packed. Tracked in a digital inventory ledger since creation.',
    ].join('\n\n'),
    price: 14.99,
  }
}

export function describeDraft(d: ListingDraft): string {
  return `${d.title}\n\n${d.description}${d.price != null ? `\n\nAsking: ${formatCurrency(d.price)}` : ''}`
}

export async function copyDraft(d: ListingDraft): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(describeDraft(d))
    return true
  } catch {
    return false
  }
}

/** Parse a pasted marketplace listing URL (eBay, etc.). */
export function normalizeListingUrl(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  try {
    const u = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`)
    const host = u.hostname.replace(/^www\./, '')
    if (host === 'ebay.com' || host.endsWith('.ebay.com')) return u.toString()
    return null
  } catch {
    return null
  }
}

export const EBAY_SELL_URL = 'https://www.ebay.com/sl/sell'
