import type { GameStats } from './xp'

export interface AchievementProgress {
  current: number
  target: number
}

export interface AchievementDef {
  id: string
  title: string
  description: string
  emoji: string
  /** Bonus coins paid out when unlocked. */
  coins: number
  progress: (stats: GameStats) => AchievementProgress
}

const count =
  (key: keyof GameStats, target: number) =>
  (stats: GameStats): AchievementProgress => ({
    current: Math.min(stats[key] as number, target),
    target,
  })

export const ACHIEVEMENTS: AchievementDef[] = [
  {
    id: 'first_container',
    title: 'Box One',
    description: 'Create your first container',
    emoji: '📦',
    coins: 50,
    progress: count('containers', 1),
  },
  {
    id: 'first_building',
    title: 'Home Base',
    description: 'Add your first location',
    emoji: '🏠',
    coins: 75,
    progress: count('buildings', 1),
  },
  {
    id: 'first_room',
    title: 'Room to Grow',
    description: 'Add your first room',
    emoji: '🚪',
    coins: 50,
    progress: count('rooms', 1),
  },
  {
    id: 'ten_containers',
    title: 'Quartermaster',
    description: 'Catalogue 10 containers',
    emoji: '🗃️',
    coins: 100,
    progress: count('containers', 10),
  },
  {
    id: 'fifty_containers',
    title: 'Logistics Chief',
    description: 'Catalogue 50 containers',
    emoji: '🚚',
    coins: 250,
    progress: count('containers', 50),
  },
  {
    id: 'hundred_items',
    title: 'Curator',
    description: 'Catalogue 100 items',
    emoji: '📚',
    coins: 200,
    progress: count('items', 100),
  },
  {
    id: 'five_hundred_items',
    title: 'Lovingly Hoarded',
    description: 'Catalogue 500 items',
    emoji: '🐉',
    coins: 500,
    progress: count('items', 500),
  },
  {
    id: 'thousand_items',
    title: 'The Ten-Thousand-Hour Stack',
    description: 'Catalogue 1,000 items',
    emoji: '🌌',
    coins: 1000,
    progress: count('items', 1000),
  },
  {
    id: 'first_fixture',
    title: 'Decorator',
    description: 'Place your first furniture on a map',
    emoji: '🪑',
    coins: 50,
    progress: count('fixtures', 1),
  },
  {
    id: 'ten_fixtures',
    title: 'Interior Designer',
    description: 'Place 10 pieces of furniture',
    emoji: '🛋️',
    coins: 150,
    progress: count('fixtures', 10),
  },
  {
    id: 'first_mapped_room',
    title: 'Cartographer',
    description: 'Fully map a room (furnished + all containers placed)',
    emoji: '🗺️',
    coins: 200,
    progress: count('fullyMappedRooms', 1),
  },
  {
    id: 'three_mapped_rooms',
    title: 'Master Cartographer',
    description: 'Fully map 3 rooms',
    emoji: '🏆',
    coins: 400,
    progress: count('fullyMappedRooms', 3),
  },
  {
    id: 'placed_twenty',
    title: 'Sharpshooter',
    description: 'Pin 20 containers onto room maps',
    emoji: '🎯',
    coins: 200,
    progress: count('placedContainers', 20),
  },
  {
    id: 'first_tag',
    title: 'Tagged In',
    description: 'Claim your first QR/NFC tag',
    emoji: '🏷️',
    coins: 75,
    progress: count('tags', 1),
  },
  {
    id: 'first_value',
    title: 'Appraiser',
    description: 'Set a value on an item',
    emoji: '💰',
    coins: 50,
    progress: count('itemsWithValue', 1),
  },
  {
    id: 'value_10k',
    title: "Dragon's Hoard",
    description: 'Reach $10,000 in tracked value',
    emoji: '💎',
    coins: 500,
    progress: (stats) => ({
      current: Math.min(Math.round(stats.totalValue), 10000),
      target: 10000,
    }),
  },
  {
    id: 'photos_25',
    title: 'Archivist',
    description: 'Photograph 25 items',
    emoji: '📸',
    coins: 150,
    progress: count('itemsWithPhoto', 25),
  },
  // ---- Provenance: the insurance ledger is the real endgame. ----
  {
    id: 'first_receipt',
    title: 'Paper Trail',
    description: 'Attach your first receipt — proof of purchase is insurance gold',
    emoji: '🧾',
    coins: 75,
    progress: count('itemsWithReceipt', 1),
  },
  {
    id: 'receipts_10',
    title: 'The Auditor',
    description: 'Keep 10 receipts on file',
    emoji: '🗂️',
    coins: 200,
    progress: count('itemsWithReceipt', 10),
  },
  {
    id: 'receipts_50',
    title: 'Forensic Accountant',
    description: 'Keep 50 receipts on file',
    emoji: '🕵️',
    coins: 500,
    progress: count('itemsWithReceipt', 50),
  },
  {
    id: 'documented_5',
    title: 'Claim-Proof',
    description: 'Fully document 5 items (photo + value + purchase record)',
    emoji: '🛡️',
    coins: 150,
    progress: count('fullyDocumentedItems', 5),
  },
  {
    id: 'documented_50',
    title: 'Adjuster\u2019s Nightmare',
    description: 'Fully document 50 items — your claim files itself',
    emoji: '⚖️',
    coins: 600,
    progress: count('fullyDocumentedItems', 50),
  },
]

export function isUnlocked(def: AchievementDef, stats: GameStats): boolean {
  const p = def.progress(stats)
  return p.current >= p.target
}
