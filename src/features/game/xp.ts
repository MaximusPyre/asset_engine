/**
 * XP, levels, and coins — fully derived from inventory stats so progress is
 * retroactive (open the app after months of cataloguing and you're already
 * level 12) and impossible to corrupt: the inventory IS the save file.
 */

export interface GameStats {
  buildings: number
  rooms: number
  containers: number
  items: number
  totalQuantity: number
  fixtures: number
  tags: number
  placedContainers: number
  itemsWithPhoto: number
  itemsWithValue: number
  totalValue: number
  fullyMappedRooms: number
  /** Provenance: items with a receipt attached (the paper trail). */
  itemsWithReceipt: number
  /** Items with photo + value + purchase record — insurance-grade docs. */
  fullyDocumentedItems: number
  /** Realized net gains from sold items (after fees & cost basis). */
  realizedGain: number
  /** Distinct container types in use (collection sets). */
  containerTypesUsed: string[]
  /** Distinct fixture kinds placed (collection sets). */
  fixtureKindsUsed: string[]
  /** Distinct floor styles applied to rooms (collection sets). */
  floorStylesUsed: string[]
}

export const EMPTY_STATS: GameStats = {
  buildings: 0,
  rooms: 0,
  containers: 0,
  items: 0,
  totalQuantity: 0,
  fixtures: 0,
  tags: 0,
  placedContainers: 0,
  itemsWithPhoto: 0,
  itemsWithValue: 0,
  totalValue: 0,
  fullyMappedRooms: 0,
  itemsWithReceipt: 0,
  fullyDocumentedItems: 0,
  realizedGain: 0,
  containerTypesUsed: [],
  fixtureKindsUsed: [],
  floorStylesUsed: [],
}

/** XP weight per unit of real cataloguing work. */
const XP_WEIGHTS: Record<
  keyof Omit<
    GameStats,
    | 'totalQuantity'
    | 'totalValue'
    | 'realizedGain'
    | 'containerTypesUsed'
    | 'fixtureKindsUsed'
    | 'floorStylesUsed'
  >,
  number
> = {
  buildings: 40,
  rooms: 25,
  containers: 12,
  items: 6,
  fixtures: 8,
  tags: 10,
  placedContainers: 6,
  itemsWithPhoto: 2,
  itemsWithValue: 2,
  fullyMappedRooms: 50,
  // Provenance pays: receipts and fully documented items are the real work.
  itemsWithReceipt: 4,
  fullyDocumentedItems: 6,
}

export function computeXp(stats: GameStats): number {
  let xp = 0
  for (const [key, weight] of Object.entries(XP_WEIGHTS)) {
    xp += (stats[key as keyof GameStats] as number) * weight
  }
  return xp
}

/** Total XP required to be at `level` (level 1 = 0 XP, then triangular growth). */
export function xpForLevel(level: number): number {
  return 50 * (level - 1) * level
}

export function levelFromXp(xp: number): number {
  let level = 1
  while (xpForLevel(level + 1) <= xp) level++
  return level
}

export interface LevelInfo {
  level: number
  /** XP gathered within the current level. */
  current: number
  /** XP needed to go from this level to the next. */
  needed: number
  /** 0-1 progress toward the next level. */
  progress: number
}

export function levelInfo(xp: number): LevelInfo {
  const level = levelFromXp(xp)
  const floor = xpForLevel(level)
  const ceil = xpForLevel(level + 1)
  const needed = ceil - floor
  const current = xp - floor
  return { level, current, needed, progress: needed === 0 ? 1 : current / needed }
}

/** Coins drip from XP; achievements pay bonus coins on top. */
export function coinsFromXp(xp: number): number {
  return Math.floor(xp / 10)
}

/** Flavor title per level band — pure fun. */
export function levelTitle(level: number): string {
  if (level >= 30) return 'Asset Overlord'
  if (level >= 20) return 'Grandmaster Curator'
  if (level >= 15) return 'Warehouse Wizard'
  if (level >= 10) return 'Inventory Architect'
  if (level >= 7) return 'Master Organizer'
  if (level >= 5) return 'Box Whisperer'
  if (level >= 3) return 'Catalogue Cadet'
  return 'Fresh Stacker'
}
