import { useSyncExternalStore } from 'react'
import type { GameStats } from './xp'

/**
 * The player's wallet + cosmetic locker, persisted in localStorage.
 *
 * Coins are PARTLY derived (XP drip + achievement bonuses, see useGame) and
 * partly journaled here (quests, streaks). Diamonds are fully journaled —
 * they only come from level-ups, rewarded ads, quests, and the Pro monthly
 * grant. Spending is always journaled.
 */

const WALLET_KEY = 'manticore.game.wallet.v1'
/** Legacy key from v2.2.0 — migrated into the wallet on first load. */
const LEGACY_SPENT_KEY = 'manticore.game.spentCoins'

export type CosmeticSlot = 'theme' | 'marker' | 'badge'

export interface WalletState {
  /** Coins earned outside the derived formula (quests, streaks). */
  bonusCoins: number
  spentCoins: number
  /** Premium tokens — earned total and spent total. */
  diamonds: number
  spentDiamonds: number
  /** Highest level already paid out as a diamond reward. */
  lastLevelRewarded: number
  /** 'YYYY-MM' of the last Pro monthly diamond grant. */
  lastMonthlyGrant: string
  /** Owned cosmetic ids ('theme-rose', 'fixture-arcade', 'badge-crown'…). */
  owned: string[]
  equipped: Partial<Record<CosmeticSlot, string>>
  /** dayKey → claimed quest ids (pruned to recent days). */
  questClaims: Record<string, string[]>
  /** Start-of-day stat snapshot that daily quest progress is measured from. */
  questBaseline: { day: string; stats: Partial<GameStats> } | null
  /** Recent 'YYYY-MM-DD' days with at least one cataloguing action. */
  activeDays: string[]
  bestStreak: number
  /** One-time collection set rewards already claimed. */
  claimedSets: string[]
}

const DEFAULT_WALLET: WalletState = {
  bonusCoins: 0,
  spentCoins: 0,
  diamonds: 0,
  spentDiamonds: 0,
  lastLevelRewarded: 0,
  lastMonthlyGrant: '',
  owned: [],
  equipped: {},
  questClaims: {},
  questBaseline: null,
  activeDays: [],
  bestStreak: 0,
  claimedSets: [],
}

let cache: WalletState | null = null
const listeners = new Set<() => void>()

function load(): WalletState {
  try {
    const raw = localStorage.getItem(WALLET_KEY)
    if (raw) {
      return { ...DEFAULT_WALLET, ...(JSON.parse(raw) as Partial<WalletState>) }
    }
    // First run: migrate v2.2.0's spent-coins counter.
    const legacySpent = Number(localStorage.getItem(LEGACY_SPENT_KEY))
    return {
      ...DEFAULT_WALLET,
      spentCoins: Number.isFinite(legacySpent) ? legacySpent : 0,
    }
  } catch {
    return { ...DEFAULT_WALLET }
  }
}

export function getWallet(): WalletState {
  if (!cache) cache = load()
  return cache
}

