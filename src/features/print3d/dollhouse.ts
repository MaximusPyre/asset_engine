import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js'
import { db } from '@/db/database'
import { KIND_HEIGHT } from '@/features/rooms/RoomWalkPage'
import { shareOrDownload } from '@/lib/labelRender'
import type { Box, Fixture, Item, Point, Room } from '@/types'

/**
 * Dollhouse export: turn a room — or a whole building — into one printable
 * STL. Uses the same GLB meshes as the 3D walkthrough: scanned furniture,
 * containers, loose items, and item 3D scans. A physical time capsule.
 *
 * Import dynamically; pulls in three.js.
 */

interface RoomPlacement {
  room: Room
  fixtures: Fixture[]
  boxes: Box[]
  /** Items inside this room's containers. */
  boxItems: Item[]
  /** Items placed loose in the room. */
  looseItems: Item[]
  /** Ready decor skins by id (for fixture skinDecorId). */
  decorModels: Map<string, Blob>
  offsetX: number
  offsetZ: number
  scaleX: number
  scaleZ: number
}

function outlineOf(room: Room): Point[] {
  const { mapWidth: W, mapHeight: H } = room
  return room.shape?.kind === 'poly' && room.shape.points.length >= 3
    ? room.shape.points.map((p) => ({ x: p.x * W, y: p.y * H }))
    : [
        { x: 0, y: 0 },
        { x: W, y: 0 },
        { x: W, y: H },
        { x: 0, y: H },
      ]
}

function hashColor(name: string): number {
  let h = 0
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0
  return 0x6366f1 + (h % 0x989899)
}

async function loadGlbMesh(
  loader: GLTFLoader,
  blob: Blob,
  targetSize: number,
  scaleMul = 1,
): Promise<THREE.Group | null> {
  try {
    const gltf = await loader.parseAsync(await blob.arrayBuffer(), '')
    const obj = gltf.scene
    const bbox = new THREE.Box3().setFromObject(obj)
    const dims = bbox.getSize(new THREE.Vector3())
    const scale = (targetSize / Math.max(dims.x, dims.y, dims.z, 1e-6)) * scaleMul
    obj.scale.setScalar(scale)
    const center = bbox.getCenter(new THREE.Vector3())
    const holder = new THREE.Group()
    obj.position.set(-center.x * scale, -bbox.min.y * scale, -center.z * scale)
    holder.add(obj)
    return holder
  } catch {
    return null
  }
}

