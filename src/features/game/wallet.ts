import { useSyncExternalStore } from 'react'
import type { GameStats } from './xp'

/**
 * The player's wallet + cosmetic locker, persisted in localStorage.
 *
 * Coins are PARTLY derived (XP drip + achievement bonuses, see useGame) and
 * partly journaled here (quests, streaks). Diamonds are fully journaled.
 *
 * SECURITY MODEL — diamonds buy real cloud AI (fal.ai / OpenAI through our
 * paid proxy), so they are treated as money:
 *   • Legitimate faucets: rewarded ads (small, daily-capped), the Pro
 *     monthly grant, and Google Play diamond packs. NOTHING else mints
 *     diamonds — not levels, quests, boosts, or the spin wheel, because all
 *     of those are powered by free, repeatable data entry.
 *   • The persisted wallet carries an integrity signature; a hand-edited
 *     wallet zeroes its monetary fields on load (cosmetics are kept —
 *     they're not money).
 * This is honest-user hardening, not DRM: a rooted device can always beat
 * client-side state. The cost ceiling lives server-side (worker rate caps).
 */

const WALLET_KEY = 'manticore.game.wallet.v1'
const WALLET_SIG_KEY = 'manticore.game.wallet.sig'
/** Legacy key from v2.2.0 — migrated into the wallet on first load. */
const LEGACY_SPENT_KEY = 'manticore.game.spentCoins'

/** Build-constant salt: raises the bar from "edit a number" to "read the source". */
const SIG_SALT = 'mae-wallet-integrity-v1:7f3c'

function walletSig(json: string): string {
  // FNV-1a over salt+json — cheap, deterministic, no async crypto needed.
  let h = 0x811c9dc5
  const s = SIG_SALT + json
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(36)
}

export type CosmeticSlot = 'theme' | 'marker' | 'badge'

export type BoostKind = 'coin-rush' | 'treasure-fever'

export interface ActiveBoost {
  kind: BoostKind
  /** Epoch ms when the boost expires. */
  until: number
}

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
  /** Banked Lucky Spin tokens (from ads, purchases, prizes). */
  spins: number
  /** 'YYYY-MM-DD' of the last claimed daily free spin. */
  freeSpinDay: string
  /** Time-limited gameplay boosts (Coin Rush, Treasure Fever). */
  boosts: ActiveBoost[]
  /** dayKey → quest reroll count (changes the daily quest draw). */
  questRolls: Record<string, number>
  /** Rewarded-ad diamond grants today (daily fraud cap). */
  adGrants: { day: string; count: number } | null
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
  spins: 0,
  freeSpinDay: '',
  boosts: [],
  questRolls: {},
  adGrants: null,
}

let cache: WalletState | null = null
const listeners = new Set<() => void>()

