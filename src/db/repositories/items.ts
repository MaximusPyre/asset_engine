import { db } from '@/db/database'
import { uuid } from '@/lib/ids'
import { now } from '@/lib/format'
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
}
