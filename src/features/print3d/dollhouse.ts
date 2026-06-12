import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js'
import { db } from '@/db/database'
import { KIND_HEIGHT } from '@/features/rooms/RoomWalkPage'
import { shareOrDownload } from '@/lib/labelRender'
import type { Box, Fixture, Point, Room } from '@/types'

/**
 * Dollhouse export: turn a room — or a whole building — into one printable
 * STL. Floor slabs, low open-top walls, every fixture (scanned furniture
 * meshes included), and every placed container as a tiny cube. A physical
 * time capsule: "this is what it used to look like."
 *
 * Import this module dynamically; it pulls in three.js.
 */

interface RoomPlacement {
  room: Room
  fixtures: Fixture[]
  boxes: Box[]
  /** Plate offset + per-axis scale (building layouts squeeze rooms to fit). */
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

async function buildRoomGroup(p: RoomPlacement): Promise<THREE.Group> {
  const { room, fixtures, boxes } = p
  const W = room.mapWidth
  const H = room.mapHeight
  const S = Math.max(W, H)
  const slabT = S * 0.02
  const wallT = S * 0.02
  const wallH = S * 0.09 // low, open-top dollhouse walls
  const outline = outlineOf(room)

  const group = new THREE.Group()

  // Floor slab (solid extrusion).
  const shape = new THREE.Shape(outline.map((pt) => new THREE.Vector2(pt.x, pt.y)))
  const slabGeo = new THREE.ExtrudeGeometry(shape, { depth: slabT, bevelEnabled: false })
  slabGeo.rotateX(Math.PI / 2) // XY shape → XZ plane, extruded downward
  const slab = new THREE.Mesh(slabGeo)
  slab.position.y = slabT
  group.add(slab)

  // Perimeter walls.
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

  // Fixtures: scanned mesh when available, else a solid block.
  const loader = new GLTFLoader()
  for (const f of fixtures) {
    const fw = f.w * W
    const fh = f.h * H
    const fH3 = S * 0.25 * (KIND_HEIGHT[f.kind] ?? 0.35)

    if (f.model3d) {
      try {
        const gltf = await loader.parseAsync(await f.model3d.arrayBuffer(), '')
        const obj = gltf.scene
        const bbox = new THREE.Box3().setFromObject(obj)
        const dims = bbox.getSize(new THREE.Vector3())
        const target = Math.max(fw, fh, fH3)
        const scale =
          (target / Math.max(dims.x, dims.y, dims.z, 1e-6)) * (f.model3dScale ?? 1)
        obj.scale.setScalar(scale)
        const center = bbox.getCenter(new THREE.Vector3())
        const holder = new THREE.Group()
        obj.position.set(-center.x * scale, -bbox.min.y * scale, -center.z * scale)
        holder.add(obj)
        holder.position.set(f.x * W, slabT, f.y * H)
        holder.rotation.y = (-f.rotation * Math.PI) / 180
        group.add(holder)
        continue
      } catch {
        // unreadable mesh — fall through to the block
      }
    }

    const block = new THREE.Mesh(new THREE.BoxGeometry(fw, fH3, fh))
    block.position.set(f.x * W, slabT + fH3 / 2, f.y * H)
    block.rotation.y = (-f.rotation * Math.PI) / 180
    group.add(block)
  }

  // Containers: real scanned meshes when available, else tiny cubes (your
  // time capsule includes your actual stuff, not stand-in blocks).
  for (const b of boxes) {
    if (b.x == null || b.y == null) continue
    const size = S * 0.05

    if (b.model3d) {
      try {
        const gltf = await loader.parseAsync(await b.model3d.arrayBuffer(), '')
        const obj = gltf.scene
        const bbox = new THREE.Box3().setFromObject(obj)
        const dims = bbox.getSize(new THREE.Vector3())
        const scale = (size * 1.8) / Math.max(dims.x, dims.y, dims.z, 1e-6)
        obj.scale.setScalar(scale)
        const center = bbox.getCenter(new THREE.Vector3())
        const holder = new THREE.Group()
        obj.position.set(-center.x * scale, -bbox.min.y * scale, -center.z * scale)
        holder.add(obj)
        holder.position.set(b.x * W, slabT, b.y * H)
        group.add(holder)
        continue
      } catch {
        // unreadable mesh — fall through to the cube
      }
    }

    const cube = new THREE.Mesh(new THREE.BoxGeometry(size, size * 0.9, size))
    cube.position.set(b.x * W, slabT + size * 0.45, b.y * H)
    group.add(cube)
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

/** Print one room as a dollhouse STL. */
export async function exportRoomDollhouse(roomId: string): Promise<void> {
  const room = await db.rooms.get(roomId)
  if (!room) throw new Error('Room not found')
  const [fixtures, boxes] = await Promise.all([
    db.fixtures.where('roomId').equals(roomId).toArray(),
    db.boxes.where('roomId').equals(roomId).toArray(),
  ])
  await exportPlacements(room.name, [
    { room, fixtures, boxes, offsetX: 0, offsetZ: 0, scaleX: 1, scaleZ: 1 },
  ])
}

/**
 * Print a whole building: rooms are placed using their building-map layout
 * on a 100-unit plate, one floor side by side per level offset. Rooms not
 * yet placed on the building map tile along the bottom.
 */
export async function exportBuildingDollhouse(buildingId: string): Promise<void> {
  const building = await db.buildings.get(buildingId)
  if (!building) throw new Error('Building not found')
  const rooms = await db.rooms.where('buildingId').equals(buildingId).toArray()
  if (rooms.length === 0) throw new Error('This building has no rooms yet.')

  const PLATE = 100
  const FLOOR_GAP = PLATE * 1.15 // each floor gets its own plate row
  const floors = [...new Set(rooms.map((r) => r.floor ?? 0))].sort((a, b) => b - a)

  const placements: RoomPlacement[] = []
  let unplacedCol = 0
  for (const room of rooms) {
    const [fixtures, boxes] = await Promise.all([
      db.fixtures.where('roomId').equals(room.id).toArray(),
      db.boxes.where('roomId').equals(room.id).toArray(),
    ])
    const floorRow = floors.indexOf(room.floor ?? 0)
    const rect = room.buildingRect
    if (rect) {
      placements.push({
        room,
        fixtures,
        boxes,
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
