import Dexie, { type EntityTable } from 'dexie'
import type {
  ArrivalEvent,
  Container,
  Building,
  DecorItem,
  Fixture,
  Item,
  Room,
  Tag,
} from '@/types'

/**
 * Local-only IndexedDB database, accessed exclusively through the
 * repositories in `db/repositories`. Bumping the schema version here (with a
 * matching `.upgrade()` where needed) is how the data model evolves over time.
 */
export class ManticoreDatabase extends Dexie {
  rooms!: EntityTable<Room, 'id'>
  /** Physical store stays named `boxes`; the domain type is `Container`. */
  boxes!: EntityTable<Container, 'id'>
  items!: EntityTable<Item, 'id'>
  buildings!: EntityTable<Building, 'id'>
  /** GPS / manual arrival events for debounce and history. */
  arrivalEvents!: EntityTable<ArrivalEvent, 'id'>
  /** Physical QR/NFC tags bound to containers or items. */
  tags!: EntityTable<Tag, 'id'>
  /** Stationary structures (furniture, appliances) placed on room maps. */
  fixtures!: EntityTable<Fixture, 'id'>
  /** Digital-only cosmetic decor from gacha packs (AI-generated models). */
  decor!: EntityTable<DecorItem, 'id'>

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

    // v3: containers gain a type, a mobile flag, and a polymorphic parent
    // (building/room/container) so containers can nest and be moved around.
    this.version(3)
      .stores({
        rooms: 'id, name, buildingId, createdAt',
        boxes: 'id, code, label, roomId, parentId, parentType, containerType, status, createdAt',
        items: 'id, boxId, name, createdAt',
        buildings: 'id, name, createdAt',
      })
      .upgrade(async (tx) => {
        await tx
          .table('boxes')
          .toCollection()
          .modify((b: Container) => {
            if (b.containerType == null) b.containerType = 'BOX'
            if (b.isMobile == null) b.isMobile = false
            // Existing room-assigned boxes become room-parented containers.
            if (b.roomId && b.parentId == null) {
              b.parentType = 'room'
              b.parentId = b.roomId
            }
          })
      })

    // v4: buildings gain real-world address + geofence; containers track last move.
    this.version(4)
      .stores({
        rooms: 'id, name, buildingId, createdAt',
        boxes: 'id, code, label, roomId, parentId, parentType, containerType, status, createdAt',
        items: 'id, boxId, name, createdAt',
        buildings: 'id, name, createdAt',
        arrivalEvents: 'id, buildingId, triggeredAt',
      })
      .upgrade(async (tx) => {
        await tx
          .table('buildings')
          .toCollection()
          .modify((b: Building) => {
            if (b.arrivalRadiusMeters == null) b.arrivalRadiusMeters = 100
          })
      })

    // v5: physical tag ecosystem (QR/NFC tags bound to containers or items).
    this.version(5).stores({
      rooms: 'id, name, buildingId, createdAt',
      boxes: 'id, code, label, roomId, parentId, parentType, containerType, status, createdAt',
      items: 'id, boxId, name, createdAt',
      buildings: 'id, name, createdAt',
      arrivalEvents: 'id, buildingId, triggeredAt',
      tags: 'id, &code, targetType, targetId, status, createdAt',
    })

    // v6: fixtures — stationary structures (beds, desks, TVs) on room maps
    // that act as landmarks for relative locating ("under the bed").
    this.version(6).stores({
      rooms: 'id, name, buildingId, createdAt',
      boxes: 'id, code, label, roomId, parentId, parentType, containerType, status, createdAt',
      items: 'id, boxId, name, createdAt',
      buildings: 'id, name, createdAt',
      arrivalEvents: 'id, buildingId, triggeredAt',
      tags: 'id, &code, targetType, targetId, status, createdAt',
      fixtures: 'id, roomId, kind, createdAt',
    })

    // v7: loose item placement (items can live in a room, outside any
    // container) + the digital-only decor collection from gacha packs.
    this.version(7).stores({
      rooms: 'id, name, buildingId, createdAt',
      boxes: 'id, code, label, roomId, parentId, parentType, containerType, status, createdAt',
      items: 'id, boxId, roomId, name, createdAt',
      buildings: 'id, name, createdAt',
      arrivalEvents: 'id, buildingId, triggeredAt',
      tags: 'id, &code, targetType, targetId, status, createdAt',
      fixtures: 'id, roomId, kind, createdAt',
      decor: 'id, kind, rarity, packId, stage, createdAt',
    })

    // v8: rename mercariListingUrl → resaleListingUrl (eBay pivot).
    this.version(8)
      .stores({
        rooms: 'id, name, buildingId, createdAt',
        boxes: 'id, code, label, roomId, parentId, parentType, containerType, status, createdAt',
        items: 'id, boxId, roomId, name, createdAt',
        buildings: 'id, name, createdAt',
        arrivalEvents: 'id, buildingId, triggeredAt',
        tags: 'id, &code, targetType, targetId, status, createdAt',
        fixtures: 'id, roomId, kind, createdAt',
        decor: 'id, kind, rarity, packId, stage, createdAt',
      })
      .upgrade(async (tx) => {
        await tx.table('items').toCollection().modify((item: Item & { mercariListingUrl?: string }) => {
          if (item.mercariListingUrl && !item.resaleListingUrl) {
            item.resaleListingUrl = item.mercariListingUrl
            delete item.mercariListingUrl
          }
        })
      })
  }
}

export const db = new ManticoreDatabase()
