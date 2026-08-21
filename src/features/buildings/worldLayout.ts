import type { Fixture, Point, Rect, Room } from '@/types'
import { findSafeSpawn2D, type Collider2D } from '@/features/mapping/collision2d'
import { fitRoomMapFillSlot } from '@/features/mapping/roomMapScale'
import { alignBuildingGroupRects, autoTileRect } from './layout'
import { doorOnPlanEdge, sharedRectEdges } from './sharedWallDoors'
import { roomShapePoints } from './outline'

export interface WorldRoomSlot {
  room: Room
  idx: number
  rect: Rect
  rx: number
  rz: number
  rw: number
  rd: number
  /** Vertical world Y for this floor deck. */
  floorY: number
  /** Room.floor value (0 = main). */
  floorLevel: number
  /** Map layout inside the slot (matches 2D editor aspect). */
  layout: ReturnType<typeof fitRoomMapFillSlot>
  localOutline: Point[]
}

export interface WorldLayout {
  slots: WorldRoomSlot[]
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number }
  refRoomS: number
  walkCx: number
  walkCz: number
  walkS: number
}

/** World units per normalized building-map unit (adjacent rects stay edge-aligned). */
function worldScalePerNorm(refRoomS: number): number {
  return refRoomS / autoTileRect(0).w
}

/** Map building-plan rect → world slot (size from floor plan, not per-room mapWidth). */
function slotWorldRect(
  rect: Rect,
  minRectX: number,
  minRectY: number,
  worldPerNorm: number,
): { rx: number; rz: number; rw: number; rd: number } {
  const rw = rect.w * worldPerNorm
  const rd = rect.h * worldPerNorm
  const rx = (rect.x - minRectX) * worldPerNorm
  const rz = (rect.y - minRectY) * worldPerNorm
  return { rx, rz, rw, rd }
}

function makeSlot(
  room: Room,
  idx: number,
  rect: Rect,
  minRectX: number,
  minRectY: number,
  worldPerNorm: number,
  floorY: number,
): WorldRoomSlot {
  const { rx, rz, rw, rd } = slotWorldRect(rect, minRectX, minRectY, worldPerNorm)
  const layout = fitRoomMapFillSlot(rx, rz, rw, rd, room.mapWidth, room.mapHeight)
  const localOutline = roomShapePoints(room.shape).map((p) => ({
    x: p.x * layout.layoutW,
    y: p.y * layout.layoutH,
  }))
  return {
    room,
    idx,
    rect,
    rx,
    rz,
    rw,
    rd,
    floorY,
    floorLevel: room.floor ?? 0,
    layout,
    localOutline,
  }
}

/** Flush adjacent rooms on the building map so shared walls meet with no micro-gap. */
function snapAdjacentSlotEdges(slots: WorldRoomSlot[]): void {
  const eps = 1e-4
  const groupEps = 0.06
  for (let i = 0; i < slots.length; i++) {
    for (let j = i + 1; j < slots.length; j++) {
      const a = slots[i]!
      const b = slots[j]!
      const ra = a.rect
      const rb = b.rect
      const sameGroup =
        a.room.buildingGroupId != null && a.room.buildingGroupId === b.room.buildingGroupId
      const edgeEps = sameGroup ? groupEps : eps

      if (Math.abs(ra.x - (rb.x + rb.w)) < edgeEps) {
        a.rx = b.rx + b.rw
      } else if (Math.abs(ra.x + ra.w - rb.x) < edgeEps) {
        b.rx = a.rx + a.rw
      }

      if (Math.abs(ra.y - (rb.y + rb.h)) < edgeEps) {
        a.rz = b.rz + b.rd
      } else if (Math.abs(ra.y + ra.h - rb.y) < edgeEps) {
        b.rz = a.rz + a.rd
      }
    }
  }
}

