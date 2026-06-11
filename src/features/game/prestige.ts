/**
 * Prestige: infinite progression past the achievement list. Ranks are earned
 * by total items catalogued (quantity counts — a box of 50 screws is 50).
 * Rank r needs 500·r·(r+1) items, so: 1,000 → 3,000 → 6,000 → 10,000 → …
 * The title ladder ends in "Eternal Collector N", which counts up forever.
 */

const TITLES = [
  'Curator',
  'Master Curator',
  'Museum Keeper',
  'Grand Archivist',
  'Archivist Supreme',
] as const

const RANKS_PER_TITLE = 3

export interface PrestigeInfo {
  /** 0 = no prestige yet. */
  rank: number
  /** e.g. "Curator II" or "Eternal Collector VII". null before rank 1. */
  name: string | null
  /** Items catalogued within the current rank band. */
  current: number
  /** Items needed to clear the next rank. */
  target: number
  /** 0-1 progress toward the next rank. */
  progress: number
  nextName: string
}

/** Cumulative items needed to hold rank r. */
export function prestigeThreshold(rank: number): number {
  return 500 * rank * (rank + 1)
}

export function prestigeName(rank: number): string | null {
  if (rank <= 0) return null
  const titleIdx = Math.floor((rank - 1) / RANKS_PER_TITLE)
  if (titleIdx < TITLES.length) {
    const sub = ((rank - 1) % RANKS_PER_TITLE) + 1
    return `${TITLES[titleIdx]} ${roman(sub)}`
  }
  // Past the ladder: infinite numerals.
  const eternal = rank - TITLES.length * RANKS_PER_TITLE
  return `Eternal Collector ${roman(eternal)}`
}

export function prestigeInfo(itemsCatalogued: number): PrestigeInfo {
  let rank = 0
  while (itemsCatalogued >= prestigeThreshold(rank + 1)) rank++
  const floor = prestigeThreshold(rank)
  const ceil = prestigeThreshold(rank + 1)
  const current = itemsCatalogued - floor
  const target = ceil - floor
  return {
    rank,
    name: prestigeName(rank),
    current,
    target,
    progress: target === 0 ? 0 : current / target,
    nextName: prestigeName(rank + 1)!,
  }
}

/** Roman numerals for arbitrary positive integers. */
export function roman(n: number): string {
  if (n <= 0) return String(n)
  const table: Array<[number, string]> = [
    [1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'],
    [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'],
    [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I'],
  ]
  let out = ''
  for (const [value, glyph] of table) {
    while (n >= value) {
      out += glyph
      n -= value
    }
  }
  return out
}

// --- Wealth tiers ---------------------------------------------------------------

export interface WealthTier {
  name: string
  emoji: string
  threshold: number
}

export const WEALTH_TIERS: WealthTier[] = [
  { name: 'Penny Stash', emoji: '🪙', threshold: 100 },
  { name: 'Side Hustle', emoji: '💵', threshold: 1_000 },
  { name: 'Treasure Chest', emoji: '🧰', threshold: 5_000 },
  { name: "Dragon's Hoard", emoji: '🐉', threshold: 10_000 },
  { name: 'Vault Keeper', emoji: '🏦', threshold: 50_000 },
  { name: 'Fort Knox', emoji: '🏰', threshold: 100_000 },
  { name: 'Tycoon', emoji: '🎩', threshold: 500_000 },
  { name: 'Museum Grade', emoji: '🏛️', threshold: 1_000_000 },
]

export interface WealthInfo {
  tier: WealthTier | null
  next: WealthTier | null
  /** 0-1 progress from the current tier to the next. */
  progress: number
}

export function wealthInfo(totalValue: number): WealthInfo {
  let tier: WealthTier | null = null
  let next: WealthTier | null = null
  for (const t of WEALTH_TIERS) {
    if (totalValue >= t.threshold) tier = t
    else {
      next = t
      break
    }
  }
  const floor = tier?.threshold ?? 0
  const ceil = next?.threshold ?? floor
  const progress = next ? (totalValue - floor) / (ceil - floor) : 1
  return { tier, next, progress: Math.max(0, Math.min(1, progress)) }
}
