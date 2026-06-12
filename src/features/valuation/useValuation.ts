import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '@/db/database'
import { buildLocationMaps, resolveCurrentPlace } from '@/features/containers/location'

export interface Valuation {
  /** Total estimated value of the whole inventory. */
  total: number
  /** Value of items held directly in each container. */
  byContainer: Record<string, number>
  /** @deprecated Use `byContainer`. Alias kept during the Box -> Container rebrand. */
  byBox: Record<string, number>
  /** Value physically located in each room (containers resolved to that room). */
  byRoom: Record<string, number>
  /** Value physically located in each building (rooms + direct containers). */
  byBuilding: Record<string, number>
  /** Number of items priced (value > 0). */
  pricedItems: number
}

/**
 * Live-computed valuation rollups: item value x quantity, aggregated up to
 * containers, then rolled up the resolved location chain to rooms, buildings,
 * and the whole inventory. Nested containers are handled because each container
 * resolves to its own terminal physical place.
 */
export function useValuation(): Valuation | undefined {
  return useLiveQuery(async () => {
    const [items, containers, rooms, buildings] = await Promise.all([
      db.items.toArray(),
      db.boxes.toArray(),
      db.rooms.toArray(),
      db.buildings.toArray(),
    ])

    const byContainer: Record<string, number> = {}
    let pricedItems = 0
    for (const item of items) {
      // Sold/lost/stolen items stay in the provenance ledger but no longer
      // count toward net worth.
      if (item.status != null && item.status !== 'owned') continue
      const line = (item.value ?? 0) * (item.quantity ?? 1)
      if (item.value != null && item.value > 0) pricedItems++
      byContainer[item.boxId] = (byContainer[item.boxId] ?? 0) + line
    }

    const maps = buildLocationMaps(containers, rooms, buildings)

    const byRoom: Record<string, number> = {}
    const byBuildingDirect: Record<string, number> = {}
    for (const container of containers) {
      const value = byContainer[container.id] ?? 0
      if (value === 0) continue
      const place = resolveCurrentPlace(container.id, maps)
      if (!place) continue
      if (place.type === 'room') {
        byRoom[place.id] = (byRoom[place.id] ?? 0) + value
      } else if (place.type === 'building') {
        byBuildingDirect[place.id] = (byBuildingDirect[place.id] ?? 0) + value
      }
    }

    const byBuilding: Record<string, number> = { ...byBuildingDirect }
    for (const room of rooms) {
      if (room.buildingId && byRoom[room.id]) {
        byBuilding[room.buildingId] =
          (byBuilding[room.buildingId] ?? 0) + byRoom[room.id]
      }
    }

    const total = Object.values(byContainer).reduce((a, c) => a + c, 0)
    return { total, byContainer, byBox: byContainer, byRoom, byBuilding, pricedItems }
  })
}