/** Snap grouped rooms on the building map so shared walls align in the plan. */
function alignRectsForGroupedRooms(rooms: Room[]): Map<string, Rect> {
  const overrides = new Map<string, Rect>()
  const groups = new Map<string, Room[]>()
  for (const r of rooms) {
    if (!r.buildingGroupId || !r.buildingRect) continue
    ;(groups.get(r.buildingGroupId) ?? groups.set(r.buildingGroupId, []).get(r.buildingGroupId)!)!.push(r)
  }
  for (const members of groups.values()) {
    if (members.length < 2) continue
    for (const [id, rect] of alignBuildingGroupRects(members)) {
      overrides.set(id, rect)
    }
  }
  return overrides
}

/** World position just inside a linked room past a doorway. */
export function spawnPastLinkedDoor(
  targetSlot: WorldRoomSlot,
  doorX: number,
  doorZ: number,
): { x: number; z: number } {
  const cx = targetSlot.layout.originX + targetSlot.layout.layoutW / 2
  const cz = targetSlot.layout.originZ + targetSlot.layout.layoutH / 2
  const dx = cx - doorX
  const dz = cz - doorZ
  const len = Math.hypot(dx, dz) || 1
  const step = Math.max(targetSlot.rw, targetSlot.rd) * 0.14
  return { x: doorX + (dx / len) * step, z: doorZ + (dz / len) * step }
}

/** Place all floor levels from the building plan — stacked decks in world Y. */
export function layoutBuildingWorld(
  rooms: Room[],
  mapW: number,
  mapH: number,
  fixtures: Fixture[] = [],
): WorldLayout {
  void mapW
  void mapH
  void fixtures
  const rectOverrides = alignRectsForGroupedRooms(rooms)
  const placed = rooms
    .map((room, idx) => ({
      room,
      idx,
      rect: rectOverrides.get(room.id) ?? room.buildingRect ?? autoTileRect(idx),
    }))
    .filter(({ room }) => room.buildingId != null || room.buildingRect != null)

  const refRoomS = Math.max(mapW, mapH)
  const worldPerNorm = worldScalePerNorm(refRoomS)
  const floorStep = refRoomS * 0.32

  if (placed.length === 0) {
    return {
      slots: [],
      bounds: { minX: 0, maxX: refRoomS, minZ: 0, maxZ: refRoomS * 0.7 },
      refRoomS,
      walkCx: refRoomS / 2,
      walkCz: refRoomS * 0.35,
      walkS: refRoomS,
    }
  }

  const minRectX = Math.min(...placed.map((g) => g.rect.x))
  const minRectY = Math.min(...placed.map((g) => g.rect.y))

  const slots: WorldRoomSlot[] = placed.map(({ room, idx, rect }) =>
    makeSlot(
      room,
      idx,
      rect,
      minRectX,
      minRectY,
      worldPerNorm,
      (room.floor ?? 0) * floorStep,
    ),
  )
  snapAdjacentSlotEdges(slots.filter((s) => s.floorLevel === 0))
  for (const level of [...new Set(slots.map((s) => s.floorLevel))]) {
    if (level === 0) continue
    snapAdjacentSlotEdges(slots.filter((s) => s.floorLevel === level))
  }

  let minX = Infinity
  let maxX = -Infinity
  let minZ = Infinity
  let maxZ = -Infinity
  for (const s of slots) {
    minX = Math.min(minX, s.rx)
    maxX = Math.max(maxX, s.rx + s.rw)
    minZ = Math.min(minZ, s.rz)
    maxZ = Math.max(maxZ, s.rz + s.rd)
  }
  const pad = refRoomS * 0.22
  const bounds = {
    minX: minX - pad,
    maxX: maxX + pad,
    minZ: minZ - pad,
    maxZ: maxZ + pad,
  }

  const walkS = Math.max(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ, refRoomS)

  return {
    slots,
    bounds,
    refRoomS,
    walkCx: (bounds.minX + bounds.maxX) / 2,
    walkCz: (bounds.minZ + bounds.maxZ) / 2,
    walkS,
  }
}

