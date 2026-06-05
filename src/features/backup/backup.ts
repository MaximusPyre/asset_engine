import { db } from '@/db/database'
import type { Box, Building, Item, Room } from '@/types'

/**
 * Full local backup: every building, room, box, and item — including item
 * photos, which are embedded as base64 data URLs so a single file restores the
 * entire app exactly. This is the safety net before trusting a local-only app
 * with insurance-grade records.
 */
const BACKUP_VERSION = 2
const APP_TAG = 'manticore-asset-engine'

type SerializedItem = Omit<Item, 'photo'> & { photo?: string }

interface BackupFile {
  app: string
  version: number
  exportedAt: string
  counts: { buildings: number; rooms: number; boxes: number; items: number }
  buildings: Building[]
  rooms: Room[]
  boxes: Box[]
  items: SerializedItem[]
}

export interface RestoreResult {
  buildings: number
  rooms: number
  boxes: number
  items: number
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onloadend = () => resolve(reader.result as string)
    reader.onerror = reject
    reader.readAsDataURL(blob)
  })
}

async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  return (await fetch(dataUrl)).blob()
}

/** Build a complete, photo-inclusive backup as a downloadable JSON blob. */
export async function createBackup(): Promise<Blob> {
  const [buildings, rooms, boxes, items] = await Promise.all([
    db.buildings.toArray(),
    db.rooms.toArray(),
    db.boxes.toArray(),
    db.items.toArray(),
  ])

  const serializedItems: SerializedItem[] = await Promise.all(
    items.map(async ({ photo, ...rest }) => ({
      ...rest,
      photo: photo ? await blobToDataUrl(photo) : undefined,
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
    rooms,
    boxes,
    items: serializedItems,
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

  const buildings = (parsed.buildings ?? []) as Building[]
  const rooms = (parsed.rooms ?? []) as Room[]
  const boxes = (parsed.boxes ?? []) as Box[]
  const items: Item[] = await Promise.all(
    (parsed.items as SerializedItem[]).map(async ({ photo, ...rest }) => ({
      ...rest,
      photo: photo ? await dataUrlToBlob(photo) : undefined,
    })),
  )

  await db.transaction(
    'rw',
    db.buildings,
    db.rooms,
    db.boxes,
    db.items,
    async () => {
      await Promise.all([
        db.buildings.clear(),
        db.rooms.clear(),
        db.boxes.clear(),
        db.items.clear(),
      ])
      await Promise.all([
        db.buildings.bulkAdd(buildings),
        db.rooms.bulkAdd(rooms),
        db.boxes.bulkAdd(boxes),
        db.items.bulkAdd(items),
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

  const headers = [
    'Building',
    'Room',
    'Box code',
    'Box label',
    'Item',
    'Quantity',
    'Unit value',
    'Line value',
    'Notes',
  ]

  const rowsData = items.map((item) => {
    const box = boxById.get(item.boxId)
    const room = box?.roomId ? roomById.get(box.roomId) : undefined
    const building = room?.buildingId ? buildingName.get(room.buildingId) : ''
    const qty = item.quantity ?? 1
    const unit = item.value ?? 0
    return [
      building ?? '',
      room?.name ?? '',
      box?.code ?? '',
      box?.label ?? '',
      item.name,
      String(qty),
      unit ? unit.toFixed(2) : '',
      unit ? (unit * qty).toFixed(2) : '',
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
