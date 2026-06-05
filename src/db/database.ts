import Dexie, { type EntityTable } from 'dexie'
import type { Box, Building, Item, Room } from '@/types'

/**
 * Local-only IndexedDB database, accessed exclusively through the
 * repositories in `db/repositories`. Bumping the schema version here (with a
 * matching `.upgrade()` where needed) is how the data model evolves over time.
 */
export class ManticoreDatabase extends Dexie {
  rooms!: EntityTable<Room, 'id'>
  boxes!: EntityTable<Box, 'id'>
  items!: EntityTable<Item, 'id'>
  buildings!: EntityTable<Building, 'id'>

  constructor() {
    super('manticore-asset-engine')

    this.version(1).stores({
      // Index fields that we query or sort by.
      rooms: 'id, name, createdAt',
      boxes: 'id, code, label, roomId, status, createdAt',
      items: 'id, boxId, name, createdAt',
    })

    // v2: introduce buildings and link rooms to them.
    this.version(2).stores({
      rooms: 'id, name, buildingId, createdAt',
      boxes: 'id, code, label, roomId, status, createdAt',
      items: 'id, boxId, name, createdAt',
      buildings: 'id, name, createdAt',
    })
  }
}

export const db = new ManticoreDatabase()