/** World X/Z for a room slot (building-map-normalized local coords → world). */
export function slotWorldPos(
  layout: WorldLayout,
  room: Room,
  roomIndex: number,
): WorldRoomSlot {
  const found = layout.slots.find((s) => s.room.id === room.id)
  if (found) return found

  const rect = room.buildingRect ?? autoTileRect(roomIndex)
  const ground = layout.slots
  const minRectX = ground.length ? Math.min(...ground.map((s) => s.rect.x)) : 0
  const minRectY = ground.length ? Math.min(...ground.map((s) => s.rect.y)) : 0
  const worldPerNorm = worldScalePerNorm(layout.refRoomS)
  return makeSlot(
    room,
    roomIndex,
    rect,
    minRectX,
    minRectY,
    worldPerNorm,
    (room.floor ?? 0) * layout.refRoomS * 0.32,
  )
}

type WorldEdge = {
  roomId: string
  seg: number
  ax: number
  az: number
  bx: number
  bz: number
}


function pointToSegmentDist(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number {
  const dx = bx - ax
  const dz = bz - az
  const len2 = dx * dx + dz * dz
  if (len2 < 1e-8) return Math.hypot(px - ax, pz - az)
  const t = Math.min(1, Math.max(0, ((px - ax) * dx + (pz - az) * dz) / len2))
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t))
}

function projectOnEdge(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number {
  const dx = bx - ax
  const dz = bz - az
  const len2 = dx * dx + dz * dz
  if (len2 < 1e-8) return 0
  return ((px - ax) * dx + (pz - az) * dz) / len2
}

/** Collinear, opposite-facing edges with meaningful overlap (handles slightly gapped rects). */
function edgeOverlapScore(a: WorldEdge, b: WorldEdge, tol: number): number {
  const dax = a.bx - a.ax
  const daz = a.bz - a.az
  const dbx = b.bx - b.ax
  const dbz = b.bz - b.az
  const lenA = Math.hypot(dax, daz)
  const lenB = Math.hypot(dbx, dbz)
  if (lenA < 1e-6 || lenB < 1e-6) return 0

  const dot = (dax * dbx + daz * dbz) / (lenA * lenB)
  if (dot > -0.82) return 0

  if (
    pointToSegmentDist(a.ax, a.az, b.ax, b.az, b.bx, b.bz) > tol ||
    pointToSegmentDist(a.bx, a.bz, b.ax, b.az, b.bx, b.bz) > tol
  ) {
    return 0
  }

  const t0 = projectOnEdge(b.bx, b.bz, a.ax, a.az, a.bx, a.bz)
  const t1 = projectOnEdge(b.ax, b.az, a.ax, a.az, a.bx, a.bz)
  const lo = Math.max(0, Math.min(t0, t1))
  const hi = Math.min(1, Math.max(t0, t1))
  return Math.max(0, (hi - lo) * lenA)
}

function edgesShareBoundary(a: WorldEdge, b: WorldEdge, tol: number): boolean {
  return edgeOverlapScore(a, b, tol) > tol * 0.35
}

/**
 * Pass-through map for API compatibility — duplicate mirror doors are no longer synthesized.
 */
export function expandInterRoomDoors(
  slots: WorldRoomSlot[],
  fixturesByRoom: Map<string, Fixture[]>,
): Map<string, Fixture[]> {
  const out = new Map<string, Fixture[]>()
  for (const s of slots) out.set(s.room.id, [...(fixturesByRoom.get(s.room.id) ?? [])])
  return out
}

function doorDistTolerance(f: Fixture, rw: number, rd: number): number {
  return Math.max(f.w * rw, f.h * rd) * (f.linkRoomId ? 1.15 : 0.75)
}

function segmentHasDoor(
  slot: WorldRoomSlot,
  seg: number,
  doors: Fixture[],
): boolean {
  const a = slot.localOutline[seg]
  const b = slot.localOutline[(seg + 1) % slot.localOutline.length]
  if (!a || !b) return false
  const rw = slot.layout.layoutW
  const rd = slot.layout.layoutH
  const ax = a.x
  const az = a.y
  const bx = b.x
  const bz = b.y
  const segLen = Math.hypot(bx - ax, bz - az)
  if (segLen < 1e-6) return false
  for (const f of doors) {
    if (f.kind !== 'door') continue
    const cx = f.x * rw
    const cz = f.y * rd
    const t = ((cx - ax) * (bx - ax) + (cz - az) * (bz - az)) / (segLen * segLen)
    if (t < -0.08 || t > 1.08) continue
    const px = ax + t * (bx - ax)
    const pz = az + t * (bz - az)
    const dist = Math.hypot(cx - px, cz - pz)
    if (dist <= doorDistTolerance(f, rw, rd)) return true
  }
  return false
}

function linkedPortalOwner(
  roomId1: string,
  roomId2: string,
  doors1: Fixture[],
  doors2: Fixture[],
): string | null {
  const d1 = doors1.find((d) => d.kind === 'door' && d.linkRoomId === roomId2)
  const d2 = doors2.find((d) => d.kind === 'door' && d.linkRoomId === roomId1)
  if (d1 && !d2) return roomId1
  if (d2 && !d1) return roomId2
  if (d1 && d2) return roomId1 < roomId2 ? roomId1 : roomId2
  return null
}

/** Map a building-plan edge to a wall outline segment index. */
function outlineSegForPlanEdge(
  edge: 'left' | 'right' | 'top' | 'bottom',
  outline: Point[],
): number {
  if (outline.length === 4) {
    const map: Record<'bottom' | 'right' | 'top' | 'left', number> = {
      bottom: 0,
      right: 1,
      top: 2,
      left: 3,
    }
    return map[edge]
  }
  let best = 0
  let bestScore = Infinity
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i]!
    const b = outline[(i + 1) % outline.length]!
    const mx = (a.x + b.x) / 2
    const my = (a.y + b.y) / 2
    const score =
      edge === 'left' ? mx : edge === 'right' ? 1 - mx : edge === 'bottom' ? my : 1 - my
    if (score < bestScore) {
      bestScore = score
      best = i
    }
  }
  return best
}

