import Dexie, { type EntityTable } from 'dexie'
import { markVaultDirty } from '@/features/account/vaultDirty'
import type {
  ArrivalEvent,
  Container,
  Building,
  DecorItem,
  DigitalFile,
  DigitalFolder,
  Fixture,
  Item,
  Room,
  Structure,
  Tag,
  WorldAsset,
  WorldPlaceholder,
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
  /** Scanned footprints at a location (house, garage, barn…). */
  structures!: EntityTable<Structure, 'id'>
  /** God-mode forge placeholders in Manticore World. */
  worldPlaceholders!: EntityTable<WorldPlaceholder, 'id'>
  /** Forged GLB assets cached locally (mirrors server world-assets). */
  worldAssets!: EntityTable<WorldAsset, 'id'>
  /** Digital cloud vault folders. */
  digitalFolders!: EntityTable<DigitalFolder, 'id'>
  /** Digital cloud vault files. */
  digitalFiles!: EntityTable<DigitalFile, 'id'>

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

    // v9: multiple structures per location + home visit codes on buildings.
    this.version(9)
      .stores({
        rooms: 'id, name, buildingId, createdAt',
        boxes: 'id, code, label, roomId, parentId, parentType, containerType, status, createdAt',
        items: 'id, boxId, roomId, name, createdAt',
        buildings: 'id, name, createdAt',
        arrivalEvents: 'id, buildingId, triggeredAt',
        tags: 'id, &code, targetType, targetId, status, createdAt',
        fixtures: 'id, roomId, kind, createdAt',
        decor: 'id, kind, rarity, packId, stage, createdAt',
        structures: 'id, buildingId, isMain, createdAt',
      })
      .upgrade(async (tx) => {
        const buildings = await tx.table('buildings').toArray()
        for (const b of buildings) {
          const existing = await tx.table('structures').where('buildingId').equals(b.id).count()
          if (existing > 0) continue
          const ts = new Date().toISOString()
          await tx.table('structures').add({
            id: crypto.randomUUID(),
            buildingId: b.id,
            name: 'Main structure',
            isMain: true,
            rect: { x: 0.04, y: 0.04, w: 0.92, h: 0.92 },
            mapWidth: b.mapWidth ?? 1400,
            mapHeight: b.mapHeight ?? 900,
            shape: b.shape,
            createdAt: ts,
            updatedAt: ts,
          })
        }
      })

    // v10: digital cloud vault + document assets on items.
    this.version(10).stores({
      rooms: 'id, name, buildingId, createdAt',
      boxes: 'id, code, label, roomId, parentId, parentType, containerType, status, createdAt',
      items: 'id, boxId, roomId, name, itemKind, createdAt',
      buildings: 'id, name, createdAt',
      arrivalEvents: 'id, buildingId, triggeredAt',
      tags: 'id, &code, targetType, targetId, status, createdAt',
      fixtures: 'id, roomId, kind, createdAt',
      decor: 'id, kind, rarity, packId, stage, createdAt',
      structures: 'id, buildingId, isMain, createdAt',
      digitalFolders: 'id, parentId, name, linkedContainerId, createdAt',
      digitalFiles: 'id, folderId, name, linkedItemId, createdAt',
    })

    // v11: Manticore World v3 — god-mode placeholders + universe coords + world assets.
    this.version(11)
      .stores({
        rooms: 'id, name, buildingId, createdAt',
        boxes: 'id, code, label, roomId, parentId, parentType, containerType, status, createdAt',
        items: 'id, boxId, roomId, name, itemKind, createdAt',
        buildings: 'id, name, createdAt',
        arrivalEvents: 'id, buildingId, triggeredAt',
        tags: 'id, &code, targetType, targetId, status, createdAt',
        fixtures: 'id, roomId, kind, createdAt',
        decor: 'id, kind, rarity, packId, stage, createdAt',
        structures: 'id, buildingId, isMain, createdAt',
        digitalFolders: 'id, parentId, name, linkedContainerId, createdAt',
        digitalFiles: 'id, folderId, name, linkedItemId, createdAt',
        worldPlaceholders: 'id, buildingId, roomId, kind, status, createdAt',
        worldAssets: 'id, buildingId, kind, createdAt',
      })

    // v12: item ship weight for eBay package details.
    this.version(12)
      .stores({
        rooms: 'id, name, buildingId, createdAt',
        boxes: 'id, code, label, roomId, parentId, parentType, containerType, status, createdAt',
        items: 'id, boxId, roomId, name, itemKind, createdAt',
        buildings: 'id, name, createdAt',
        arrivalEvents: 'id, buildingId, triggeredAt',
        tags: 'id, &code, targetType, targetId, status, createdAt',
        fixtures: 'id, roomId, kind, createdAt',
        decor: 'id, kind, rarity, packId, stage, createdAt',
        structures: 'id, buildingId, isMain, createdAt',
        digitalFolders: 'id, parentId, name, linkedContainerId, createdAt',
        digitalFiles: 'id, folderId, name, linkedItemId, createdAt',
        worldPlaceholders: 'id, buildingId, roomId, kind, status, createdAt',
        worldAssets: 'id, buildingId, kind, createdAt',
      })

    // v13: multi-photo gallery on items (migrates legacy single photo).
    this.version(13)
      .stores({
        rooms: 'id, name, buildingId, createdAt',
        boxes: 'id, code, label, roomId, parentId, parentType, containerType, status, createdAt',
        items: 'id, boxId, roomId, name, itemKind, createdAt',
        buildings: 'id, name, createdAt',
        arrivalEvents: 'id, buildingId, triggeredAt',
        tags: 'id, &code, targetType, targetId, status, createdAt',
        fixtures: 'id, roomId, kind, createdAt',
        decor: 'id, kind, rarity, packId, stage, createdAt',
        structures: 'id, buildingId, isMain, createdAt',
        digitalFolders: 'id, parentId, name, linkedContainerId, createdAt',
        digitalFiles: 'id, folderId, name, linkedItemId, createdAt',
        worldPlaceholders: 'id, buildingId, roomId, kind, status, createdAt',
        worldAssets: 'id, buildingId, kind, createdAt',
      })
      .upgrade(async (tx) => {
        await tx.table('items').toCollection().modify((item: Item) => {
          if ((!item.photos || item.photos.length === 0) && item.photo) {
            item.photos = [item.photo]
          }
        })
      })
  }
}

export const db = new ManticoreDatabase()

for (const table of [
  db.buildings,
  db.rooms,
  db.boxes,
  db.items,
  db.fixtures,
  db.tags,
  db.arrivalEvents,
  db.decor,
  db.structures,
  db.worldPlaceholders,
  db.worldAssets,
  db.digitalFolders,
  db.digitalFiles,
]) {
  table.hook('creating', markVaultDirty)
  table.hook('updating', markVaultDirty)
  table.hook('deleting', markVaultDirty)
}
