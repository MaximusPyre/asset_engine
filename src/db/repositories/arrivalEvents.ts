import { db } from '@/db/database'
import { uuid } from '@/lib/ids'
import { now } from '@/lib/format'
import type { ArrivalEvent, Id } from '@/types'

export const arrivalEventsRepo = {
  listByBuilding(buildingId: Id, limit = 20): Promise<ArrivalEvent[]> {
    return db.arrivalEvents
      .where('buildingId')
      .equals(buildingId)
      .toArray()
      .then((rows) =>
        rows
          .sort((a, b) => b.triggeredAt.localeCompare(a.triggeredAt))
          .slice(0, limit),
      )
  },

  async log(event: Omit<ArrivalEvent, 'id' | 'triggeredAt'> & { triggeredAt?: string }): Promise<ArrivalEvent> {
    const row: ArrivalEvent = {
      id: uuid(),
      triggeredAt: event.triggeredAt ?? now(),
      buildingId: event.buildingId,
      latitude: event.latitude,
      longitude: event.longitude,
      distanceMeters: event.distanceMeters,
      source: event.source,
    }
    await db.arrivalEvents.add(row)
    return row
  },

  latestForBuilding(buildingId: Id): Promise<ArrivalEvent | undefined> {
    return this.listByBuilding(buildingId, 1).then((rows) => rows[0])
  },
}