/** Authoritative skip + portal segments from building-map rect adjacency. */
function applyRectAdjacentPassage(
  sa: WorldRoomSlot,
  sb: WorldRoomSlot,
  fixturesByRoom: Map<string, Fixture[]>,
  skip: Map<string, Set<number>>,
  portalSegs: Map<string, Set<number>>,
): void {
  const grouped =
    sa.room.buildingGroupId != null && sa.room.buildingGroupId === sb.room.buildingGroupId
  const planEdges =
    sharedRectEdges(sa.rect, sb.rect) ??
    (grouped ? sharedRectEdges(sa.rect, sb.rect, 0.12) : null)
  if (!planEdges) return

  const segA = outlineSegForPlanEdge(planEdges.edgeA, sa.localOutline)
  const segB = outlineSegForPlanEdge(planEdges.edgeB, sb.localOutline)

  const doorsA = (fixturesByRoom.get(sa.room.id) ?? []).filter(
    (d) => d.kind === 'door' && !d.id.startsWith('mirror-'),
  )
  const doorsB = (fixturesByRoom.get(sb.room.id) ?? []).filter(
    (d) => d.kind === 'door' && !d.id.startsWith('mirror-'),
  )

  const portalOwner = linkedPortalOwner(sa.room.id, sb.room.id, doorsA, doorsB)
  const doorOnA = doorsA.some((d) => doorOnPlanEdge(d, planEdges.edgeA))
  const doorOnB = doorsB.some((d) => doorOnPlanEdge(d, planEdges.edgeB))

  if (portalOwner || (grouped && (doorOnA || doorOnB))) {
    const ownerId =
      portalOwner ??
      (doorOnA && !doorOnB
        ? sa.room.id
        : doorOnB && !doorOnA
          ? sb.room.id
          : sa.room.id < sb.room.id
            ? sa.room.id
            : sb.room.id)
    if (ownerId === sa.room.id) {
      skip.get(sb.room.id)!.add(segB)
      portalSegs.get(sa.room.id)!.add(segA)
    } else {
      skip.get(sa.room.id)!.add(segA)
      portalSegs.get(sb.room.id)!.add(segB)
    }
    return
  }

  if (doorOnA && !doorOnB) {
    skip.get(sb.room.id)!.add(segB)
    portalSegs.get(sa.room.id)!.add(segA)
    return
  }
  if (doorOnB && !doorOnA) {
    skip.get(sa.room.id)!.add(segA)
    portalSegs.get(sb.room.id)!.add(segB)
    return
  }
  if (doorOnA && doorOnB) {
    const owner = sa.room.id < sb.room.id ? sa : sb
    if (owner.room.id === sa.room.id) {
      skip.get(sb.room.id)!.add(segB)
      portalSegs.get(sa.room.id)!.add(segA)
    } else {
      skip.get(sa.room.id)!.add(segA)
      portalSegs.get(sb.room.id)!.add(segB)
    }
    return
  }

  if (grouped) {
    if (sa.room.id < sb.room.id) skip.get(sb.room.id)!.add(segB)
    else skip.get(sa.room.id)!.add(segA)
  }
}

