import { db } from '@/db/database'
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
import {
  buildLocationMaps,
  formatLocationPath,
  resolveContainerChain,
} from '@/features/containers/location'

/**
 * Full local backup: EVERYTHING needed to restore the app to its exact
 * previous state — buildings (incl. gardens), rooms (incl. floor plans &
 * reference photos), containers, items, fixtures, claimed tags, and the GPS
 * arrival history. Every blob (photos, receipts, 3D-scan frames, cutout
 * icons, and the paid-for GLB 3D models) is embedded as a base64 data URL,
 * so the single JSON file IS the complete archive. Only the game wallet
 * (coins/diamonds) stays out: purchases are anchored to Google Play.
 */
const BACKUP_VERSION = 7
const APP_TAG = 'manticore-asset-engine'

/** Item blobs (photo, receipt, 3D scan) as base64 data URLs. */
type SerializedItem = Omit<Item, 'photo' | 'receipt' | 'model3d' | 'modelIcon'> & {
  photo?: string
  receipt?: string
  model3d?: string
  modelIcon?: string
}

/** Room blobs (build-mode reference photo) as base64 data URLs. */
type SerializedRoom = Omit<Room, 'referencePhoto'> & { referencePhoto?: string }

/** Container blobs (photo, 3D-scan frames, cutout icon) as base64 data URLs. */
type SerializedContainer = Omit<
  Container,
  'photo' | 'spinFrames' | 'modelIcon' | 'model3d'
> & {
  model3d?: string
  photo?: string
  spinFrames?: string[]
  modelIcon?: string
}

/** Fixture blobs (furniture 3D scans + cutout icon) as base64 data URLs. */
type SerializedFixture = Omit<Fixture, 'model3d' | 'icon'> & {
  model3d?: string
  icon?: string
}

/** Gacha decor (paid AI cosmetics — definitely worth backing up). */
type SerializedDecor = Omit<DecorItem, 'model3d'> & { model3d?: string }

interface BackupFile {
  app: string
  version: number
  exportedAt: string
  counts: { buildings: number; rooms: number; boxes: number; items: number }
  buildings: Building[]
  rooms: SerializedRoom[]
  boxes: SerializedContainer[]
  items: SerializedItem[]
  /** Room-map fixtures; absent in backups written before v3. */
  fixtures?: SerializedFixture[]
  /** Claimed QR/NFC tags; absent before v6. */
  tags?: Tag[]
  /** GPS arrival history (location provenance); absent before v6. */
  arrivalEvents?: ArrivalEvent[]
  /** Gacha decor collection; absent before v7. */
  decor?: SerializedDecor[]
}

/** Apply defaults so backups written before v1.3 still restore. */
function normalizeBuilding(b: Building): Building {
  return {
    ...b,
    arrivalRadiusMeters: b.arrivalRadiusMeters ?? 100,
  }
}

/** Apply defaults so backups written before the Container model still restore. */
function normalizeContainer(c: Container): Container {
  const containerType = c.containerType ?? 'BOX'
  const isMobile = c.isMobile ?? false
  let { parentType, parentId } = c
  if (!parentType && c.roomId) {
    parentType = 'room'
    parentId = c.roomId
  }
  return { ...c, containerType, isMobile, parentType, parentId }
}

export interface RestoreResult {
  buildings: number
  rooms: number
  boxes: number
  items: number
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onloadend = () => resolve(reader.result as string)
    reader.onerror = reject
    reader.readAsDataURL(blob)
  })
}

export async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  return (await fetch(dataUrl)).blob()
}

