import { db } from '@/db/database'
import { uuid } from '@/lib/ids'
import { now } from '@/lib/format'
import type { CreateFixtureInput, Fixture, Id } from '@/types'

export const fixturesRepo = {
  listByRoom(roomId: Id): Promise<Fixture[]> {
    return db.fixtures.where('roomId').equals(roomId).toArray()
  },

  listAll(): Promise<Fixture[]> {
    return db.fixtures.toArray()
  },

  get(id: Id): Promise<Fixture | undefined> {
    return db.fixtures.get(id)
  },

  async create(input: CreateFixtureInput): Promise<Fixture> {
    const timestamp = now()
    const fixture: Fixture = {
      ...input,
      id: uuid(),
      createdAt: timestamp,
      updatedAt: timestamp,
    }
    await db.fixtures.add(fixture)
    return fixture
  },

  async update(
    id: Id,
    changes: Partial<Omit<Fixture, 'id' | 'createdAt' | 'updatedAt'>>,
  ): Promise<void> {
    await db.fixtures.update(id, { ...changes, updatedAt: now() })
  },

  async remove(id: Id): Promise<void> {
    await db.fixtures.delete(id)
  },

  async removeByRoom(roomId: Id): Promise<void> {
    await db.fixtures.where('roomId').equals(roomId).delete()
  },
}
