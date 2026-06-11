import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '@/db/database'
import {
  computeXp,
  coinsFromXp,
  levelInfo,
  levelTitle,
  EMPTY_STATS,
  type GameStats,
  type LevelInfo,
} from './xp'
import { ACHIEVEMENTS, isUnlocked, type AchievementDef } from './achievements'

const UNLOCKS_KEY = 'manticore.game.unlocks'
const SPENT_KEY = 'manticore.game.spentCoins'

/** Mirrors RoomBuildMeter's "Fully mapped" rank (3+ fixtures, all placed). */
const FURNISH_TARGET = 3

type UnlockMap = Record<string, string> // achievement id → ISO timestamp

function readUnlocks(): UnlockMap {
  try {
    return JSON.parse(localStorage.getItem(UNLOCKS_KEY) ?? '{}') as UnlockMap
  } catch {
    return {}
  }
}

function writeUnlocks(map: UnlockMap) {
  localStorage.setItem(UNLOCKS_KEY, JSON.stringify(map))
}

function readSpent(): number {
  const n = Number(localStorage.getItem(SPENT_KEY))
  return Number.isFinite(n) ? n : 0
}

export interface AchievementState {
  def: AchievementDef
  unlocked: boolean
  unlockedAt: string | null
  current: number
  target: number
}

export interface GameState {
  ready: boolean
  stats: GameStats
  xp: number
  level: LevelInfo
  title: string
  coins: number
  achievements: AchievementState[]
  unlockedCount: number
  /** Most recent fresh unlock awaiting a celebration toast. */
  recentUnlock: AchievementDef | null
  dismissUnlock: () => void
}

/** Live inventory stats that drive XP and achievements. */
function useGameStats(): GameStats | undefined {
  return useLiveQuery(async () => {
    const [buildings, rooms, boxes, items, fixtures, tags] = await Promise.all([
      db.buildings.count(),
      db.rooms.toArray(),
      db.boxes.toArray(),
      db.items.toArray(),
      db.fixtures.toArray(),
      db.tags.count(),
    ])

    const fixturesByRoom = new Map<string, number>()
    for (const f of fixtures) {
      fixturesByRoom.set(f.roomId, (fixturesByRoom.get(f.roomId) ?? 0) + 1)
    }

    let placedContainers = 0
    const roomContainers = new Map<string, { total: number; placed: number }>()
    for (const b of boxes) {
      const placed = b.x != null && b.y != null
      if (placed) placedContainers++
      if (b.parentType === 'room' && b.parentId) {
        const entry = roomContainers.get(b.parentId) ?? { total: 0, placed: 0 }
        entry.total++
        if (placed) entry.placed++
        roomContainers.set(b.parentId, entry)
      }
    }

    let fullyMappedRooms = 0
    for (const room of rooms) {
      const rc = roomContainers.get(room.id)
      const furnished = (fixturesByRoom.get(room.id) ?? 0) >= FURNISH_TARGET
      if (furnished && rc && rc.total > 0 && rc.placed === rc.total) {
        fullyMappedRooms++
      }
    }

    let totalQuantity = 0
    let itemsWithPhoto = 0
    let itemsWithValue = 0
    let totalValue = 0
    for (const it of items) {
      totalQuantity += it.quantity ?? 1
      if (it.photo) itemsWithPhoto++
      if (it.value != null && it.value > 0) {
        itemsWithValue++
        totalValue += it.value * (it.quantity ?? 1)
      }
    }

    const stats: GameStats = {
      buildings,
      rooms: rooms.length,
      containers: boxes.length,
      items: items.length,
      totalQuantity,
      fixtures: fixtures.length,
      tags,
      placedContainers,
      itemsWithPhoto,
      itemsWithValue,
      totalValue,
      fullyMappedRooms,
    }
    return stats
  }, [])
}

/**
 * The whole game state in one hook. Pass `trackUnlocks` from exactly one
 * always-mounted component (the toaster) so each fresh achievement is
 * persisted and celebrated exactly once.
 */
export function useGame(options?: { trackUnlocks?: boolean }): GameState {
  const trackUnlocks = options?.trackUnlocks ?? false
  const stats = useGameStats()
  const [unlocks, setUnlocks] = useState<UnlockMap>(readUnlocks)
  const [toastQueue, setToastQueue] = useState<AchievementDef[]>([])

  // Detect & persist fresh unlocks (single writer: the toaster).
  useEffect(() => {
    if (!trackUnlocks || !stats) return
    const stored = readUnlocks()
    const fresh = ACHIEVEMENTS.filter(
      (def) => !stored[def.id] && isUnlocked(def, stats),
    )
    if (fresh.length === 0) return
    const now = new Date().toISOString()
    for (const def of fresh) stored[def.id] = now
    writeUnlocks(stored)
    setUnlocks({ ...stored })
    setToastQueue((q) => [...q, ...fresh])
  }, [trackUnlocks, stats])

  const safeStats = stats ?? EMPTY_STATS
  const xp = computeXp(safeStats)
  const level = levelInfo(xp)

  const achievements: AchievementState[] = ACHIEVEMENTS.map((def) => {
    const p = def.progress(safeStats)
    const derivedUnlocked = p.current >= p.target
    return {
      def,
      // Once earned, always earned — even if items get deleted later.
      unlocked: derivedUnlocked || Boolean(unlocks[def.id]),
      unlockedAt: unlocks[def.id] ?? null,
      current: p.current,
      target: p.target,
    }
  })

  const achievementCoins = achievements
    .filter((a) => a.unlocked)
    .reduce((sum, a) => sum + a.def.coins, 0)
  const coins = Math.max(0, coinsFromXp(xp) + achievementCoins - readSpent())

  return {
    ready: stats !== undefined,
    stats: safeStats,
    xp,
    level,
    title: levelTitle(level.level),
    coins,
    achievements,
    unlockedCount: achievements.filter((a) => a.unlocked).length,
    recentUnlock: toastQueue[0] ?? null,
    dismissUnlock: () => setToastQueue((q) => q.slice(1)),
  }
}