async function buildRoomGroup(p: RoomPlacement): Promise<THREE.Group> {
  const { room, fixtures, boxes, boxItems, looseItems, decorModels } = p
  const W = room.mapWidth
  const H = room.mapHeight
  const S = Math.max(W, H)
  const slabT = S * 0.02
  const wallT = S * 0.02
  const wallH = S * 0.25 // matches walk scene
  const outline = outlineOf(room)
  const fixtureById = new Map(fixtures.map((f) => [f.id, f]))

  const group = new THREE.Group()
  const loader = new GLTFLoader()

  const shape = new THREE.Shape(outline.map((pt) => new THREE.Vector2(pt.x, pt.y)))
  const slabGeo = new THREE.ExtrudeGeometry(shape, { depth: slabT, bevelEnabled: false })
  slabGeo.rotateX(Math.PI / 2)
  const slab = new THREE.Mesh(slabGeo)
  slab.position.y = slabT
  group.add(slab)

  for (let i = 0; i < outline.length; i++) {
    const a = outline[i]!
    const b = outline[(i + 1) % outline.length]!
    const len = Math.hypot(b.x - a.x, b.y - a.y)
    if (len < 1e-6) continue
    const wall = new THREE.Mesh(new THREE.BoxGeometry(len, wallH, wallT))
    wall.position.set((a.x + b.x) / 2, slabT + wallH / 2, (a.y + b.y) / 2)
    wall.rotation.y = -Math.atan2(b.y - a.y, b.x - a.x)
    group.add(wall)
  }

  for (const f of fixtures) {
    const fw = f.w * W
    const fh = f.h * H
    const fH3 = wallH * (KIND_HEIGHT[f.kind] ?? 0.35)
    const rotY = (-f.rotation * Math.PI) / 180

    const skinBlob = f.skinDecorId ? decorModels.get(f.skinDecorId) : undefined
    const meshBlob = skinBlob ?? f.model3d
    if (meshBlob) {
      const holder = await loadGlbMesh(loader, meshBlob, Math.max(fw, fh, fH3), f.model3dScale ?? 1)
      if (holder) {
        holder.position.set(f.x * W, slabT, f.y * H)
        holder.rotation.y = rotY
        group.add(holder)
        continue
      }
    }

    const block = new THREE.Mesh(new THREE.BoxGeometry(fw, fH3, fh))
    block.position.set(f.x * W, slabT + fH3 / 2, f.y * H)
    block.rotation.y = rotY
    group.add(block)
  }

  const itemsByBox = new Map<string, Item[]>()
  for (const it of boxItems) {
    if (it.status != null && it.status !== 'owned') continue
    ;(itemsByBox.get(it.boxId) ?? itemsByBox.set(it.boxId, []).get(it.boxId)!).push(it)
  }

  for (const b of boxes) {
    if (b.x == null || b.y == null) continue
    const size = S * 0.055
    const px = b.x * W
    const pz = b.y * H
    let topY = size * 0.9

    if (b.model3d) {
      const holder = await loadGlbMesh(loader, b.model3d, size * 1.8)
      if (holder) {
        holder.position.set(px, slabT, pz)
        group.add(holder)
        topY = size * 1.85
      }
    } else {
      const cube = new THREE.Mesh(new THREE.BoxGeometry(size, size * 0.9, size))
      cube.position.set(px, slabT + size * 0.45, pz)
      group.add(cube)
    }

    const boxItemsList = (itemsByBox.get(b.id) ?? []).slice(0, 6)
    for (let i = 0; i < boxItemsList.length; i++) {
      const it = boxItemsList[i]!
      const angle = (i / Math.max(boxItemsList.length, 1)) * Math.PI * 2
      const ringR = boxItemsList.length > 1 ? size * 0.45 : 0
      const ix = px + Math.cos(angle) * ringR
      const iz = pz + Math.sin(angle) * ringR
      const iSize = size * 0.34
      const itemY = topY + iSize * 0.55

      if (it.model3d) {
        const h = await loadGlbMesh(loader, it.model3d, iSize * 2.4)
        if (h) {
          h.position.set(ix, slabT + itemY, iz)
          group.add(h)
          continue
        }
      }
      const mini = new THREE.Mesh(
        new THREE.BoxGeometry(iSize, iSize, iSize),
        new THREE.MeshLambertMaterial({ color: hashColor(it.name) }),
      )
      mini.position.set(ix, slabT + itemY, iz)
      mini.rotation.y = angle
      group.add(mini)
    }
  }

  // Loose items — same placement rules as the walkthrough.
  for (const it of looseItems) {
    if (it.posX == null || it.posY == null) continue
    if (it.status != null && it.status !== 'owned') continue
    const px = it.posX * W
    const pz = it.posY * H
    const iSize = S * 0.028
    const fx = it.surfaceFixtureId ? fixtureById.get(it.surfaceFixtureId) : undefined
    let baseY = iSize * 0.55
    if (it.surface === 'on' && fx) {
      baseY = wallH * (KIND_HEIGHT[fx.kind] ?? 0.35) + iSize * 0.55
    } else if (it.surface === 'under') {
      baseY = iSize * 0.4
    }

    if (it.model3d) {
      const h = await loadGlbMesh(loader, it.model3d, iSize * 2.4)
      if (h) {
        h.position.set(px, slabT + baseY, pz)
        group.add(h)
        continue
      }
    }

    const mini = new THREE.Mesh(
      new THREE.BoxGeometry(iSize, iSize, iSize),
      new THREE.MeshLambertMaterial({ color: hashColor(it.name) }),
    )
    mini.position.set(px, slabT + baseY, pz)
    group.add(mini)
  }

  group.position.set(p.offsetX, 0, p.offsetZ)
  group.scale.set(p.scaleX, Math.min(p.scaleX, p.scaleZ), p.scaleZ)
  return group
}

