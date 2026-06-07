/**
 * Dev-only sample-data seeder used to populate the app with a realistic
 * inventory for store screenshots and local testing. Never imported in
 * production builds (guarded behind `import.meta.env.DEV` in main.tsx).
 */
import { db } from '@/db/database'
import { containersRepo, buildingsRepo, itemsRepo, roomsRepo } from '@/db/repositories'
import { BUILDING_CANVAS } from '@/features/buildings/layout'
import type { Point, Rect, RoomShape } from '@/types'

const L_SHAPE: Point[] = [
  { x: 0.08, y: 0.08 },
  { x: 0.62, y: 0.08 },
  { x: 0.62, y: 0.48 },
  { x: 0.92, y: 0.48 },
  { x: 0.92, y: 0.92 },
  { x: 0.08, y: 0.92 },
]

const T_SHAPE: Point[] = [
  { x: 0.08, y: 0.08 },
  { x: 0.92, y: 0.08 },
  { x: 0.92, y: 0.42 },
  { x: 0.66, y: 0.42 },
  { x: 0.66, y: 0.92 },
  { x: 0.34, y: 0.92 },
  { x: 0.34, y: 0.42 },
  { x: 0.08, y: 0.42 },
]

/** Draw a small, attractive placeholder product photo and return it as a blob. */
function makePhoto(glyph: string, from: string, to: string): Promise<Blob> {
  const size = 512
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!
  const grad = ctx.createLinearGradient(0, 0, size, size)
  grad.addColorStop(0, from)
  grad.addColorStop(1, to)
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, size, size)
  // subtle vignette
  const radial = ctx.createRadialGradient(size / 2, size * 0.42, size * 0.1, size / 2, size / 2, size * 0.7)
  radial.addColorStop(0, 'rgba(255,255,255,0.25)')
  radial.addColorStop(1, 'rgba(0,0,0,0.12)')
  ctx.fillStyle = radial
  ctx.fillRect(0, 0, size, size)
  ctx.font = `${size * 0.5}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(glyph, size / 2, size * 0.52)
  return new Promise((resolve) =>
    canvas.toBlob((b) => resolve(b!), 'image/jpeg', 0.9),
  )
}

interface RoomDef {
  name: string
  description: string
  color: string
  shape: RoomShape
  mapWidth: number
  mapHeight: number
  rect: Rect
}

const ROOMS: RoomDef[] = [
  {
    name: 'Living Room',
    description: 'Front of the house',
    color: '#2563eb',
    shape: { kind: 'rect' },
    mapWidth: 1400,
    mapHeight: 900,
    rect: { x: 0.04, y: 0.06, w: 0.42, h: 0.4 },
  },
  {
    name: 'Kitchen',
    description: 'Pantry & appliances',
    color: '#059669',
    shape: { kind: 'rect' },
    mapWidth: 1000,
    mapHeight: 1000,
    rect: { x: 0.5, y: 0.06, w: 0.3, h: 0.4 },
  },
  {
    name: 'Office',
    description: 'Cables & electronics',
    color: '#d97706',
    shape: { kind: 'rect' },
    mapWidth: 900,
    mapHeight: 1400,
    rect: { x: 0.84, y: 0.06, w: 0.12, h: 0.88 },
  },
  {
    name: 'Garage',
    description: 'Tools & seasonal',
    color: '#dc2626',
    shape: { kind: 'poly', points: L_SHAPE },
    mapWidth: 1400,
    mapHeight: 900,
    rect: { x: 0.04, y: 0.52, w: 0.42, h: 0.42 },
  },
  {
    name: 'Bedroom',
    description: 'Closet storage',
    color: '#7c3aed',
    shape: { kind: 'poly', points: T_SHAPE },
    mapWidth: 1400,
    mapHeight: 900,
    rect: { x: 0.5, y: 0.52, w: 0.3, h: 0.42 },
  },
]

interface BoxDef {
  label: string
  description: string
  color: string
  x: number
  y: number
  items: { name: string; quantity: number; value?: number; photo?: [string, string, string] }[]
}

const BOXES_BY_ROOM: Record<string, BoxDef[]> = {
  'Living Room': [
    {
      label: 'Board games',
      description: 'Family game night',
      color: '#2563eb',
      x: 0.28,
      y: 0.32,
      items: [
        { name: 'Catan', quantity: 1, value: 45, photo: ['🎲', '#3b82f6', '#1d4ed8'] },
        { name: 'Chess set', quantity: 1, value: 60, photo: ['♟️', '#64748b', '#334155'] },
        { name: 'Playing cards', quantity: 4, value: 8 },
      ],
    },
    {
      label: 'A/V gear',
      description: 'Cables & remotes',
      color: '#0ea5e9',
      x: 0.7,
      y: 0.6,
      items: [
        { name: 'HDMI cables', quantity: 6, value: 12 },
        { name: 'Soundbar', quantity: 1, value: 180, photo: ['🔊', '#0ea5e9', '#0369a1'] },
      ],
    },
  ],
  Kitchen: [
    {
      label: 'Bakeware',
      description: 'Pans & molds',
      color: '#059669',
      x: 0.3,
      y: 0.4,
      items: [
        { name: 'Stand mixer', quantity: 1, value: 320, photo: ['🍰', '#10b981', '#047857'] },
        { name: 'Cake pans', quantity: 5, value: 15 },
      ],
    },
    {
      label: 'Small appliances',
      description: 'Counter overflow',
      color: '#14b8a6',
      x: 0.68,
      y: 0.66,
      items: [
        { name: 'Blender', quantity: 1, value: 90, photo: ['🥤', '#14b8a6', '#0f766e'] },
        { name: 'Air fryer', quantity: 1, value: 130 },
      ],
    },
  ],
  Office: [
    {
      label: 'Cables',
      description: 'USB-C, power',
      color: '#d97706',
      x: 0.5,
      y: 0.3,
      items: [
        { name: 'USB-C cables', quantity: 10, value: 9 },
        { name: 'Power bank', quantity: 2, value: 40, photo: ['🔋', '#f59e0b', '#b45309'] },
      ],
    },
    {
      label: 'Spare tech',
      description: 'Keyboards & mice',
      color: '#f59e0b',
      x: 0.5,
      y: 0.7,
      items: [
        { name: 'Mechanical keyboard', quantity: 1, value: 110, photo: ['⌨️', '#f59e0b', '#92400e'] },
        { name: 'Wireless mouse', quantity: 2, value: 35 },
      ],
    },
  ],
  Garage: [
    {
      label: 'Power tools',
      description: 'Drills & saws',
      color: '#dc2626',
      x: 0.3,
      y: 0.35,
      items: [
        { name: 'Cordless drill', quantity: 1, value: 150, photo: ['🛠️', '#ef4444', '#991b1b'] },
        { name: 'Circular saw', quantity: 1, value: 120 },
        { name: 'Drill bits', quantity: 1, value: 25 },
      ],
    },
    {
      label: 'Holiday decor',
      description: 'Seasonal',
      color: '#ea580c',
      x: 0.72,
      y: 0.75,
      items: [
        { name: 'String lights', quantity: 8, value: 14, photo: ['🎄', '#22c55e', '#15803d'] },
        { name: 'Ornaments', quantity: 1, value: 30 },
      ],
    },
    {
      label: 'Camping',
      description: 'Outdoor gear',
      color: '#b91c1c',
      x: 0.2,
      y: 0.8,
      items: [
        { name: 'Tent (4-person)', quantity: 1, value: 200, photo: ['⛺', '#f97316', '#c2410c'] },
        { name: 'Sleeping bags', quantity: 3, value: 60 },
      ],
    },
  ],
  Bedroom: [
    {
      label: 'Winter clothes',
      description: 'Off-season',
      color: '#7c3aed',
      x: 0.5,
      y: 0.28,
      items: [
        { name: 'Wool coats', quantity: 2, value: 140, photo: ['🧥', '#8b5cf6', '#6d28d9'] },
        { name: 'Sweaters', quantity: 8, value: 25 },
      ],
    },
    {
      label: 'Shoes',
      description: 'Closet boxes',
      color: '#a855f7',
      x: 0.5,
      y: 0.72,
      items: [
        { name: 'Running shoes', quantity: 2, value: 95, photo: ['👟', '#a855f7', '#7e22ce'] },
        { name: 'Dress shoes', quantity: 3, value: 80 },
      ],
    },
  ],
}

/** Wipe all data and insert a realistic sample inventory. */
export async function seedSampleData(): Promise<string> {
  await db.transaction('rw', db.buildings, db.rooms, db.boxes, db.items, async () => {
    await Promise.all([
      db.buildings.clear(),
      db.rooms.clear(),
      db.boxes.clear(),
      db.items.clear(),
    ])
  })

  const building = await buildingsRepo.create({
    name: 'Main House',
    description: 'Everything we own',
    address: '123 Example St, Philadelphia, PA 19103, USA',
    latitude: 39.9526,
    longitude: -75.1652,
    arrivalRadiusMeters: 100,
    color: '#4f46e5',
    mapWidth: BUILDING_CANVAS.width,
    mapHeight: BUILDING_CANVAS.height,
  })

  let boxCount = 0
  let itemCount = 0
  const ids: { buildingId: string; rooms: Record<string, string>; boxes: Record<string, string> } = {
    buildingId: building.id,
    rooms: {},
    boxes: {},
  }

  for (const def of ROOMS) {
    const room = await roomsRepo.create({
      name: def.name,
      description: def.description,
      color: def.color,
      mapWidth: def.mapWidth,
      mapHeight: def.mapHeight,
      shape: def.shape,
    })
    await roomsRepo.assignBuilding(room.id, building.id, def.rect)
    ids.rooms[def.name] = room.id

    for (const boxDef of BOXES_BY_ROOM[def.name] ?? []) {
      const box = await containersRepo.create({
        label: boxDef.label,
        description: boxDef.description,
        containerType: 'BOX',
        isMobile: false,
        parentType: 'room',
        parentId: room.id,
        color: boxDef.color,
        roomId: room.id,
        status: 'active',
      })
      await containersRepo.setPosition(box.id, boxDef.x, boxDef.y)
      ids.boxes[boxDef.label] = box.id
      boxCount++

      for (const itemDef of boxDef.items) {
        const photo = itemDef.photo
          ? await makePhoto(itemDef.photo[0], itemDef.photo[1], itemDef.photo[2])
          : undefined
        await itemsRepo.create({
          boxId: box.id,
          name: itemDef.name,
          quantity: itemDef.quantity,
          value: itemDef.value,
          photo,
        })
        itemCount++
      }
    }
  }

  // Mobile-container demo: a Motorcycle parked at the building holds a Backpack
  // which holds the gear. Exercises nesting, mobility, and path resolution
  // (search "Camera" -> Camera -> Backpack -> Motorcycle -> Main House).
  const motorcycle = await containersRepo.create({
    label: 'Motorcycle',
    description: 'Daily rider',
    containerType: 'VEHICLE',
    isMobile: true,
    parentType: 'building',
    parentId: building.id,
    color: '#0f172a',
    status: 'active',
  })
  ids.boxes['Motorcycle'] = motorcycle.id
  boxCount++

  const backpack = await containersRepo.create({
    label: 'Backpack',
    description: 'Everyday carry',
    containerType: 'BACKPACK',
    isMobile: true,
    parentType: 'container',
    parentId: motorcycle.id,
    color: '#9333ea',
    status: 'active',
  })
  ids.boxes['Backpack'] = backpack.id
  boxCount++

  const backpackItems: { name: string; quantity: number; value: number; photo?: [string, string, string] }[] = [
    { name: 'Camera', quantity: 1, value: 850, photo: ['📷', '#a855f7', '#6d28d9'] },
    { name: 'Charger', quantity: 1, value: 35 },
    { name: 'Laptop', quantity: 1, value: 1400, photo: ['💻', '#7c3aed', '#5b21b6'] },
  ]
  for (const itemDef of backpackItems) {
    const photo = itemDef.photo
      ? await makePhoto(itemDef.photo[0], itemDef.photo[1], itemDef.photo[2])
      : undefined
    await itemsRepo.create({
      boxId: backpack.id,
      name: itemDef.name,
      quantity: itemDef.quantity,
      value: itemDef.value,
      photo,
    })
    itemCount++
  }

  // Show the app in its fully-unlocked state for screenshots.
  try {
    localStorage.setItem('manticore.pro.devOverride', 'true')
  } catch {
    // ignore
  }
  ;(window as unknown as Record<string, unknown>).manticoreIds = ids

  return `Seeded 1 building, ${ROOMS.length} rooms, ${boxCount} containers, ${itemCount} items.`
}

/** Remove all sample data. */
export async function clearSampleData(): Promise<void> {
  await db.transaction('rw', db.buildings, db.rooms, db.boxes, db.items, async () => {
    await Promise.all([
      db.buildings.clear(),
      db.rooms.clear(),
      db.boxes.clear(),
      db.items.clear(),
    ])
  })
}
