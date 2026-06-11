import { db } from '@/db/database'
import { uuid } from '@/lib/ids'
import { now } from '@/lib/format'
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
