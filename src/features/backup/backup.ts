import { zip, unzip, strToU8, strFromU8, type Zippable } from 'fflate'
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
 * Full local backup as a ZIP archive: EVERYTHING needed to restore the app
 * to its exact previous state — buildings (incl. gardens), rooms (incl.
 * floor plans & reference photos), containers, items, fixtures, claimed
 * tags, GPS arrival history, and the gacha decor collection.
 *
 * The zip is intentionally human-browsable: open it anywhere and the 3D
 * models you paid diamonds for sit in `models/` as standalone .glb files
 * (named after the thing they belong to), photos in `photos/`, receipts in
 * `receipts/`. `data.json` carries the records and references those files
 * by path. Only the game wallet (coins/diamonds) stays out: purchases are
 * anchored to Google Play.
 *
 * Restore accepts BOTH this zip format and the legacy v≤7 single-JSON
 * backups (where blobs were inlined as base64 data URLs).
 */
const BACKUP_VERSION = 8
const APP_TAG = 'manticore-asset-engine'

/**
 * Blob fields are serialized to strings: in zip backups they're zip paths
 * (e.g. "models/items/helmet-1a2b3c4d.glb"); in legacy JSON backups they
 * were base64 data URLs. Restore handles both.
 */
type SerializedItem = Omit<Item, 'photo' | 'receipt' | 'model3d' | 'modelIcon'> & {
  photo?: string
  receipt?: string
  model3d?: string
  modelIcon?: string
}

type SerializedRoom = Omit<Room, 'referencePhoto'> & { referencePhoto?: string }

type SerializedContainer = Omit<
  Container,
  'photo' | 'spinFrames' | 'modelIcon' | 'model3d'
> & {
  model3d?: string
  photo?: string
  spinFrames?: string[]
  modelIcon?: string
}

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

/* --------------------------- zip file plumbing --------------------------- */

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'model/gltf-binary': 'glb',
}

const EXT_TO_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  glb: 'model/gltf-binary',
}

/** "Majestic Golden Baroque Door" → "majestic-golden-baroque-door". */
function safeName(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'unnamed'
  )
}

function zipAll(files: Zippable): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    zip(files, { level: 0 }, (err, data) => (err ? reject(err) : resolve(data)))
  })
}

function unzipAll(data: Uint8Array): Promise<Record<string, Uint8Array>> {
  return new Promise((resolve, reject) => {
    unzip(data, (err, files) => (err ? reject(err) : resolve(files)))
  })
}

/**
 * Collects binary entries during backup creation. Blobs become zip files at
 * meaningful, human-readable paths; the serialized record stores the path.
 */
class FileBag {
  files: Zippable = {}
  private used = new Set<string>()

  async add(blob: Blob, dir: string, label: string, fallbackExt: string): Promise<string> {
    const ext = MIME_TO_EXT[blob.type] ?? fallbackExt
    let path = `${dir}/${safeName(label)}.${ext}`
    // Names can collide ("box", "box") — suffix until unique.
    for (let i = 2; this.used.has(path); i++) {
      path = `${dir}/${safeName(label)}-${i}.${ext}`
    }
    this.used.add(path)
    this.files[path] = new Uint8Array(await blob.arrayBuffer())
    return path
  }

  async addOpt(
    blob: Blob | undefined,
    dir: string,
    label: string,
    fallbackExt: string,
  ): Promise<string | undefined> {
    return blob ? this.add(blob, dir, label, fallbackExt) : undefined
  }
}

const ZIP_README = `MANTICORE ASSET ENGINE — FULL BACKUP
=====================================

This archive contains EVERYTHING from your vault:

  data.json   — every building, room, container, item, fixture, tag,
                arrival event and decor record. Blob fields reference the
                files below by path.
  models/     — every 3D model (.glb) you scanned or pulled from packs,
                including the AI-forged decor you paid diamonds for.
                GLB files open in Windows 3D Viewer, Blender, three.js,
                <model-viewer>, and convert to STL/OBJ for 3D printing
                (e.g. in Blender: File > Export > STL).
  photos/     — item, container and room reference photos.
  receipts/   — receipt photos attached to items.
  icons/      — cutout icons used on the 2D map.

To restore: Settings > Restore from backup > pick this zip.
Coins/diamonds are not in backups — they live in Google Play.
`

/* ------------------------------- create ------------------------------- */