function write(mutate: (w: WalletState) => void) {
  const next = structuredClone(getWallet())
  mutate(next)
  cache = next
  try {
    localStorage.setItem(WALLET_KEY, JSON.stringify(next))
  } catch {
    // Storage full/unavailable — state still lives in memory for the session.
  }
  for (const l of listeners) l()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Live wallet hook — re-renders on any wallet write, app-wide. */
export function useWallet(): WalletState {
  return useSyncExternalStore(subscribe, getWallet, getWallet)
}

export function diamondBalance(w: WalletState = getWallet()): number {
  return Math.max(0, w.diamonds - w.spentDiamonds)
}

// --- Earning -----------------------------------------------------------------

export function addBonusCoins(amount: number) {
  if (amount <= 0) return
  write((w) => {
    w.bonusCoins += amount
  })
}

export function addDiamonds(amount: number) {
  if (amount <= 0) return
  write((w) => {
    w.diamonds += amount
  })
}

/** +2 diamonds per level gained. Retroactive on first run (fun surprise). */
export function grantLevelDiamonds(level: number): number {
  const w = getWallet()
  if (level <= w.lastLevelRewarded) return 0
  const gained = (level - w.lastLevelRewarded) * 2
  write((s) => {
    s.diamonds += gained
    s.lastLevelRewarded = level
  })
  return gained
}

/** Pro perk: monthly diamond allowance. Returns the amount granted (0 if already paid). */
export function grantMonthlyDiamonds(amount: number): number {
  const month = new Date().toISOString().slice(0, 7)
  const w = getWallet()
  if (w.lastMonthlyGrant === month) return 0
  write((s) => {
    s.diamonds += amount
    s.lastMonthlyGrant = month
  })
  return amount
}

// --- Spending ----------------------------------------------------------------

/** Spend coins from the given live balance. Returns false if unaffordable. */
export function spendCoins(amount: number, balance: number): boolean {
  if (amount <= 0 || balance < amount) return false
  write((w) => {
    w.spentCoins += amount
  })
  return true
}

export function spendDiamonds(amount: number): boolean {
  if (amount <= 0 || diamondBalance() < amount) return false
  write((w) => {
    w.spentDiamonds += amount
  })
  return true
}

// --- Cosmetics ---------------------------------------------------------------

export function ownCosmetic(id: string) {
  write((w) => {
    if (!w.owned.includes(id)) w.owned.push(id)
  })
}

export function equipCosmetic(slot: CosmeticSlot, id: string | null) {
  write((w) => {
    if (id === null) delete w.equipped[slot]
    else w.equipped[slot] = id
  })
}

// --- Quests ------------------------------------------------------------------

export function localDayKey(d = new Date()): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/** Snapshot today's baseline once per day; prunes stale claims/baselines. */
export function ensureQuestDay(stats: GameStats) {
  const day = localDayKey()
  const w = getWallet()
  if (w.questBaseline?.day === day) return
  write((s) => {
    s.questBaseline = { day, stats: { ...stats } }
    // Keep only the last 7 days of claims.
    const cutoff = Object.keys(s.questClaims).sort().slice(-7)
    s.questClaims = Object.fromEntries(
      Object.entries(s.questClaims).filter(([k]) => cutoff.includes(k)),
    )
  })
}

export function claimQuestReward(
  questId: string,
  coins: number,
  diamonds: number,
) {
  const day = localDayKey()
  const w = getWallet()
  if (w.questClaims[day]?.includes(questId)) return
  write((s) => {
    s.bonusCoins += coins
    s.diamonds += diamonds
    s.questClaims[day] = [...(s.questClaims[day] ?? []), questId]
  })
}

// --- Streaks -----------------------------------------------------------------

export interface StreakInfo {
  current: number
  best: number
  /** True when today already counts toward the streak. */
  activeToday: boolean
}

export function computeStreak(w: WalletState = getWallet()): StreakInfo {
  const days = new Set(w.activeDays)
  const today = localDayKey()
  const activeToday = days.has(today)

  // Walk backwards from today (or yesterday if today is still pending).
  let current = 0
  const cursor = new Date()
  if (!activeToday) cursor.setDate(cursor.getDate() - 1)
  while (days.has(localDayKey(cursor))) {
    current++
    cursor.setDate(cursor.getDate() - 1)
  }
  return { current, best: Math.max(w.bestStreak, current), activeToday }
}

/**
 * Record cataloguing activity for today. First action of the day pays a
 * streak bonus that scales with streak length. Returns coins granted.
 */
export function markActiveToday(): number {
  const today = localDayKey()
  const w = getWallet()
  if (w.activeDays.includes(today)) return 0

  let bonus = 0
  write((s) => {
    s.activeDays = [...s.activeDays, today].slice(-400)
    const streak = computeStreak(s).current
    s.bestStreak = Math.max(s.bestStreak, streak)
    if (streak >= 2) {
      bonus = Math.min(streak * 5, 50)
      s.bonusCoins += bonus
    }
  })
  return bonus
}

// --- Collection sets -----------------------------------------------------------

export function claimSetReward(setId: string, coins: number) {
  const w = getWallet()
  if (w.claimedSets.includes(setId)) return
  write((s) => {
    s.claimedSets = [...s.claimedSets, setId]
    s.bonusCoins += coins
  })
}
