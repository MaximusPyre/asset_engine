import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '@/db/database'

export interface Valuation {
  /** Total estimated value of the whole inventory. */
  total: number
  /** Value per box id. */
  byBox: Record<string, number>
  /** Value per room id. */
  byRoom: Record<string, number>
  /** Number of items priced (value > 0). */
  pricedItems: number
}

/**
 * Live-computed valuation rollups: item value x quantity, aggregated up to
 * boxes, rooms, and the whole inventory.
 */
export function useValuation(): Valuation | undefined {
  return useLiveQuery(async () => {
    const [items, boxes] = await Promise.all([
      db.items.toArray(),
      db.boxes.toArray(),
    ])

    const byBox: Record<string, number> = {}
    let pricedItems = 0
    for (const item of items) {
      const line = (item.value ?? 0) * (item.quantity ?? 1)
      if (item.value != null && item.value > 0) pricedItems++
      byBox[item.boxId] = (byBox[item.boxId] ?? 0) + line
    }

    const byRoom: Record<string, number> = {}
    for (const box of boxes) {
      if (box.roomId) {
        byRoom[box.roomId] = (byRoom[box.roomId] ?? 0) + (byBox[box.id] ?? 0)
      }
    }

    const total = Object.values(byBox).reduce((a, c) => a + c, 0)
    return { total, byBox, byRoom, pricedItems }
  })
}