function load(): WalletState {
  try {
    const raw = localStorage.getItem(WALLET_KEY)
    if (raw) {
      const parsed = { ...DEFAULT_WALLET, ...(JSON.parse(raw) as Partial<WalletState>) }
      // Integrity check. A missing signature is accepted once (pre-signature
      // wallets from older versions) and gets signed on the next write; a
      // PRESENT-but-wrong signature means the JSON was hand-edited — zero
      // the monetary fields, keep the cosmetics and history.
      const sig = localStorage.getItem(WALLET_SIG_KEY)
      if (sig != null && sig !== walletSig(raw)) {
        parsed.diamonds = 0
        parsed.spentDiamonds = 0
        parsed.bonusCoins = 0
        parsed.spentCoins = 0
        parsed.spins = 0
        parsed.adGrants = null
      }
      return parsed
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
    const json = JSON.stringify(next)
    localStorage.setItem(WALLET_KEY, json)
    localStorage.setItem(WALLET_SIG_KEY, walletSig(json))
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

/**
 * +40 COINS per level gained (retroactive on first run). Levels derive from
 * inventory stats, which junk data entry can grind — so level-ups must never
 * mint diamonds. Coins are a closed loop; diamonds are money.
 */
export const LEVEL_UP_COINS = 40

export function grantLevelCoins(level: number): number {
  const w = getWallet()
  if (level <= w.lastLevelRewarded) return 0
  const gained = (level - w.lastLevelRewarded) * LEVEL_UP_COINS
  write((s) => {
    s.bonusCoins += gained
    s.lastLevelRewarded = level
  })
  return gained
}

/**
 * Rewarded-ad diamond grant — small, daily-capped faucet for free users.
 * Returns diamonds actually granted (0 if at daily cap).
 */
export function grantAdDiamonds(amount: number, dailyCap: number): number {
  if (amount <= 0 || dailyCap <= 0) return 0
  const day = localDayKey()
  const w = getWallet()
  const used = w.adGrants?.day === day ? w.adGrants.count : 0
  const left = Math.max(0, dailyCap - used)
  if (left <= 0) return 0
  const grant = Math.min(amount, left)
  write((s) => {
    s.diamonds += grant
    s.adGrants = { day, count: used + 1 }
  })
  return grant
}

/** Rewarded-ad grants left today. */
export function adGrantsLeft(dailyCap: number, w: WalletState = getWallet()): number {
  const day = localDayKey()
  const used = w.adGrants?.day === day ? w.adGrants.count : 0
  return Math.max(0, dailyCap - used)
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

/** Replace monetary diamond fields from the cloud account ledger. */
export function syncWalletFromCloud(server: {
  diamonds: number
  spentDiamonds: number
  lastMonthlyGrant: string
}): void {
  write((w) => {
    w.diamonds = server.diamonds
    w.spentDiamonds = server.spentDiamonds
    w.lastMonthlyGrant = server.lastMonthlyGrant
  })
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
  // Hard floor: quests can NEVER mint diamonds (farmable via data entry),
  // regardless of what a quest definition claims.
  void diamonds
  write((s) => {
    s.bonusCoins += coins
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
  if (bonus > 0) emitLoot(`🔥 Day-streak bonus +${bonus} 🪙`)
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

// --- Lucky Spin ----------------------------------------------------------------

export function addSpins(n: number) {
  if (n <= 0) return
  write((w) => {
    w.spins += n
  })
}

/** Whether today's free spin hasn't been claimed yet. */
export function freeSpinAvailable(w: WalletState = getWallet()): boolean {
  return w.freeSpinDay !== localDayKey()
}

/** Claim the daily free spin into the bank. Returns false if already claimed. */
export function claimFreeSpin(): boolean {
  if (!freeSpinAvailable()) return false
  write((w) => {
    w.freeSpinDay = localDayKey()
    w.spins += 1
  })
  return true
}

/** Consume one banked spin. Returns false when none are left. */
export function consumeSpin(): boolean {
  if (getWallet().spins <= 0) return false
  write((w) => {
    w.spins -= 1
  })
  return true
}

// --- Boosts ----------------------------------------------------------------------

export function activateBoost(kind: BoostKind, durationMs: number) {
  const now = Date.now()
  write((w) => {
    const kept = w.boosts.filter((b) => b.until > now && b.kind !== kind)
    const existing = w.boosts.find((b) => b.kind === kind && b.until > now)
    // Re-activating an active boost extends it from its current end.
    const from = existing ? existing.until : now
    w.boosts = [...kept, { kind, until: from + durationMs }]
  })
}

/** The active boost of this kind, or null. */
export function activeBoost(
  kind: BoostKind,
  w: WalletState = getWallet(),
): ActiveBoost | null {
  const now = Date.now()
  return w.boosts.find((b) => b.kind === kind && b.until > now) ?? null
}

/** All currently running boosts. */
export function activeBoosts(w: WalletState = getWallet()): ActiveBoost[] {
  const now = Date.now()
  return w.boosts.filter((b) => b.until > now)
}

// --- Quest rerolls -----------------------------------------------------------------

export function questRoll(w: WalletState = getWallet()): number {
  return w.questRolls?.[localDayKey()] ?? 0
}

/** Redraw today's quest board (caller charges the diamond). */
export function rerollQuests() {
  const day = localDayKey()
  write((w) => {
    // Prune to recent days alongside the claims pruning cadence.
    const keep = Object.keys(w.questRolls ?? {}).sort().slice(-7)
    w.questRolls = Object.fromEntries(
      Object.entries(w.questRolls ?? {}).filter(([k]) => keep.includes(k)),
    )
    w.questRolls[day] = (w.questRolls[day] ?? 0) + 1
  })
}

// --- Loot toasts -------------------------------------------------------------------

/** Fire a transient "+5 🪙" style popup (handled by the global toaster). */
export function emitLoot(message: string) {
  try {
    window.dispatchEvent(new CustomEvent('mae-loot', { detail: message }))
  } catch {
    // non-browser context
  }
}
