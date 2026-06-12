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
import {
  claimQuestReward,
  computeStreak,
  diamondBalance,
  ensureQuestDay,
  localDayKey,
  useWallet,
  type StreakInfo,
  type WalletState,
} from './wallet'
import { dailyQuests, questProgress, type QuestState } from './quests'
import { prestigeInfo, wealthInfo, type PrestigeInfo, type WealthInfo } from './prestige'

const UNLOCKS_KEY = 'manticore.game.unlocks'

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
  diamonds: number
  wallet: WalletState
  streak: StreakInfo
  prestige: PrestigeInfo
  wealth: WealthInfo
  quests: QuestState[]
  claimQuest: (id: string) => void
  achievements: AchievementState[]
  unlockedCount: number
  /** Most recent fresh unlock awaiting a celebration toast. */
  recentUnlock: AchievementDef | null
  dismissUnlock: () => void
}

/** Live inventory stats that drive XP, achievements, quests and collections. */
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
    const fixtureKinds = new Set<string>()
    for (const f of fixtures) {
      fixturesByRoom.set(f.roomId, (fixturesByRoom.get(f.roomId) ?? 0) + 1)
      fixtureKinds.add(f.kind)
    }

    let placedContainers = 0
    const containerTypes = new Set<string>()
    const roomContainers = new Map<string, { total: number; placed: number }>()
    for (const b of boxes) {
      if (b.containerType) containerTypes.add(b.containerType)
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
    const floorStyles = new Set<string>()
    for (const room of rooms) {
      if (room.floorStyle) floorStyles.add(room.floorStyle)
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
    let itemsWithReceipt = 0
    let fullyDocumentedItems = 0
    let realizedGain = 0
    for (const it of items) {
      const owned = it.status == null || it.status === 'owned'
      totalQuantity += it.quantity ?? 1
      if (it.photo) itemsWithPhoto++
      if (it.value != null && it.value > 0) {
        itemsWithValue++
        // Net worth only counts what you still own; sold/lost items stay in
        // the ledger but not in the balance.
        if (owned) totalValue += it.value * (it.quantity ?? 1)
      }
      if (it.receipt) itemsWithReceipt++
      if (it.photo && it.value != null && (it.purchaseDate || it.receipt)) {
        fullyDocumentedItems++
      }
      if (it.status === 'sold' && it.soldPrice != null) {
        realizedGain +=
          (it.soldPrice - (it.soldFees ?? 0) - (it.purchaseCost ?? 0)) * (it.quantity ?? 1)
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
      itemsWithReceipt,
      fullyDocumentedItems,
      realizedGain,
      containerTypesUsed: [...containerTypes],
      fixtureKindsUsed: [...fixtureKinds],
      floorStylesUsed: [...floorStyles],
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
  const wallet = useWallet()
  const [unlocks, setUnlocks] = useState<UnlockMap>(readUnlocks)
  const [toastQueue, setToastQueue] = useState<AchievementDef[]>([])

  // Detect & persist fresh unlocks; maintain the daily quest baseline
  // (single writer: the toaster).
  useEffect(() => {
    if (!trackUnlocks || !stats) return
    ensureQuestDay(stats)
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
  const coins = Math.max(
    0,
    coinsFromXp(xp) + achievementCoins + wallet.bonusCoins - wallet.spentCoins,
  )

  // Daily quests: progress vs today's baseline (zeroed if the day rolled over
  // and the toaster hasn't re-snapshotted yet).
  const day = localDayKey()
  const baseline =
    wallet.questBaseline?.day === day ? wallet.questBaseline.stats : safeStats
  const claimedToday = wallet.questClaims[day] ?? []
  const quests: QuestState[] = dailyQuests(day, wallet.questRolls?.[day] ?? 0).map((def) => {
    const current = stats ? questProgress(def, baseline, stats) : 0
    return {
      def,
      current,
      done: current >= def.amount,
      claimed: claimedToday.includes(def.id),
    }
  })

  const claimQuest = (id: string) => {
    const q = quests.find((q) => q.def.id === id)
    if (!q || !q.done || q.claimed) return
    claimQuestReward(id, q.def.coins, q.def.diamonds)
  }

  return {
    ready: stats !== undefined,
    stats: safeStats,
    xp,
    level,
    title: levelTitle(level.level),
    coins,
    diamonds: diamondBalance(wallet),
    wallet,
    streak: computeStreak(wallet),
    prestige: prestigeInfo(safeStats.totalQuantity),
    wealth: wealthInfo(safeStats.totalValue),
    quests,
    claimQuest,
    achievements,
    unlockedCount: achievements.filter((a) => a.unlocked).length,
    recentUnlock: toastQueue[0] ?? null,
    dismissUnlock: () => setToastQueue((q) => q.slice(1)),
  }
}