/** Build a complete, photo-inclusive backup as a downloadable JSON blob. */
export async function createBackup(): Promise<Blob> {
  const [buildings, rooms, boxes, items, fixtures, tags, arrivalEvents, decor] =
    await Promise.all([
      db.buildings.toArray(),
      db.rooms.toArray(),
      db.boxes.toArray(),
      db.items.toArray(),
      db.fixtures.toArray(),
      db.tags.toArray(),
      db.arrivalEvents.toArray(),
      db.decor.toArray(),
    ])

  const serializedItems: SerializedItem[] = await Promise.all(
    items.map(async ({ photo, receipt, model3d, modelIcon, ...rest }) => ({
      ...rest,
      photo: photo ? await blobToDataUrl(photo) : undefined,
      receipt: receipt ? await blobToDataUrl(receipt) : undefined,
      model3d: model3d ? await blobToDataUrl(model3d) : undefined,
      modelIcon: modelIcon ? await blobToDataUrl(modelIcon) : undefined,
    })),
  )

  const serializedRooms: SerializedRoom[] = await Promise.all(
    rooms.map(async ({ referencePhoto, ...rest }) => ({
      ...rest,
      referencePhoto: referencePhoto ? await blobToDataUrl(referencePhoto) : undefined,
    })),
  )

  const serializedBoxes: SerializedContainer[] = await Promise.all(
    boxes.map(async ({ photo, spinFrames, modelIcon, model3d, ...rest }) => ({
      ...rest,
      photo: photo ? await blobToDataUrl(photo) : undefined,
      spinFrames: spinFrames?.length
        ? await Promise.all(spinFrames.map(blobToDataUrl))
        : undefined,
      modelIcon: modelIcon ? await blobToDataUrl(modelIcon) : undefined,
      model3d: model3d ? await blobToDataUrl(model3d) : undefined,
    })),
  )

  const serializedFixtures: SerializedFixture[] = await Promise.all(
    fixtures.map(async ({ model3d, icon, ...rest }) => ({
      ...rest,
      model3d: model3d ? await blobToDataUrl(model3d) : undefined,
      icon: icon ? await blobToDataUrl(icon) : undefined,
    })),
  )

  const serializedDecor: SerializedDecor[] = await Promise.all(
    decor.map(async ({ model3d, ...rest }) => ({
      ...rest,
      model3d: model3d ? await blobToDataUrl(model3d) : undefined,
    })),
  )

  const backup: BackupFile = {
    app: APP_TAG,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    counts: {
      buildings: buildings.length,
      rooms: rooms.length,
      boxes: boxes.length,
      items: items.length,
    },
    buildings,
    rooms: serializedRooms,
    boxes: serializedBoxes,
    items: serializedItems,
    fixtures: serializedFixtures,
    tags,
    arrivalEvents,
    decor: serializedDecor,
  }

  return new Blob([JSON.stringify(backup)], { type: 'application/json' })
}

/**
 * Restore a backup file, replacing all current data. Photos are rebuilt from
 * their data URLs back into blobs.
 */
export async function restoreBackup(file: File): Promise<RestoreResult> {
  const text = await file.text()
  let parsed: Partial<BackupFile>
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error('This file is not a valid backup (could not read JSON).')
  }

  if (parsed.app !== APP_TAG || !Array.isArray(parsed.items)) {
    throw new Error('This does not look like a Manticore backup file.')
  }

  const buildings = ((parsed.buildings ?? []) as Building[]).map(normalizeBuilding)
  const rooms: Room[] = await Promise.all(
    ((parsed.rooms ?? []) as SerializedRoom[]).map(
      async ({ referencePhoto, ...rest }) => ({
        ...rest,
        // Pre-v6 backups stringified the blob into `{}` — only restore real data URLs.
        referencePhoto:
          typeof referencePhoto === 'string'
            ? await dataUrlToBlob(referencePhoto)
            : undefined,
      }),
    ),
  )
  const boxes: Container[] = (
    await Promise.all(
      ((parsed.boxes ?? []) as SerializedContainer[]).map(
        async ({ photo, spinFrames, modelIcon, model3d, ...rest }) => ({
          ...rest,
          // Pre-v4 backups stringified container blobs into useless `{}`s —
          // only restore fields that are real data URLs.
          photo:
            typeof photo === 'string' ? await dataUrlToBlob(photo) : undefined,
          spinFrames:
            Array.isArray(spinFrames) && spinFrames.every((f) => typeof f === 'string')
              ? await Promise.all(spinFrames.map(dataUrlToBlob))
              : undefined,
          modelIcon:
            typeof modelIcon === 'string'
              ? await dataUrlToBlob(modelIcon)
              : undefined,
          model3d:
            typeof model3d === 'string' ? await dataUrlToBlob(model3d) : undefined,
        }),
      ),
    )
  ).map(normalizeContainer)
  const fixtures: Fixture[] = await Promise.all(
    ((parsed.fixtures ?? []) as SerializedFixture[]).map(
      async ({ model3d, icon, ...rest }) => ({
        ...rest,
        model3d:
          typeof model3d === 'string' ? await dataUrlToBlob(model3d) : undefined,
        icon: typeof icon === 'string' ? await dataUrlToBlob(icon) : undefined,
      }),
    ),
  )
  const items: Item[] = await Promise.all(
    (parsed.items as SerializedItem[]).map(
      async ({ photo, receipt, model3d, modelIcon, ...rest }) => ({
        ...rest,
        photo: typeof photo === 'string' ? await dataUrlToBlob(photo) : undefined,
        receipt: typeof receipt === 'string' ? await dataUrlToBlob(receipt) : undefined,
        model3d:
          typeof model3d === 'string' ? await dataUrlToBlob(model3d) : undefined,
        modelIcon:
          typeof modelIcon === 'string' ? await dataUrlToBlob(modelIcon) : undefined,
      }),
    ),
  )
  const tags = (parsed.tags ?? []) as Tag[]
  const arrivalEvents = (parsed.arrivalEvents ?? []) as ArrivalEvent[]
  const decor: DecorItem[] = await Promise.all(
    ((parsed.decor ?? []) as SerializedDecor[]).map(async ({ model3d, ...rest }) => ({
      ...rest,
      model3d:
        typeof model3d === 'string' ? await dataUrlToBlob(model3d) : undefined,
    })),
  )

  await db.transaction(
    'rw',
    [
      db.buildings,
      db.rooms,
      db.boxes,
      db.items,
      db.fixtures,
      db.tags,
      db.arrivalEvents,
      db.decor,
    ],
    async () => {
      await Promise.all([
        db.buildings.clear(),
        db.rooms.clear(),
        db.boxes.clear(),
        db.items.clear(),
        db.fixtures.clear(),
        db.tags.clear(),
        db.arrivalEvents.clear(),
        db.decor.clear(),
      ])
      await Promise.all([
        db.buildings.bulkAdd(buildings),
        db.rooms.bulkAdd(rooms),
        db.boxes.bulkAdd(boxes),
        db.items.bulkAdd(items),
        db.fixtures.bulkAdd(fixtures),
        db.tags.bulkAdd(tags),
        db.arrivalEvents.bulkAdd(arrivalEvents),
        db.decor.bulkAdd(decor),
      ])
    },
  )

  return {
    buildings: buildings.length,
    rooms: rooms.length,
    boxes: boxes.length,
    items: items.length,
  }
}

