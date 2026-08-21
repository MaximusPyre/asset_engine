import { useSyncExternalStore } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '@/db/database'
import { FREE_LIMITS, type LimitedEntity } from './config'
import { usePro } from './ProContext'
import {
  effectiveFreeLimit,
  getBonusSlots,
  subscribeBonusSlots,
} from './bonusSlots'

interface Capacity {
  counts: Record<LimitedEntity, number>
  atLimit: (entity: LimitedEntity) => boolean
  remaining: (entity: LimitedEntity) => number
  limits: typeof FREE_LIMITS
  effectiveLimit: (entity: LimitedEntity) => number
  bonus: Partial<Record<LimitedEntity, number>>
}

/**
 * Tracks how many of each limited entity exist and whether a free user has hit
 * the cap (including ad-earned bonus slots). Pro users are never limited.
 */
export function useCapacity(): Capacity {
  const { isPro } = usePro()
  const bonus = useSyncExternalStore(subscribeBonusSlots, getBonusSlots, getBonusSlots)

  const counts = useLiveQuery(
    async () => ({
      buildings: await db.buildings.count(),
      rooms: await db.rooms.count(),
      containers: await db.boxes.count(),
      items: await db.items.count(),
    }),
    [],
  ) ?? { buildings: 0, rooms: 0, containers: 0, items: 0 }

  const effectiveLimit = (entity: LimitedEntity) =>
    isPro ? Infinity : effectiveFreeLimit(entity)

  const atLimit = (entity: LimitedEntity) =>
    !isPro && counts[entity] >= effectiveFreeLimit(entity)

  const remaining = (entity: LimitedEntity) =>
    isPro ? Infinity : Math.max(0, effectiveFreeLimit(entity) - counts[entity])

  return { counts, atLimit, remaining, limits: FREE_LIMITS, effectiveLimit, bonus }
}
