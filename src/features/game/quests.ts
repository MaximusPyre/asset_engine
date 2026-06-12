import type { GameStats } from './xp'

/**
 * Daily quests: three are drawn each day, deterministically from the date, so
 * everyone gets the same board without any server. Progress is the delta
 * between today's start-of-day snapshot and live stats — quests always start
 * at 0/N each morning.
 */

export interface QuestDef {
  id: string
  title: string
  emoji: string
  statKey: keyof GameStats
  amount: number
  coins: number
  diamonds: number
}

// SECURITY: quests pay COINS only. Quest progress comes from data entry,
// which is free and repeatable — diamond rewards here were farmable, and
// diamonds buy real cloud AI requests. (The `diamonds` field stays for
// wallet-API compatibility but must remain 0 on every quest.)
export const QUEST_POOL: QuestDef[] = [
  { id: 'items5', title: 'Catalogue 5 items', emoji: '📋', statKey: 'items', amount: 5, coins: 40, diamonds: 0 },
  { id: 'items10', title: 'Catalogue 10 items', emoji: '🔥', statKey: 'items', amount: 10, coins: 110, diamonds: 0 },
  { id: 'photos3', title: 'Photograph 3 items', emoji: '📸', statKey: 'itemsWithPhoto', amount: 3, coins: 50, diamonds: 0 },
  { id: 'values3', title: 'Price 3 items', emoji: '💰', statKey: 'itemsWithValue', amount: 3, coins: 45, diamonds: 0 },
  { id: 'place2', title: 'Place 2 containers on a map', emoji: '🎯', statKey: 'placedContainers', amount: 2, coins: 45, diamonds: 0 },
  { id: 'fixtures2', title: 'Add 2 furnishings to a room', emoji: '🛋️', statKey: 'fixtures', amount: 2, coins: 35, diamonds: 0 },
  { id: 'containers2', title: 'Create 2 containers', emoji: '📦', statKey: 'containers', amount: 2, coins: 45, diamonds: 0 },
  { id: 'tag1', title: 'Claim a tag', emoji: '🏷️', statKey: 'tags', amount: 1, coins: 60, diamonds: 0 },
  { id: 'receipt1', title: 'Scan a receipt', emoji: '🧾', statKey: 'itemsWithReceipt', amount: 1, coins: 90, diamonds: 0 },
  { id: 'document2', title: 'Fully document 2 items', emoji: '🛡️', statKey: 'fullyDocumentedItems', amount: 2, coins: 70, diamonds: 0 },
  { id: 'room1', title: 'Add a room', emoji: '🚪', statKey: 'rooms', amount: 1, coins: 80, diamonds: 0 },
]

/** Deterministic PRNG so the daily board is identical on every open. */
function mulberry32(seed: number) {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function hashDay(dayKey: string): number {
  let h = 2166136261
  for (let i = 0; i < dayKey.length; i++) {
    h ^= dayKey.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

export function dailyQuests(dayKey: string, roll = 0): QuestDef[] {
  const rng = mulberry32(hashDay(roll > 0 ? `${dayKey}#${roll}` : dayKey))
  const pool = [...QUEST_POOL]
  const picked: QuestDef[] = []
  while (picked.length < 3 && pool.length > 0) {
    const idx = Math.floor(rng() * pool.length)
    picked.push(pool.splice(idx, 1)[0]!)
  }
  return picked
}

export interface QuestState {
  def: QuestDef
  current: number
  done: boolean
  claimed: boolean
}

export function questProgress(
  def: QuestDef,
  baseline: Partial<GameStats> | undefined,
  stats: GameStats,
): number {
  const base = Number(baseline?.[def.statKey] ?? 0)
  const now = Number(stats[def.statKey] ?? 0)
  return Math.max(0, Math.min(def.amount, now - base))
}