/** Flatten the inventory into a spreadsheet-friendly CSV (one row per item). */
export async function exportCsv(): Promise<Blob> {
  const [buildings, rooms, boxes, items] = await Promise.all([
    db.buildings.toArray(),
    db.rooms.toArray(),
    db.boxes.toArray(),
    db.items.toArray(),
  ])

  const buildingName = new Map(buildings.map((b) => [b.id, b.name]))
  const roomById = new Map(rooms.map((r) => [r.id, r]))
  const boxById = new Map(boxes.map((b) => [b.id, b]))
  const maps = buildLocationMaps(boxes, rooms, buildings)

  const headers = [
    'Building',
    'Room',
    'Container code',
    'Container label',
    'Location path',
    'Item',
    'Quantity',
    'Unit value',
    'Line value',
    'Status',
    'Purchase date',
    'Purchase cost',
    'Has receipt',
    'Sold date',
    'Sold price',
    'Sold fees',
    'Net gain',
    'Notes',
  ]

  const rowsData = items.map((item) => {
    const box = boxById.get(item.boxId)
    const room = box?.roomId ? roomById.get(box.roomId) : undefined
    const building = room?.buildingId ? buildingName.get(room.buildingId) : ''
    const path = box ? formatLocationPath(resolveContainerChain(box.id, maps), ' > ') : ''
    const qty = item.quantity ?? 1
    const unit = item.value ?? 0
    const gain =
      item.status === 'sold' && item.soldPrice != null
        ? (item.soldPrice - (item.soldFees ?? 0) - (item.purchaseCost ?? 0)) * qty
        : null
    return [
      building ?? '',
      room?.name ?? '',
      box?.code ?? '',
      box?.label ?? '',
      path,
      item.name,
      String(qty),
      unit ? unit.toFixed(2) : '',
      unit ? (unit * qty).toFixed(2) : '',
      item.status ?? 'owned',
      item.purchaseDate ?? '',
      item.purchaseCost != null ? item.purchaseCost.toFixed(2) : '',
      item.receipt ? 'yes' : '',
      item.soldAt ?? '',
      item.soldPrice != null ? item.soldPrice.toFixed(2) : '',
      item.soldFees != null ? item.soldFees.toFixed(2) : '',
      gain != null ? gain.toFixed(2) : '',
      item.notes ?? '',
    ]
  })

  const csv = [headers, ...rowsData]
    .map((row) => row.map(csvCell).join(','))
    .join('\r\n')

  // Prepend BOM so Excel reads UTF-8 correctly.
  return new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' })
}

function csvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`
  }
  return value
}