/**
 * Shared-wall plan from building-map rects (primary) + world-edge overlap (fallback).
 */
export function computeRoomWallPassages(
  slots: WorldRoomSlot[],
  fixturesByRoom: Map<string, Fixture[]>,
): { skip: Map<string, Set<number>>; portalSegments: Map<string, Set<number>> } {
  const skip = new Map<string, Set<number>>()
  const portalSegments = new Map<string, Set<number>>()
  for (const s of slots) {
    skip.set(s.room.id, new Set())
    portalSegments.set(s.room.id, new Set())
  }

  for (let i = 0; i < slots.length; i++) {
    for (let j = i + 1; j < slots.length; j++) {
      applyRectAdjacentPassage(slots[i]!, slots[j]!, fixturesByRoom, skip, portalSegments)
    }
  }

  const tol = Math.max(...slots.map((s) => s.rw), 1) * 0.022
  const edges: WorldEdge[] = []
  for (const slot of slots) {
    const { localOutline, room, layout } = slot
    const ox = layout.originX
    const oz = layout.originZ
    for (let i = 0; i < localOutline.length; i++) {
      const a = localOutline[i]!
      const b = localOutline[(i + 1) % localOutline.length]!
      edges.push({
        roomId: room.id,
        seg: i,
        ax: ox + a.x,
        az: oz + a.y,
        bx: ox + b.x,
        bz: oz + b.y,
      })
    }
  }

  for (let i = 0; i < edges.length; i++) {
    for (let j = i + 1; j < edges.length; j++) {
      const e1 = edges[i]!
      const e2 = edges[j]!
      if (e1.roomId === e2.roomId) continue
      if (!edgesShareBoundary(e1, e2, tol)) continue
      if (skip.get(e2.roomId)!.has(e2.seg) || skip.get(e1.roomId)!.has(e1.seg)) continue
      applySharedWallSkip(slots, fixturesByRoom, skip, e1, e2)
    }
  }

  return { skip, portalSegments }
}

export function computeSharedWallSkips(
  slots: WorldRoomSlot[],
  fixturesByRoom: Map<string, Fixture[]>,
): Map<string, Set<number>> {
  return computeRoomWallPassages(slots, fixturesByRoom).skip
}

