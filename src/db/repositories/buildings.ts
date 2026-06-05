import { db } from '@/db/database'
import { uuid } from '@/lib/ids'
import { now } from '@/lib/format'
import type { Building, CreateBuildingInput, Id } from '@/types'

export const buildingsRepo = {
  list(): Promise<Building[]> {
    return db.buildings.orderBy('name').toArray()
  },

  get(id: Id): Promise<Building | undefined> {
    return db.buildings.get(id)
  },

  async create(input: CreateBuildingInput): Promise<Building> {
    const timestamp = now()
    const building: Building = {
      ...input,
      id: uuid(),
      createdAt: timestamp,
      updatedAt: timestamp,
    }
    await db.buildings.add(building)
    return building
  },

  async update(id: Id, changes: Partial<CreateBuildingInput>): Promise<void> {
    await db.buildings.update(id, { ...changes, updatedAt: now() })
  },

  /** Delete a building and detach its rooms (rooms themselves are kept). */
  async remove(id: Id): Promise<void> {
    await db.transaction('rw', db.buildings, db.rooms, async () => {
      const rooms = await db.rooms.where('buildingId').equals(id).toArray()
      await Promise.all(
        rooms.map((room) =>
          db.rooms.update(room.id, {
            buildingId: undefined,
            buildingRect: undefined,
            updatedAt: now(),
          }),
        ),
      )
      await db.buildings.delete(id)
    })
  },
}