/** Build the complete backup zip (photos, receipts, and every GLB). */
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

  const bag = new FileBag()
  const tag8 = (id: string) => id.slice(0, 8)

  const serializedItems: SerializedItem[] = await Promise.all(
    items.map(async ({ photo, receipt, model3d, modelIcon, ...rest }) => {
      const label = `${rest.name}-${tag8(rest.id)}`
      return {
        ...rest,
        photo: await bag.addOpt(photo, 'photos/items', label, 'jpg'),
        receipt: await bag.addOpt(receipt, 'receipts', label, 'jpg'),
        model3d: await bag.addOpt(model3d, 'models/items', label, 'glb'),
        modelIcon: await bag.addOpt(modelIcon, 'icons/items', label, 'png'),
      }
    }),
  )

  const serializedRooms: SerializedRoom[] = await Promise.all(
    rooms.map(async ({ referencePhoto, ...rest }) => ({
      ...rest,
      referencePhoto: await bag.addOpt(
        referencePhoto,
        'photos/rooms',
        `${rest.name}-${tag8(rest.id)}`,
        'jpg',
      ),
    })),
  )

  const serializedBoxes: SerializedContainer[] = await Promise.all(
    boxes.map(async ({ photo, spinFrames, modelIcon, model3d, ...rest }) => {
      const label = `${rest.label || rest.code}-${tag8(rest.id)}`
      return {
        ...rest,
        photo: await bag.addOpt(photo, 'photos/containers', label, 'jpg'),
        spinFrames: spinFrames?.length
          ? await Promise.all(
              spinFrames.map((f, i) =>
                bag.add(f, 'photos/spin-frames', `${label}-frame${i + 1}`, 'jpg'),
              ),
            )
          : undefined,
        modelIcon: await bag.addOpt(modelIcon, 'icons/containers', label, 'png'),
        model3d: await bag.addOpt(model3d, 'models/containers', label, 'glb'),
      }
    }),
  )

  const serializedFixtures: SerializedFixture[] = await Promise.all(
    fixtures.map(async ({ model3d, icon, ...rest }) => {
      const label = `${rest.kind}-${tag8(rest.id)}`
      return {
        ...rest,
        model3d: await bag.addOpt(model3d, 'models/fixtures', label, 'glb'),
        icon: await bag.addOpt(icon, 'icons/fixtures', label, 'png'),
      }
    }),
  )

  const serializedDecor: SerializedDecor[] = await Promise.all(
    decor.map(async ({ model3d, ...rest }) => ({
      ...rest,
      model3d: await bag.addOpt(
        model3d,
        'models/decor',
        `${rest.rarity}-${rest.name}-${tag8(rest.id)}`,
        'glb',
      ),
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

  // Compress only the text entries; media/GLBs are already compressed.
  const files: Zippable = {
    'data.json': [strToU8(JSON.stringify(backup)), { level: 6 }],
    'README.txt': [strToU8(ZIP_README), { level: 6 }],
    ...bag.files,
  }
  const bytes = await zipAll(files)
  return new Blob([bytes as BlobPart], { type: 'application/zip' })
}

/* ------------------------------- restore ------------------------------- */

/**
 * Restore a backup (zip v8+ or legacy single-JSON), replacing all current
 * data. Blob fields hydrate from zip entries (path refs) or base64 data
 * URLs (legacy), whichever the file uses.
 */
export async function restoreBackup(file: File): Promise<RestoreResult> {
  const head = new Uint8Array(await file.slice(0, 2).arrayBuffer())
  const isZip = head[0] === 0x50 && head[1] === 0x4b // "PK"

  let text: string
  let entries: Record<string, Uint8Array> = {}
  if (isZip) {
    entries = await unzipAll(new Uint8Array(await file.arrayBuffer()))
    const dataJson = entries['data.json']
    if (!dataJson) {
      throw new Error('This zip is missing data.json — not a Manticore backup.')
    }
    text = strFromU8(dataJson)
  } else {
    text = await file.text()
  }

  let parsed: Partial<BackupFile>
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error('This file is not a valid backup (could not read it).')
  }

  if (parsed.app !== APP_TAG || !Array.isArray(parsed.items)) {
    throw new Error('This does not look like a Manticore backup file.')
  }

  /** Hydrate one serialized blob field: zip path, data URL, or absent. */
  const hydrate = async (value: unknown): Promise<Blob | undefined> => {
    if (typeof value !== 'string' || value === '') return undefined
    if (value.startsWith('data:')) return dataUrlToBlob(value)
    const bytes = entries[value]
    if (!bytes) return undefined
    const ext = value.split('.').pop() ?? ''
    return new Blob([bytes as BlobPart], {
      type: EXT_TO_MIME[ext] ?? 'application/octet-stream',
    })
  }

  const buildings = ((parsed.buildings ?? []) as Building[]).map(normalizeBuilding)
  const rooms: Room[] = await Promise.all(
    ((parsed.rooms ?? []) as SerializedRoom[]).map(
      async ({ referencePhoto, ...rest }) => ({
        ...rest,
        referencePhoto: await hydrate(referencePhoto),
      }),
    ),
  )
  const boxes: Container[] = (
    await Promise.all(
      ((parsed.boxes ?? []) as SerializedContainer[]).map(
        async ({ photo, spinFrames, modelIcon, model3d, ...rest }) => {
          const frames = Array.isArray(spinFrames)
            ? (await Promise.all(spinFrames.map(hydrate))).filter(
                (b): b is Blob => b !== undefined,
              )
            : []
          return {
            ...rest,
            photo: await hydrate(photo),
            spinFrames: frames.length ? frames : undefined,
            modelIcon: await hydrate(modelIcon),
            model3d: await hydrate(model3d),
          }
        },
      ),
    )
  ).map(normalizeContainer)
  const fixtures: Fixture[] = await Promise.all(
    ((parsed.fixtures ?? []) as SerializedFixture[]).map(
      async ({ model3d, icon, ...rest }) => ({
        ...rest,
        model3d: await hydrate(model3d),
        icon: await hydrate(icon),
      }),
    ),
  )
  const items: Item[] = await Promise.all(
    (parsed.items as SerializedItem[]).map(
      async ({ photo, receipt, model3d, modelIcon, ...rest }) => ({
        ...rest,
        photo: await hydrate(photo),
        receipt: await hydrate(receipt),
        model3d: await hydrate(model3d),
        modelIcon: await hydrate(modelIcon),
      }),
    ),
  )
  const tags = (parsed.tags ?? []) as Tag[]
  const arrivalEvents = (parsed.arrivalEvents ?? []) as ArrivalEvent[]
  const decor: DecorItem[] = await Promise.all(
    ((parsed.decor ?? []) as SerializedDecor[]).map(async ({ model3d, ...rest }) => ({
      ...rest,
      model3d: await hydrate(model3d),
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