/** Segments that must cut a linked portal door — never fill with solid wall. */
export function computePortalDoorSegments(
  slots: WorldRoomSlot[],
  fixturesByRoom: Map<string, Fixture[]>,
): Map<string, Set<number>> {
  return computeRoomWallPassages(slots, fixturesByRoom).portalSegments
}

/**
 * One door per shared wall in 3D — drop duplicate doorway fixtures on the
 * neighbor side before wall mesh generation (matches dedupeSharedWallDoors).
 */
export function filterWorldDoorFixtures(
  slots: WorldRoomSlot[],
  fixturesByRoom: Map<string, Fixture[]>,
): Map<string, Fixture[]> {
  const out = new Map<string, Fixture[]>()
  for (const slot of slots) {
    out.set(
      slot.room.id,
      (fixturesByRoom.get(slot.room.id) ?? []).filter(
        (f) => f.kind === 'door' && !f.id.startsWith('mirror-'),
      ),
    )
  }
  if (slots.length < 2) return out

  for (let i = 0; i < slots.length; i++) {
    for (let j = i + 1; j < slots.length; j++) {
      const sa = slots[i]!
      const sb = slots[j]!
      const planEdges = sharedRectEdges(sa.rect, sb.rect)
      if (!planEdges) continue
      const segA = outlineSegForPlanEdge(planEdges.edgeA, sa.localOutline)
      const segB = outlineSegForPlanEdge(planEdges.edgeB, sb.localOutline)

      const doorsA = (out.get(sa.room.id) ?? []).filter((d) =>
        segmentHasDoor(sa, segA, [d]),
      )
      const doorsB = (out.get(sb.room.id) ?? []).filter((d) =>
        segmentHasDoor(sb, segB, [d]),
      )
      if (doorsA.length === 0 || doorsB.length === 0) continue

      const linkA = doorsA.some((d) => d.linkRoomId === sb.room.id)
      const linkB = doorsB.some((d) => d.linkRoomId === sa.room.id)
      const keepA =
        linkA && !linkB ? true : linkB && !linkA ? false : sa.room.id < sb.room.id

      const dropSlot = keepA ? sb : sa
      const dropSeg = keepA ? segB : segA
      const dropRoomId = dropSlot.room.id
      out.set(
        dropRoomId,
        (out.get(dropRoomId) ?? []).filter((d) => !segmentHasDoor(dropSlot, dropSeg, [d])),
      )
    }
  }

  return out
}

function applySharedWallSkip(
  slots: WorldRoomSlot[],
  fixturesByRoom: Map<string, Fixture[]>,
  skip: Map<string, Set<number>>,
  e1: WorldEdge,
  e2: WorldEdge,
): void {
  const slot1 = slots.find((s) => s.room.id === e1.roomId)!
  const slot2 = slots.find((s) => s.room.id === e2.roomId)!
  const doors1 = (fixturesByRoom.get(e1.roomId) ?? []).filter((d) => !d.id.startsWith('mirror-'))
  const doors2 = (fixturesByRoom.get(e2.roomId) ?? []).filter((d) => !d.id.startsWith('mirror-'))
  const doorOn1 = segmentHasDoor(slot1, e1.seg, doors1)
  const doorOn2 = segmentHasDoor(slot2, e2.seg, doors2)

  const portalOwner = linkedPortalOwner(e1.roomId, e2.roomId, doors1, doors2)
  if (portalOwner) {
    if (portalOwner === e1.roomId) skip.get(e2.roomId)!.add(e2.seg)
    else skip.get(e1.roomId)!.add(e1.seg)
    return
  }

  if (doorOn1 && !doorOn2) {
    skip.get(e2.roomId)!.add(e2.seg)
    return
  }
  if (doorOn2 && !doorOn1) {
    skip.get(e1.roomId)!.add(e1.seg)
    return
  }
  if (doorOn1 && doorOn2) {
    const owner = e1.roomId < e2.roomId ? e1 : e2
    if (owner.roomId === e1.roomId) skip.get(e2.roomId)!.add(e2.seg)
    else skip.get(e1.roomId)!.add(e1.seg)
    return
  }

  /** One room builds the solid shared wall; the other skips (no gap). */
  if (e1.roomId < e2.roomId) skip.get(e2.roomId)!.add(e2.seg)
  else skip.get(e1.roomId)!.add(e1.seg)
}

