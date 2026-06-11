import type { FixtureKind } from '@/types'

/**
 * The build palette: every stationary structure that can be dropped onto a
 * room map. Sizes are fractions of the room canvas, tuned for the default
 * 1400x900 room so a bed reads bigger than a lamp.
 */

export type FixtureCategory =
  | 'furniture'
  | 'appliance'
  | 'structure'
  | 'garage'
  | 'decor'
  | 'special'

/** Phrase used when a container sits within the fixture's footprint. */
export type InsidePreposition = 'under' | 'on' | 'in' | 'behind' | 'at'

export interface FixtureSpec {
  kind: FixtureKind
  label: string
  emoji: string
  category: FixtureCategory
  /** Default footprint as a fraction of the room canvas (w × h). */
  w: number
  h: number
  /** Map tint (hex). */
  color: string
  /** "under the bed", "on the rug", "in the closet", "behind the sofa". */
  inside: InsidePreposition
  /** Coin-store exclusive: must be purchased before it appears unlocked. */
  premium?: boolean
}

export const FIXTURE_CATALOG: FixtureSpec[] = [
  // Furniture
  { kind: 'bed', label: 'Bed', emoji: '🛏️', category: 'furniture', w: 0.22, h: 0.3, color: '#818cf8', inside: 'under' },
  { kind: 'sofa', label: 'Sofa', emoji: '🛋️', category: 'furniture', w: 0.24, h: 0.13, color: '#f59e0b', inside: 'behind' },
  { kind: 'armchair', label: 'Armchair', emoji: '💺', category: 'furniture', w: 0.11, h: 0.12, color: '#fbbf24', inside: 'behind' },
  { kind: 'desk', label: 'Desk', emoji: '🖥️', category: 'furniture', w: 0.18, h: 0.1, color: '#38bdf8', inside: 'under' },
  { kind: 'table', label: 'Table', emoji: '🍽️', category: 'furniture', w: 0.18, h: 0.18, color: '#a78bfa', inside: 'under' },
  { kind: 'dresser', label: 'Dresser', emoji: '🗄️', category: 'furniture', w: 0.14, h: 0.08, color: '#c084fc', inside: 'in' },
  { kind: 'wardrobe', label: 'Wardrobe', emoji: '🚪', category: 'furniture', w: 0.14, h: 0.08, color: '#e879f9', inside: 'in' },
  { kind: 'bookshelf', label: 'Bookshelf', emoji: '📚', category: 'furniture', w: 0.16, h: 0.07, color: '#fb7185', inside: 'on' },

  // Appliances
  { kind: 'tv', label: 'TV', emoji: '📺', category: 'appliance', w: 0.14, h: 0.05, color: '#475569', inside: 'behind' },
  { kind: 'fridge', label: 'Fridge', emoji: '🧊', category: 'appliance', w: 0.09, h: 0.09, color: '#67e8f9', inside: 'in' },
  { kind: 'stove', label: 'Stove', emoji: '🍳', category: 'appliance', w: 0.09, h: 0.09, color: '#f87171', inside: 'at' },
  { kind: 'washer', label: 'Washer', emoji: '🧺', category: 'appliance', w: 0.09, h: 0.09, color: '#7dd3fc', inside: 'at' },
  { kind: 'sink', label: 'Sink', emoji: '🚰', category: 'appliance', w: 0.08, h: 0.07, color: '#5eead4', inside: 'under' },
  { kind: 'toilet', label: 'Toilet', emoji: '🚽', category: 'appliance', w: 0.07, h: 0.08, color: '#94a3b8', inside: 'behind' },
  { kind: 'bathtub', label: 'Bathtub', emoji: '🛁', category: 'appliance', w: 0.2, h: 0.1, color: '#22d3ee', inside: 'at' },

  // Structure
  { kind: 'door', label: 'Door', emoji: '🚪', category: 'structure', w: 0.09, h: 0.035, color: '#a16207', inside: 'at' },
  { kind: 'window', label: 'Window', emoji: '🪟', category: 'structure', w: 0.12, h: 0.03, color: '#60a5fa', inside: 'at' },
  { kind: 'closet', label: 'Closet', emoji: '🧥', category: 'structure', w: 0.16, h: 0.09, color: '#fda4af', inside: 'in' },
  { kind: 'stairs', label: 'Stairs', emoji: '🪜', category: 'structure', w: 0.1, h: 0.22, color: '#9ca3af', inside: 'under' },
  { kind: 'fireplace', label: 'Fireplace', emoji: '🔥', category: 'structure', w: 0.13, h: 0.07, color: '#fb923c', inside: 'at' },
  { kind: 'counter', label: 'Counter', emoji: '🧱', category: 'structure', w: 0.26, h: 0.08, color: '#d6d3d1', inside: 'under' },

  // Garage & work
  { kind: 'workbench', label: 'Workbench', emoji: '🔧', category: 'garage', w: 0.22, h: 0.09, color: '#fbbf24', inside: 'under' },
  { kind: 'toolchest', label: 'Tool chest', emoji: '🧰', category: 'garage', w: 0.09, h: 0.07, color: '#ef4444', inside: 'in' },
  { kind: 'shelving', label: 'Shelving', emoji: '🗜️', category: 'garage', w: 0.2, h: 0.07, color: '#84cc16', inside: 'on' },
  { kind: 'safe', label: 'Safe', emoji: '🔒', category: 'garage', w: 0.07, h: 0.07, color: '#334155', inside: 'in' },
  { kind: 'pallet', label: 'Pallet', emoji: '🪵', category: 'garage', w: 0.13, h: 0.13, color: '#b45309', inside: 'on' },
  { kind: 'car', label: 'Vehicle', emoji: '🚗', category: 'garage', w: 0.18, h: 0.34, color: '#3b82f6', inside: 'in' },

  // Decor
  { kind: 'rug', label: 'Rug', emoji: '🧶', category: 'decor', w: 0.22, h: 0.16, color: '#f472b6', inside: 'on' },
  { kind: 'carpet', label: 'Carpet', emoji: '🟪', category: 'decor', w: 0.42, h: 0.34, color: '#a855f7', inside: 'on' },
  { kind: 'plant', label: 'Plant', emoji: '🪴', category: 'decor', w: 0.06, h: 0.06, color: '#4ade80', inside: 'behind' },
  { kind: 'lamp', label: 'Lamp', emoji: '💡', category: 'decor', w: 0.05, h: 0.05, color: '#fde047', inside: 'at' },

  // Special (coin-store exclusives)
  { kind: 'arcade', label: 'Arcade', emoji: '🕹️', category: 'special', w: 0.08, h: 0.07, color: '#a855f7', inside: 'at', premium: true },
  { kind: 'aquarium', label: 'Aquarium', emoji: '🐠', category: 'special', w: 0.14, h: 0.06, color: '#22d3ee', inside: 'at', premium: true },
  { kind: 'piano', label: 'Piano', emoji: '🎹', category: 'special', w: 0.16, h: 0.14, color: '#0f172a', inside: 'under', premium: true },
  { kind: 'fountain', label: 'Fountain', emoji: '⛲', category: 'special', w: 0.12, h: 0.12, color: '#38bdf8', inside: 'at', premium: true },
  { kind: 'statue', label: 'Statue', emoji: '🗿', category: 'special', w: 0.08, h: 0.08, color: '#78716c', inside: 'behind', premium: true },
  { kind: 'discoball', label: 'Disco ball', emoji: '🪩', category: 'special', w: 0.06, h: 0.06, color: '#e879f9', inside: 'under', premium: true },
]

export const FIXTURE_CATEGORIES: { id: FixtureCategory; label: string }[] = [
  { id: 'furniture', label: 'Furniture' },
  { id: 'appliance', label: 'Appliances' },
  { id: 'structure', label: 'Structure' },
  { id: 'garage', label: 'Garage & work' },
  { id: 'decor', label: 'Decor' },
  { id: 'special', label: '✨ Special' },
]

const byKind = new Map(FIXTURE_CATALOG.map((s) => [s.kind, s]))

export function fixtureSpec(kind: FixtureKind): FixtureSpec {
  return byKind.get(kind) ?? FIXTURE_CATALOG[0]!
}

/**
 * Name as it should read inside a sentence: default catalog names lowercase
 * naturally ("under the bed"); custom names keep their casing ("by the Red
 * toolbox" stays however the user typed it).
 */
export function fixturePhraseName(name: string, kind: FixtureKind): string {
  const spec = fixtureSpec(kind)
  return name === spec.label ? name.toLowerCase() : name
}
