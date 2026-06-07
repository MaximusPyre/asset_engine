import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '@/db/database'
import { FREE_LIMITS, type LimitedEntity } from './config'
import { usePro } from './ProContext'

interface Capacity {
  counts: Record<LimitedEntity, number>
  /** True when a free user has reached the limit for this entity. */
  atLimit: (entity: LimitedEntity) => boolean
  /** Remaining slots for a free user (Infinity for Pro). */
  remaining: (entity: LimitedEntity) => number
  limits: typeof FREE_LIMITS
}

/**
 * Tracks how many of each limited entity exist and whether a free user has hit
 * the cap. Pro users are never limited.
 */
export function useCapacity(): Capacity {
  const { isPro } = usePro()

  const counts = useLiveQuery(
    async () => ({
      buildings: await db.buildings.count(),
      rooms: await db.rooms.count(),
      containers: await db.boxes.count(),
    }),
    [],
  ) ?? { buildings: 0, rooms: 0, containers: 0 }

  const atLimit = (entity: LimitedEntity) =>
    !isPro && counts[entity] >= FREE_LIMITS[entity]

  const remaining = (entity: LimitedEntity) =>
    isPro ? Infinity : Math.max(0, FREE_LIMITS[entity] - counts[entity])

  return { counts, atLimit, remaining, limits: FREE_LIMITS }
}