export function snapLinkedPortalDoors(
  slot: WorldRoomSlot,
  slots: WorldRoomSlot[],
  doors: Fixture[],
): Fixture[] {
  return doors.map((door) => {
    if (door.kind !== 'door' || !door.linkRoomId) return door
    const neighbor = slots.find((s) => s.room.id === door.linkRoomId)
    if (!neighbor) return door
    const planEdges = sharedRectEdges(slot.rect, neighbor.rect)
    if (!planEdges) return door
    const seg = outlineSegForPlanEdge(planEdges.edgeA, slot.localOutline)
    const a = slot.localOutline[seg]!
    const b = slot.localOutline[(seg + 1) % slot.localOutline.length]!
    const rw = slot.layout.layoutW
    const rd = slot.layout.layoutH
    if (rw < 1e-6 || rd < 1e-6) return door
    return {
      ...door,
      x: (a.x + b.x) / 2 / rw,
      y: (a.y + b.y) / 2 / rd,
    }
  })
}

export function slotWorldOutline(slot: WorldRoomSlot): { x: number; y: number }[] {
  return slot.localOutline.map((p) => ({
    x: p.x + slot.layout.originX,
    y: p.y + slot.layout.originZ,
  }))
}

export function safeSpawnInSlot(
  slot: WorldRoomSlot,
  colliders: Collider2D[],
  playerRadius: number,
): { x: number; z: number } {
  const outline = slotWorldOutline(slot)
  const pad = Math.max(slot.rw, slot.rd) * 0.04
  const bounds = {
    minX: Math.min(...outline.map((p) => p.x)) + pad,
    maxX: Math.max(...outline.map((p) => p.x)) - pad,
    minZ: Math.min(...outline.map((p) => p.y)) + pad,
    maxZ: Math.max(...outline.map((p) => p.y)) - pad,
  }
  return findSafeSpawn2D(outline, bounds, colliders, playerRadius)
}

export function spawnAtRoomCenterWorld(
  room: Room,
  rooms: Room[],
  mapW: number,
  mapH: number,
): { x: number; z: number } {
  const layout = layoutBuildingWorld(rooms, mapW, mapH)
  const idx = rooms.findIndex((r) => r.id === room.id)
  const slot = slotWorldPos(layout, room, Math.max(0, idx))
  const outline = slotWorldOutline(slot)
  const x = outline.reduce((s, p) => s + p.x, 0) / outline.length
  const z = outline.reduce((s, p) => s + p.y, 0) / outline.length
  return { x, z }
}

/** Map stored garden coords (0–1 on building map) to world lawn position. */
export function gardenNormToWorld(
  x: number,
  y: number,
  bounds: WorldLayout['bounds'],
): { x: number; z: number } {
  return {
    x: bounds.minX + x * (bounds.maxX - bounds.minX),
    z: bounds.minZ + y * (bounds.maxZ - bounds.minZ),
  }
}

/** Inverse: world hit → stored garden norm. */
export function worldToGardenNorm(
  x: number,
  z: number,
  bounds: WorldLayout['bounds'],
): { x: number; y: number } {
  const w = bounds.maxX - bounds.minX
  const h = bounds.maxZ - bounds.minZ
  return {
    x: w > 1e-6 ? (x - bounds.minX) / w : 0.5,
    y: h > 1e-6 ? (z - bounds.minZ) / h : 0.5,
  }
}

export function pointInsideSlot(x: number, z: number, slot: WorldRoomSlot): boolean {
  return x >= slot.rx && x <= slot.rx + slot.rw && z >= slot.rz && z <= slot.rz + slot.rd
}
