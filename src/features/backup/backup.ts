import { zip, unzip, strToU8, strFromU8, type Zippable } from 'fflate'
import { db } from '@/db/database'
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
const BACKUP_VERSION = 9
const APP_TAG = 'manticore-asset-engine'

/**
 * Blob fields are serialized to strings: in zip backups they're zip paths
 * (e.g. "models/items/helmet-1a2b3c4d.glb"); in legacy JSON backups they
 * were base64 data URLs. Restore handles both.
 */
type SerializedItem = Omit<Item, 'photo' | 'photos' | 'receipt' | 'model3d' | 'modelIcon' | 'fileBlob'> & {
  photo?: string
  photos?: string[]
  receipt?: string
  model3d?: string
  modelIcon?: string
  fileBlob?: string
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

type SerializedDigitalFile = Omit<DigitalFile, 'blob'> & { blob?: string }

interface BackupFile {
  app: string
  version: number
  exportedAt: string
  counts: {
    buildings: number
    rooms: number
    boxes: number
    items: number
    digitalFolders?: number
    digitalFiles?: number
  }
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
  /** AR footprints; absent before v9. */
  structures?: Structure[]
  /** Digital cloud folders; absent before v9. */
  digitalFolders?: DigitalFolder[]
  /** Digital cloud files; absent before v9. */
  digitalFiles?: SerializedDigitalFile[]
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

/** Yield so Android WebView can breathe — avoids renderer kills mid-backup. */
function yieldToMain(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

async function mapSequential<T, R>(items: T[], fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = []
  for (const item of items) {
    out.push(await fn(item))
    await yieldToMain()
  }
  return out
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

export type BackupProgress = (message: string) => void

/** Build zip bytes — processes blobs one-at-a-time to limit peak RAM. */
export async function createBackupBytes(onProgress?: BackupProgress): Promise<Uint8Array> {
  onProgress?.('Reading vault…')
  const [buildings, rooms, boxes, items, fixtures, tags, arrivalEvents, decor, structures, digitalFolders, digitalFiles] =
    await Promise.all([
      db.buildings.toArray(),
      db.rooms.toArray(),
      db.boxes.toArray(),
      db.items.toArray(),
      db.fixtures.toArray(),
      db.tags.toArray(),
      db.arrivalEvents.toArray(),
      db.decor.toArray(),
      db.structures.toArray(),
      db.digitalFolders.toArray(),
      db.digitalFiles.toArray(),
    ])

  const bag = new FileBag()
  const tag8 = (id: string) => id.slice(0, 8)

  onProgress?.(`Packing ${items.length} items…`)
  const serializedItems: SerializedItem[] = await mapSequential(items, async ({ photo, photos, receipt, model3d, modelIcon, fileBlob, ...rest }) => {
    const label = `${rest.name}-${tag8(rest.id)}`
    const gallery = photos?.length ? photos : photo ? [photo] : []
    const photoPaths = await Promise.all(
      gallery.map((blob, i) => bag.addOpt(blob, 'photos/items', `${label}-${i + 1}`, 'jpg')),
    )
    return {
      ...rest,
      photos: photoPaths.filter((p): p is string => Boolean(p)),
      photo: photoPaths[0],
      receipt: await bag.addOpt(receipt, 'receipts', label, 'jpg'),
      model3d: await bag.addOpt(model3d, 'models/items', label, 'glb'),
      modelIcon: await bag.addOpt(modelIcon, 'icons/items', label, 'png'),
      fileBlob: await bag.addOpt(fileBlob, 'vault/documents', label, 'jpg'),
    }
  })

  onProgress?.(`Packing ${rooms.length} rooms…`)
  const serializedRooms: SerializedRoom[] = await mapSequential(rooms, async ({ referencePhoto, ...rest }) => ({
    ...rest,
    referencePhoto: await bag.addOpt(
      referencePhoto,
      'photos/rooms',
      `${rest.name}-${tag8(rest.id)}`,
      'jpg',
    ),
  }))

  onProgress?.(`Packing ${boxes.length} containers…`)
  const serializedBoxes: SerializedContainer[] = await mapSequential(boxes, async ({ photo, spinFrames, modelIcon, model3d, ...rest }) => {
    const label = `${rest.label || rest.code}-${tag8(rest.id)}`
    return {
      ...rest,
      photo: await bag.addOpt(photo, 'photos/containers', label, 'jpg'),
      spinFrames: spinFrames?.length
        ? await (async () => {
            const paths: string[] = []
            for (let i = 0; i < spinFrames.length; i++) {
              paths.push(
                await bag.add(
                  spinFrames[i]!,
                  'photos/spin-frames',
                  `${label}-frame${i + 1}`,
                  'jpg',
                ),
              )
            }
            return paths
          })()
        : undefined,
      modelIcon: await bag.addOpt(modelIcon, 'icons/containers', label, 'png'),
      model3d: await bag.addOpt(model3d, 'models/containers', label, 'glb'),
    }
  })

  onProgress?.(`Packing ${fixtures.length} fixtures…`)
  const serializedFixtures: SerializedFixture[] = await mapSequential(fixtures, async ({ model3d, icon, ...rest }) => {
    const label = `${rest.kind}-${tag8(rest.id)}`
    return {
      ...rest,
      model3d: await bag.addOpt(model3d, 'models/fixtures', label, 'glb'),
      icon: await bag.addOpt(icon, 'icons/fixtures', label, 'png'),
    }
  })

  onProgress?.(`Packing ${decor.length} decor models…`)
  const serializedDecor: SerializedDecor[] = await mapSequential(decor, async ({ model3d, ...rest }) => ({
    ...rest,
    model3d: await bag.addOpt(
      model3d,
      'models/decor',
      `${rest.rarity}-${rest.name}-${tag8(rest.id)}`,
      'glb',
    ),
  }))

  onProgress?.(`Packing ${digitalFiles.length} digital files…`)
  const serializedDigitalFiles: SerializedDigitalFile[] = await mapSequential(
    digitalFiles,
    async ({ blob, ...rest }) => {
      const ext = rest.mimeType.includes('pdf') ? 'pdf' : rest.mimeType.includes('png') ? 'png' : 'jpg'
      const label = `${rest.name}-${tag8(rest.id)}`
      return {
        ...rest,
        blob: await bag.addOpt(blob, 'vault/files', label, ext),
      }
    },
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
      digitalFolders: digitalFolders.length,
      digitalFiles: digitalFiles.length,
    },
    buildings,
    rooms: serializedRooms,
    boxes: serializedBoxes,
    items: serializedItems,
    fixtures: serializedFixtures,
    tags,
    arrivalEvents,
    decor: serializedDecor,
    structures,
    digitalFolders,
    digitalFiles: serializedDigitalFiles,
  }

  onProgress?.('Compressing archive…')
  const files: Zippable = {
    'data.json': [strToU8(JSON.stringify(backup)), { level: 6 }],
    'README.txt': [strToU8(ZIP_README), { level: 6 }],
    ...bag.files,
  }
  return zipAll(files)
}

/** Build the complete backup zip (photos, receipts, and every GLB). */
export async function createBackup(onProgress?: BackupProgress): Promise<Blob> {
  const bytes = await createBackupBytes(onProgress)
  return new Blob([bytes as BlobPart], { type: 'application/zip' })
}

function todayStamp(): string {
  return new Date().toISOString().slice(0, 10)
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  const step = 0x8000
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step))
  }
  return btoa(binary)
}