async function exportPlacements(name: string, placements: RoomPlacement[]): Promise<void> {
  const world = new THREE.Group()
  for (const p of placements) world.add(await buildRoomGroup(p))
  world.updateMatrixWorld(true)

  const stl = new STLExporter().parse(world, { binary: true })
  const blob = new Blob([stl as DataView<ArrayBuffer>], { type: 'model/stl' })
  const safe = name.replace(/[^\w-]+/g, '_').slice(0, 40) || 'dollhouse'
  await shareOrDownload(blob, `${safe}_dollhouse.stl`, 'Dollhouse — 3D print file')
}

async function roomAssets(roomId: string): Promise<{
  fixtures: Fixture[]
  boxes: Box[]
  boxItems: Item[]
  looseItems: Item[]
  decorModels: Map<string, Blob>
}> {
  const [fixtures, boxes, looseItems, decorReady] = await Promise.all([
    db.fixtures.where('roomId').equals(roomId).toArray(),
    db.boxes.where('roomId').equals(roomId).toArray(),
    db.items.where('roomId').equals(roomId).toArray(),
    db.decor.where('stage').equals('ready').toArray(),
  ])
  const boxIds = boxes.map((b) => b.id)
  const boxItems =
    boxIds.length > 0 ? await db.items.where('boxId').anyOf(boxIds).toArray() : []
  const decorModels = new Map<string, Blob>()
  for (const d of decorReady) if (d.model3d) decorModels.set(d.id, d.model3d)
  return { fixtures, boxes, boxItems, looseItems, decorModels }
}

/** Print one room as a dollhouse STL. */
export async function exportRoomDollhouse(roomId: string): Promise<void> {
  const room = await db.rooms.get(roomId)
  if (!room) throw new Error('Room not found')
  const assets = await roomAssets(roomId)
  await exportPlacements(room.name, [
    {
      room,
      ...assets,
      offsetX: 0,
      offsetZ: 0,
      scaleX: 1,
      scaleZ: 1,
    },
  ])
}

/** Print a whole building using the building-map layout. */
export async function exportBuildingDollhouse(buildingId: string): Promise<void> {
  const building = await db.buildings.get(buildingId)
  if (!building) throw new Error('Building not found')
  const rooms = await db.rooms.where('buildingId').equals(buildingId).toArray()
  if (rooms.length === 0) throw new Error('This building has no rooms yet.')

  const decorReady = await db.decor.where('stage').equals('ready').toArray()
  const decorModels = new Map<string, Blob>()
  for (const d of decorReady) if (d.model3d) decorModels.set(d.id, d.model3d)

  const PLATE = 100
  const FLOOR_GAP = PLATE * 1.15
  const floors = [...new Set(rooms.map((r) => r.floor ?? 0))].sort((a, b) => b - a)

  const placements: RoomPlacement[] = []
  let unplacedCol = 0
  for (const room of rooms) {
    const { fixtures, boxes, boxItems, looseItems } = await roomAssets(room.id)
    const floorRow = floors.indexOf(room.floor ?? 0)
    const rect = room.buildingRect
    if (rect) {
      placements.push({
        room,
        fixtures,
        boxes,
        boxItems,
        looseItems,
        decorModels,
        offsetX: rect.x * PLATE,
        offsetZ: floorRow * FLOOR_GAP + rect.y * PLATE,
        scaleX: (rect.w * PLATE) / room.mapWidth,
        scaleZ: (rect.h * PLATE) / room.mapHeight,
      })
    } else {
      const side = PLATE * 0.3
      placements.push({
        room,
        fixtures,
        boxes,
        boxItems,
        looseItems,
        decorModels,
        offsetX: unplacedCol * side * 1.1,
        offsetZ: floors.length * FLOOR_GAP,
        scaleX: side / room.mapWidth,
        scaleZ: side / room.mapHeight,
      })
      unplacedCol++
    }
  }

  await exportPlacements(building.name, placements)
}

/** @deprecated alias kept for older imports */
export const exportRoomln = exportRoomDollhouse
