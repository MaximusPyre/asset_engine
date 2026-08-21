import { db } from '@/db/database'
import { uuid } from '@/lib/ids'
import { now } from '@/lib/format'
import type { CreateDigitalFileInput, DigitalFile, Id } from '@/types'

export const digitalFilesRepo = {
  list(): Promise<DigitalFile[]> {
    return db.digitalFiles.orderBy('name').toArray()
  },

  get(id: Id): Promise<DigitalFile | undefined> {
    return db.digitalFiles.get(id)
  },

  listByFolder(folderId: Id | undefined): Promise<DigitalFile[]> {
    if (folderId) return db.digitalFiles.where('folderId').equals(folderId).sortBy('name')
    return db.digitalFiles.filter((f) => !f.folderId).sortBy('name')
  },

  async create(input: CreateDigitalFileInput): Promise<DigitalFile> {
    const ts = now()
    const file: DigitalFile = { ...input, id: uuid(), createdAt: ts, updatedAt: ts }
    await db.digitalFiles.add(file)
    return file
  },

  async update(id: Id, changes: Partial<CreateDigitalFileInput>): Promise<void> {
    await db.digitalFiles.update(id, { ...changes, updatedAt: now() })
  },

  async remove(id: Id): Promise<void> {
    await db.digitalFiles.delete(id)
  },
}
