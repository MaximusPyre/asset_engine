import { formatCurrency } from '@/lib/format'
import type { Item } from '@/types'

/** Listing copy generated from the inventory ledger — works with any marketplace. */
export interface ListingDraft {
  title: string
  description: string
  price: number | null
}

const EBAY_TITLE_MAX = 80
const CONDITION_USED = /\b(pre-?owned|used|open box|refurb|renewed|vintage|antique)\b/i
const CONDITION_NEW = /\b(new|sealed|unopened|nib|bnib|factory sealed|brand new)\b/i
const SKIP_WORDS = new Set(['a', 'an', 'the', 'and', 'or', 'for', 'with', 'of', 'in', 'to'])

function suggestPrice(item: Item): number | null {
  const base = item.value ?? item.purchaseCost
  if (base == null || base <= 0) return null
  const padded = base * 1.15
  if (padded < 5) return Math.max(1, Math.round(padded))
  return Math.floor(padded) + 0.99
}

/** Listing ask from inventory value (15% markup, .99 charm pricing). */
export function suggestListingPrice(item: Pick<Item, 'value' | 'purchaseCost'>): number | null {
  return suggestPrice(item as Item)
}

/** Title-case a product name without breaking acronyms (USB, RTX, …). */
function titleCaseName(raw: string): string {
  return raw
    .trim()
    .replace(/\s+/g, ' ')
    .split(' ')
    .map((word) => {
      if (!word) return word
      if (/^[A-Z0-9][A-Z0-9+./-]*$/.test(word)) return word
      if (/^\d/.test(word)) return word
      const lower = word.toLowerCase()
      if (SKIP_WORDS.has(lower)) return lower
      return lower.charAt(0).toUpperCase() + lower.slice(1)
    })
    .join(' ')
}

function inferConditionLabel(item: Item): 'New' | 'Pre-Owned' {
  const hay = `${item.name} ${item.notes ?? ''}`
  if (CONDITION_NEW.test(hay)) return 'New'
  if (CONDITION_USED.test(hay)) return 'Pre-Owned'
  if (item.purchaseDate) {
    const bought = Date.parse(item.purchaseDate)
    if (Number.isFinite(bought) && Date.now() - bought < 45 * 86_400_000) return 'New'
  }
  return 'Pre-Owned'
}

/** Pull short spec phrases from notes for titles (first line, comma-separated bits). */
function specHintsFromNotes(notes?: string): string[] {
  if (!notes?.trim()) return []
  const first = notes.trim().split(/\n/)[0] ?? ''
  return first
    .split(/[,;|/]/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 3 && s.length <= 40)
    .slice(0, 2)
}

function fitTitle(parts: string[]): string {
  let title = parts.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim()
  if (title.length <= EBAY_TITLE_MAX) return title
  // Drop trailing segments until it fits.
  while (parts.length > 1 && title.length > EBAY_TITLE_MAX) {
    parts.pop()
    title = parts.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim()
  }
  if (title.length <= EBAY_TITLE_MAX) return title
  return title.slice(0, EBAY_TITLE_MAX - 1).trimEnd() + '…'
}

function buildEbayTitle(item: Item): string {
  const name = titleCaseName(item.name)
  const condition = inferConditionLabel(item)
  const parts: string[] = []

  const nameHasCondition = CONDITION_NEW.test(name) || CONDITION_USED.test(name)
  if (!nameHasCondition && condition === 'New') parts.push('New')
  parts.push(name)

  if (!nameHasCondition && condition === 'Pre-Owned' && !/\b(vintage|antique)\b/i.test(name)) {
    parts.push('Pre-Owned')
  }

  for (const hint of specHintsFromNotes(item.notes)) {
    if (!name.toLowerCase().includes(hint.toLowerCase())) parts.push(hint)
  }

  if ((item.quantity ?? 1) > 1) parts.push('Single')

  return fitTitle(parts)
}

function bulletLines(lines: string[]): string {
  return lines.map((l) => `• ${l}`).join('\n')
}

function buildEbayDescription(item: Item): string {
  const name = titleCaseName(item.name)
  const condition = inferConditionLabel(item)
  const qty = item.quantity ?? 1
  const sections: string[] = []

  sections.push(name)
  sections.push('')

  sections.push('CONDITION')
  if (condition === 'New') {
    sections.push(
      'New / unused item from a smoke-free home. Photos show the actual item you will receive.',
    )
  } else {
    sections.push(
      'Pre-owned item from a smoke-free home. Inspected, stored carefully, and photographed before listing.',
    )
  }
  sections.push('')

  const detailLines: string[] = []
  if (item.notes?.trim()) {
    detailLines.push(...item.notes.trim().split(/\n/).filter(Boolean))
  }
  if (item.purchaseDate) {
    detailLines.push(
      `Originally purchased ${item.purchaseDate}${
        item.purchaseCost != null && item.purchaseCost > 0
          ? ` (${formatCurrency(item.purchaseCost)})`
          : ''
      }.`,
    )
  }
  if (item.receipt && !detailLines.some((l) => /receipt/i.test(l))) {
    detailLines.push('Original receipt available for serious buyers.')
  }
  if (item.model3d) {
    detailLines.push('Documented with a detailed 360° scan — what you see is what you get.')
  }
  if (qty > 1) {
    detailLines.push(`Listing is for ONE unit (${qty} available — message to buy multiples).`)
  }

  if (detailLines.length) {
    sections.push('DETAILS')
    sections.push(bulletLines(detailLines))
    sections.push('')
  }

  const included: string[] = ['The item shown in the photos']
  if (item.receipt && (item.value ?? 0) >= 75) {
    included.push('Copy of original receipt (on request)')
  }
  sections.push("WHAT'S INCLUDED")
  sections.push(bulletLines(included))
  sections.push('')

  sections.push('SHIPPING')
  sections.push(
    'Packed securely and shipped within 1–2 business days of cleared payment. US buyers only unless noted otherwise.',
  )
  sections.push('')

  sections.push('QUESTIONS')
  sections.push(
    'Message before buying if you need extra photos, measurements, or shipping quotes. Thanks for looking!',
  )

  return sections.join('\n').trim()
}

export function buildListingDraft(item: Item): ListingDraft {
  return {
    title: buildEbayTitle(item),
    description: buildEbayDescription(item),
    price: suggestPrice(item),
  }
}

export function buildListingDraftForDecor(name: string, rarity: string): ListingDraft {
  const title = fitTitle([titleCaseName(name), '3D Printed Decor', rarity])
  return {
    title,
    description: [
      titleCaseName(name),
      '',
      'CONDITION',
      'New, custom 3D-printed piece — made to order from an original digital design.',
      '',
      'DETAILS',
      bulletLines([
        `${rarity} rarity AI-forged decor — full-color textured print`,
        'One-of-a-kind design; you receive the physical print shown',
        'Lightweight, display-ready — great for shelves, desks, or collections',
      ]),
      '',
      "WHAT'S INCLUDED",
      bulletLines(['The 3D-printed piece pictured', 'Careful protective packaging']),
      '',
      'SHIPPING',
      'Ships within 3–5 business days after printing. Packed to prevent damage in transit.',
      '',
      'QUESTIONS',
      'Message for custom colors or bundle pricing on multiple pieces.',
    ].join('\n'),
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
