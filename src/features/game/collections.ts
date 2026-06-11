import { CONTAINER_TYPES } from '@/features/containers/containerTypes'
import { FIXTURE_CATALOG } from '@/features/mapping/fixtureCatalog'
import { FLOOR_STYLES } from '@/features/mapping/floorStyles'
import type { GameStats } from './xp'

/**
 * Collection sets: "own one of everything" pokédex-style boards derived from
 * real usage. Completing a set pays a one-time coin bounty.
 */

export interface CollectionEntry {
  key: string
  label: string
  emoji: string
}

export interface CollectionSet {
  id: string
  name: string
  emoji: string
  description: string
  rewardCoins: number
  entries: CollectionEntry[]
  /** Which stat array marks an entry as collected. */
  statKey: 'containerTypesUsed' | 'fixtureKindsUsed' | 'floorStylesUsed'
}

function fixtureEntries(category: string): CollectionEntry[] {
  return FIXTURE_CATALOG.filter(
    (s) => s.category === category && !s.premium,
  ).map((s) => ({ key: s.kind, label: s.label, emoji: s.emoji }))
}

export const COLLECTION_SETS: CollectionSet[] = [
  {
    id: 'set-containers',
    name: 'Container Connoisseur',
    emoji: '📦',
    description: 'Use every container type at least once',
    rewardCoins: 300,
    statKey: 'containerTypesUsed',
    entries: CONTAINER_TYPES.map((t) => ({
      key: t.value,
      label: t.label,
      emoji: t.emoji,
    })),
  },
  {
    id: 'set-furniture',
    name: 'Full House',
    emoji: '🛋️',
    description: 'Place every piece of furniture on your maps',
    rewardCoins: 250,
    statKey: 'fixtureKindsUsed',
    entries: fixtureEntries('furniture'),
  },
  {
    id: 'set-appliances',
    name: 'Appliance Aficionado',
    emoji: '🧊',
    description: 'Place every appliance on your maps',
    rewardCoins: 250,
    statKey: 'fixtureKindsUsed',
    entries: fixtureEntries('appliance'),
  },
  {
    id: 'set-workshop',
    name: 'Shop Foreman',
    emoji: '🔧',
    description: 'Place every workshop fixture',
    rewardCoins: 250,
    statKey: 'fixtureKindsUsed',
    entries: fixtureEntries('garage'),
  },
  {
    id: 'set-floors',
    name: 'Floor Sampler',
    emoji: '🪵',
    description: 'Try every floor material in your rooms',
    rewardCoins: 150,
    statKey: 'floorStylesUsed',
    entries: FLOOR_STYLES.map((f) => ({
      key: f.id,
      label: f.label,
      emoji: f.emoji,
    })),
  },
]

export interface CollectionState {
  set: CollectionSet
  collectedKeys: Set<string>
  collected: number
  total: number
  complete: boolean
}

export function collectionStates(stats: GameStats): CollectionState[] {
  return COLLECTION_SETS.filter((set) => set.entries.length > 0).map((set) => {
    const used = new Set(stats[set.statKey])
    const collectedKeys = new Set(
      set.entries.filter((e) => used.has(e.key)).map((e) => e.key),
    )
    return {
      set,
      collectedKeys,
      collected: collectedKeys.size,
      total: set.entries.length,
      complete: collectedKeys.size >= set.entries.length,
    }
  })
}
