import { db } from '@/db/database'
import { now } from '@/lib/format'
import type { Fixture, Rect, Room } from '@/types'

const EDGE_EPS = 0.04

function rectsShareVerticalEdge(a: Rect, b: Rect, eps = EDGE_EPS): 'a-left-of-b' | 'b-left-of-a' | null {
  if (Math.abs(a.x + a.w - b.x) < eps) return 'a-left-of-b'
  if (Math.abs(b.x + b.w - a.x) < eps) return 'b-left-of-a'
  return null
}

function rectsShareHorizontalEdge(a: Rect, b: Rect, eps = EDGE_EPS): 'a-above-b' | 'b-above-a' | null {
  if (Math.abs(a.y + a.h - b.y) < eps) return 'a-above-b'
  if (Math.abs(b.y + b.h - a.y) < eps) return 'b-above-a'
  return null
}

function doorOnRoomEdge(door: Fixture, edge: 'left' | 'right' | 'top' | 'bottom'): boolean {
  const cx = door.x + door.w / 2
  const cy = door.y + door.h / 2
  switch (edge) {
    case 'left':
      return cx < 0.22
    case 'right':
      return cx > 0.78
    case 'top':
      return cy < 0.22
    case 'bottom':
      return cy > 0.78
  }
}

function sharedEdges(a: Rect, b: Rect, eps = EDGE_EPS): { edgeA: 'left' | 'right' | 'top' | 'bottom'; edgeB: 'left' | 'right' | 'top' | 'bottom' } | null {
  const v = rectsShareVerticalEdge(a, b, eps)
  if (v === 'a-left-of-b') return { edgeA: 'right', edgeB: 'left' }
  if (v === 'b-left-of-a') return { edgeA: 'left', edgeB: 'right' }
  const h = rectsShareHorizontalEdge(a, b, eps)
  if (h === 'a-above-b') return { edgeA: 'bottom', edgeB: 'top' }
  if (h === 'b-above-a') return { edgeA: 'top', edgeB: 'bottom' }
  return null
}

function pickDoorOwner(a: Room, b: Room, doorsA: Fixture[], doorsB: Fixture[]): Room {
  if (doorsA.length && !doorsB.length) return a
  if (doorsB.length && !doorsA.length) return b
  return a.id < b.id ? a : b
}

/** Building-plan adjacency between room rects (same logic as auto door linking). */
export function sharedRectEdges(
  a: Rect,
  b: Rect,
  eps = EDGE_EPS,
): { edgeA: 'left' | 'right' | 'top' | 'bottom'; edgeB: 'left' | 'right' | 'top' | 'bottom' } | null {
  return sharedEdges(a, b, eps)
}

export function doorOnPlanEdge(
  door: Fixture,
  edge: 'left' | 'right' | 'top' | 'bottom',
): boolean {
  return doorOnRoomEdge(door, edge)
}

export { pickDoorOwner }

function roomDoors(allFixtures: Fixture[], roomId: string): Fixture[] {
  return allFixtures.filter(
    (f) => f.roomId === roomId && f.kind === 'door' && !f.id.startsWith('mirror-'),
  )
}

/**
 * When rooms are linked on the building map, drop duplicate doorway fixtures on the
 * shared wall — one room keeps the door, the neighbor gets a solid shared wall in 3D.
 */
export async function dedupeSharedWallDoors(rooms: Room[]): Promise<number> {
  const withRects = rooms.filter((r) => r.buildingRect)
  if (withRects.length < 2) return 0

  const allFixtures = await db.fixtures.toArray()
  const toRemove: string[] = []

  for (let i = 0; i < withRects.length; i++) {
    for (let j = i + 1; j < withRects.length; j++) {
      const a = withRects[i]!
      const b = withRects[j]!
      if (a.buildingGroupId !== b.buildingGroupId) continue
      const edges = sharedEdges(a.buildingRect!, b.buildingRect!)
      if (!edges) continue

      const doorsA = roomDoors(allFixtures, a.id).filter((d) => doorOnRoomEdge(d, edges.edgeA))
      const doorsB = roomDoors(allFixtures, b.id).filter((d) => doorOnRoomEdge(d, edges.edgeB))
      if (doorsA.length === 0 && doorsB.length === 0) continue

      const owner = pickDoorOwner(a, b, doorsA, doorsB)
      const loserDoors = owner.id === a.id ? doorsB : doorsA
      for (const d of loserDoors) {
        if (!toRemove.includes(d.id)) toRemove.push(d.id)
      }
    }
  }

  if (toRemove.length > 0) {
    await db.transaction('rw', db.fixtures, async () => {
      await Promise.all(toRemove.map((id) => db.fixtures.delete(id)))
    })
  }
  return toRemove.length
}

