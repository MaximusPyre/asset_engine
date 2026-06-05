import { db } from '@/db/database'
import { generateBoxCode, uuid } from '@/lib/ids'
import { now } from '@/lib/format'
import type { Box, CreateBoxInput, Id } from '@/types'

async function uniqueCode(): Promise<string> {
  // Retry on the rare chance of a collision.
  for (let attempt = 0; attempt < 10; attempt++) {
    const code = generateBoxCode()
    const existing = await db.boxes.where('code').equals(code).count()
    if (existing === 0) return code
  }
  return generateBoxCode(6)
}

export const boxesRepo = {
  list(): Promise<Box[]> {
    return db.boxes.orderBy('createdAt').reverse().toArray()
  },

  get(id: Id): Promise<Box | undefined> {
    return db.boxes.get(id)
  },

  getByCode(code: string): Promise<Box | undefined> {
    return db.boxes.where('code').equals(code).first()
  },

  listByRoom(roomId: Id): Promise<Box[]> {
    return db.boxes.where('roomId').equals(roomId).toArray()
  },

  async create(input: CreateBoxInput): Promise<Box> {
    const timestamp = now()
    const box: Box = {
      ...input,
      id: uuid(),
      code: input.code ?? (await uniqueCode()),
      createdAt: timestamp,
      updatedAt: timestamp,
    }
    await db.boxes.add(box)
    return box
  },

  async update(id: Id, changes: Partial<Omit<Box, 'id' | 'createdAt'>>): Promise<void> {
    await db.boxes.update(id, { ...changes, updatedAt: now() })
  },

  /** Persist a box position on its room map (normalised 0-1 coordinates). */
  async setPosition(id: Id, x: number, y: number): Promise<void> {
    await db.boxes.update(id, { x, y, updatedAt: now() })
  },

  async remove(id: Id): Promise<void> {
    await db.transaction('rw', db.boxes, db.items, async () => {
      await db.items.where('boxId').equals(id).delete()
      await db.boxes.delete(id)
    })
  },
}