/** Write large zip to Documents in chunks — avoids one giant base64 string. */
async function writeBytesToDocuments(relPath: string, bytes: Uint8Array): Promise<string> {
  const { Filesystem, Directory } = await import('@capacitor/filesystem')
  const chunkSize = 384 * 1024
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const slice = bytes.subarray(offset, Math.min(offset + chunkSize, bytes.length))
    const data = bytesToBase64(slice)
    if (offset === 0) {
      await Filesystem.writeFile({
        path: relPath,
        data,
        directory: Directory.Documents,
        recursive: true,
      })
    } else {
      await Filesystem.appendFile({
        path: relPath,
        data,
        directory: Directory.Documents,
      })
    }
    await yieldToMain()
  }
  return `Documents/${relPath}`
}

/**
 * Safer backup export — saves straight to Documents on Android (no share sheet
 * memory spike). Web still downloads / shares.
 */
export async function exportBackupSafely(
  onProgress?: BackupProgress,
): Promise<{ savedTo?: string }> {
  const { isNativePlatform } = await import('@/lib/platform')
  const { shareOrDownload } = await import('@/lib/labelRender')
  const bytes = await createBackupBytes(onProgress)
  const filename = `manticore-backup-${todayStamp()}.zip`

  if (isNativePlatform()) {
    onProgress?.('Saving to Documents…')
    const savedTo = await writeBytesToDocuments(`Manticore/backups/${filename}`, bytes)
    return { savedTo }
  }

  const blob = new Blob([bytes as BlobPart], { type: 'application/zip' })
  await shareOrDownload(blob, filename, 'Backup')
  return {}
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
      async ({ photo, photos, receipt, model3d, modelIcon, fileBlob, ...rest }) => {
        const hydratedPhotos = photos?.length
          ? (await Promise.all(photos.map((p) => hydrate(p)))).filter((b): b is Blob => b != null)
          : []
        const legacyPhoto = await hydrate(photo)
        const merged = hydratedPhotos.length ? hydratedPhotos : legacyPhoto ? [legacyPhoto] : []
        return {
          ...rest,
          photos: merged.length ? merged : undefined,
          photo: merged[0],
          receipt: await hydrate(receipt),
          model3d: await hydrate(model3d),
          modelIcon: await hydrate(modelIcon),
          fileBlob: await hydrate(fileBlob),
        }
      },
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
  const structures = (parsed.structures ?? []) as Structure[]
  const digitalFolders = (parsed.digitalFolders ?? []) as DigitalFolder[]
  const digitalFiles: DigitalFile[] = await Promise.all(
    ((parsed.digitalFiles ?? []) as SerializedDigitalFile[]).map(async ({ blob, ...rest }) => ({
      ...rest,
      blob: (await hydrate(blob)) ?? new Blob(),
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
      db.structures,
      db.digitalFolders,
      db.digitalFiles,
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
        db.structures.clear(),
        db.digitalFolders.clear(),
        db.digitalFiles.clear(),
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
        structures.length ? db.structures.bulkAdd(structures) : Promise.resolve(),
        digitalFolders.length ? db.digitalFolders.bulkAdd(digitalFolders) : Promise.resolve(),
        digitalFiles.length ? db.digitalFiles.bulkAdd(digitalFiles) : Promise.resolve(),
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
