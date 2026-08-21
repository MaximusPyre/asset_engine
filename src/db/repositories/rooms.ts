import { db } from '@/db/database'
import { uuid } from '@/lib/ids'
import { now } from '@/lib/format'
import { alignBuildingGroupRects } from '@/features/buildings/layout'
import {
  clearGroupedDoorLinks,
  dedupeSharedWallDoors,
  syncBuildingDoorLinks,
} from '@/features/buildings/sharedWallDoors'
import type { CreateRoomInput, Id, Rect, Room } from '@/types'

export const roomsRepo = {
  list(): Promise<Room[]> {
    return db.rooms.orderBy('name').toArray()
  },

  get(id: Id): Promise<Room | undefined> {
    return db.rooms.get(id)
  },

  listByBuilding(buildingId: Id): Promise<Room[]> {
    return db.rooms.where('buildingId').equals(buildingId).toArray()
  },

  /** Attach a room to a building, auto-placing it if it has no rect yet. */
  async assignBuilding(id: Id, buildingId: Id, rect: Rect): Promise<void> {
    await db.rooms.update(id, { buildingId, buildingRect: rect, updatedAt: now() })
  },

  async detachBuilding(id: Id): Promise<void> {
    await db.rooms.update(id, {
      buildingId: undefined,
      buildingRect: undefined,
      updatedAt: now(),
    })
  },

  async setBuildingRect(id: Id, rect: Rect): Promise<void> {
    await db.rooms.update(id, { buildingRect: rect, updatedAt: now() })
  },

  async setBuildingRects(updates: { id: Id; rect: Rect }[]): Promise<void> {
    const ts = now()
    await db.transaction('rw', db.rooms, async () => {
      await Promise.all(
        updates.map(({ id, rect }) => db.rooms.update(id, { buildingRect: rect, updatedAt: ts })),
      )
    })
  },

  /** Assign the same group id so rooms move together on the building map. */
  async linkBuildingGroup(roomIds: Id[]): Promise<Id> {
    if (roomIds.length < 2) throw new Error('Need at least two rooms to link')
    const groupId = uuid()
    const ts = now()
    const all = await db.rooms.toArray()
    const members = all.filter((r) => roomIds.includes(r.id))
    const rectUpdates = alignBuildingGroupRects(members)
    await db.transaction('rw', db.rooms, async () => {
      await Promise.all(
        roomIds.map((id) => {
          const rect = rectUpdates.get(id)
          return db.rooms.update(id, {
            buildingGroupId: groupId,
            ...(rect ? { buildingRect: rect } : {}),
            updatedAt: ts,
          })
        }),
      )
    })
    const aligned = members.map((m) => ({
      ...m,
      buildingRect: rectUpdates.get(m.id) ?? m.buildingRect,
      buildingGroupId: groupId,
    }))
    await dedupeSharedWallDoors(aligned)
    await syncBuildingDoorLinks(aligned)
    return groupId
  },

  async unlinkBuildingGroup(roomId: Id): Promise<void> {
    const room = await db.rooms.get(roomId)
    if (!room?.buildingGroupId) return
    const groupId = room.buildingGroupId
    const peers = (await db.rooms.toArray()).filter((r) => r.buildingGroupId === groupId)
    await clearGroupedDoorLinks(peers)
    const ts = now()
    await db.transaction('rw', db.rooms, async () => {
      await Promise.all(
        peers.map((r) => db.rooms.update(r.id, { buildingGroupId: undefined, updatedAt: ts })),
      )
    })
  },

  async create(input: CreateRoomInput): Promise<Room> {
    const timestamp = now()
    const room: Room = {
      ...input,
      id: uuid(),
      createdAt: timestamp,
      updatedAt: timestamp,
    }
    await db.rooms.add(room)
    return room
  },

  async update(id: Id, changes: Partial<CreateRoomInput>): Promise<void> {
    await db.rooms.update(id, { ...changes, updatedAt: now() })
  },

  /** Delete a room, its fixtures, and unassign any containers that lived in it. */
  async remove(id: Id): Promise<void> {
    await db.transaction('rw', db.rooms, db.boxes, db.fixtures, async () => {
      const containers = await db.boxes.where('roomId').equals(id).toArray()
      await Promise.all(
        containers.map((container) =>
          db.boxes.update(container.id, {
            roomId: undefined,
            x: undefined,
            y: undefined,
            // Also detach the polymorphic parent if it pointed at this room.
            ...(container.parentType === 'room' && container.parentId === id
              ? { parentType: undefined, parentId: undefined }
              : {}),
            updatedAt: now(),
          }),
        ),
      )
      await db.fixtures.where('roomId').equals(id).delete()
      await db.rooms.delete(id)
    })
  },
}
