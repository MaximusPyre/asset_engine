import { FREE_LIMITS, type LimitedEntity } from '@/features/pro/config'

const BONUS_KEY = 'manticore.free.bonusSlots'

export type BonusSlots = Partial<Record<LimitedEntity, number>>

/** Cached snapshot — useSyncExternalStore requires referential stability. */
let cached: BonusSlots = Object.freeze({})
let cachedRaw: string | null = null

function readBonusSlots(): BonusSlots {
  try {
    const raw = localStorage.getItem(BONUS_KEY)
    if (raw === cachedRaw) return cached
    cachedRaw = raw
    if (!raw) {
      cached = Object.freeze({})
      return cached
    }
    const parsed = JSON.parse(raw) as BonusSlots
    cached =
      parsed && typeof parsed === 'object'
        ? Object.freeze({ ...parsed })
        : Object.freeze({})
    return cached
  } catch {
    cachedRaw = null
    cached = Object.freeze({})
    return cached
  }
}

export function getBonusSlots(): BonusSlots {
  return readBonusSlots()
}

export function addBonusSlots(entity: LimitedEntity, amount: number): number {
  if (amount <= 0) return getBonusSlots()[entity] ?? 0
  const next: BonusSlots = { ...getBonusSlots() }
  next[entity] = (next[entity] ?? 0) + amount
  try {
    const json = JSON.stringify(next)
    localStorage.setItem(BONUS_KEY, json)
    cachedRaw = json
    cached = Object.freeze({ ...next })
  } catch {
    // ignore
  }
  window.dispatchEvent(new Event('manticore:bonus-slots'))
  return next[entity] ?? 0
}

export function effectiveFreeLimit(entity: LimitedEntity): number {
  return FREE_LIMITS[entity] + (getBonusSlots()[entity] ?? 0)
}

export function subscribeBonusSlots(cb: () => void): () => void {
  window.addEventListener('manticore:bonus-slots', cb)
  window.addEventListener('storage', cb)
  return () => {
    window.removeEventListener('manticore:bonus-slots', cb)
    window.removeEventListener('storage', cb)
  }
}