/** Set/clear door linkRoomId from building-group adjacency — no manual linking. */
export async function syncBuildingDoorLinks(rooms: Room[]): Promise<number> {
  const grouped = rooms.filter((r) => r.buildingRect && r.buildingGroupId)
  const roomById = new Map(rooms.map((r) => [r.id, r]))
  const allFixtures = await db.fixtures.toArray()
  const shouldLink = new Map<string, string>()
  let updates = 0

  for (let i = 0; i < grouped.length; i++) {
    for (let j = i + 1; j < grouped.length; j++) {
      const a = grouped[i]!
      const b = grouped[j]!
      if (a.buildingGroupId !== b.buildingGroupId) continue
      const edges = sharedEdges(a.buildingRect!, b.buildingRect!)
      if (!edges) continue

      const onA = roomDoors(allFixtures, a.id).filter((d) => doorOnRoomEdge(d, edges.edgeA))
      const onB = roomDoors(allFixtures, b.id).filter((d) => doorOnRoomEdge(d, edges.edgeB))
      if (onA.length === 0 && onB.length === 0) continue

      const owner = pickDoorOwner(a, b, onA, onB)
      const primary = (owner.id === a.id ? onA : onB)[0]
      const neighborId = owner.id === a.id ? b.id : a.id
      if (primary) shouldLink.set(primary.id, neighborId)
    }
  }

  const ts = now()
  for (const f of allFixtures) {
    if (f.kind !== 'door' || f.id.startsWith('mirror-')) continue
    const room = roomById.get(f.roomId)
    const expected = shouldLink.get(f.id)

    if (expected) {
      if (f.linkRoomId !== expected) {
        await db.fixtures.update(f.id, { linkRoomId: expected, updatedAt: ts })
        updates++
      }
      continue
    }

    if (!f.linkRoomId) continue
    const target = roomById.get(f.linkRoomId)
    const stillValid =
      room?.buildingGroupId &&
      target?.buildingGroupId === room.buildingGroupId &&
      room.buildingRect &&
      target.buildingRect &&
      sharedEdges(room.buildingRect, target.buildingRect) != null

    if (!stillValid) {
      await db.fixtures.update(f.id, { linkRoomId: undefined, updatedAt: ts })
      updates++
    }
  }

  return updates
}

/** Dedupe + sync every linked group in a building (call before building-world walk). */
export async function syncBuildingDoorLinksForBuilding(rooms: Room[]): Promise<void> {
  const groups = new Map<string, Room[]>()
  for (const r of rooms) {
    if (!r.buildingGroupId || !r.buildingRect) continue
    const list = groups.get(r.buildingGroupId) ?? []
    list.push(r)
    groups.set(r.buildingGroupId, list)
  }

  for (const members of groups.values()) {
    if (members.length < 2) continue
    await dedupeSharedWallDoors(members)
    await syncBuildingDoorLinks(members)
  }

  const ungrouped = rooms.filter((r) => r.buildingRect && !r.buildingGroupId)
  if (ungrouped.length > 0) {
    await syncBuildingDoorLinks(ungrouped)
  }
}

/** Clear walk-through links when rooms leave a building group. */
export async function clearGroupedDoorLinks(rooms: Room[]): Promise<void> {
  const peerIds = new Set(rooms.map((r) => r.id))
  const allFixtures = await db.fixtures.toArray()
  const ts = now()
  for (const f of allFixtures) {
    if (f.kind !== 'door' || !f.linkRoomId) continue
    if (peerIds.has(f.roomId) && peerIds.has(f.linkRoomId)) {
      await db.fixtures.update(f.id, { linkRoomId: undefined, updatedAt: ts })
    }
  }
}
