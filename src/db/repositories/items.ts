import { db } from '@/db/database'
import { uuid } from '@/lib/ids'
import { now } from '@/lib/format'
import { withEvent } from '@/features/items/provenance'
import type { CreateItemInput, Id, Item } from '@/types'

export const itemsRepo = {
  listByBox(boxId: Id): Promise<Item[]> {
    return db.items.where('boxId').equals(boxId).sortBy('name')
  },

  countByBox(boxId: Id): Promise<number> {
    return db.items.where('boxId').equals(boxId).count()
  },

  async create(input: CreateItemInput): Promise<Item> {
    const timestamp = now()
    const item: Item = {
      ...input,
      id: uuid(),
      createdAt: timestamp,
      updatedAt: timestamp,
    }
    await db.items.add(item)
    return item
  },

  async update(id: Id, changes: Partial<CreateItemInput>): Promise<void> {
    await db.items.update(id, { ...changes, updatedAt: now() })
  },

  async clearResaleListing(id: Id): Promise<void> {
    await db.items.update(id, (item) => {
      delete item.resaleListingUrl
      delete item.resaleListingSku
      item.updatedAt = now()
    })
  },

  async remove(id: Id): Promise<void> {
    await db.items.delete(id)
  },

  async moveMany(ids: Id[], targetBoxId: Id): Promise<void> {
    const timestamp = now()
    await db.transaction('rw', db.items, async () => {
      for (const id of ids) {
        await db.items.update(id, { boxId: targetBoxId, updatedAt: timestamp })
      }
    })
  },

  /** Eat one serving of food — decrements quantity and logs provenance. */
  async consumeServing(id: Id, note?: string): Promise<Item | null> {
    const item = await db.items.get(id)
    if (!item || item.itemKind !== 'food') return null
    const left = item.quantity ?? 0
    if (left <= 0) return null

    const nextQty = left - 1
    const history = withEvent(item.history, 'consumed', note ?? 'Ate 1 serving')
    const patch: Partial<Item> = {
      quantity: nextQty,
      history,
      updatedAt: now(),
    }
    if (nextQty === 0) {
      patch.status = 'consumed'
      patch.history = withEvent(history, 'consumed', 'All servings consumed')
    }
    await db.items.update(id, patch)
    return { ...item, ...patch }
  },
}
