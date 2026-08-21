import { db } from '@/db/database'
import { uuid } from '@/lib/ids'
import { now } from '@/lib/format'
import type { CreateDigitalFolderInput, DigitalFolder, Id } from '@/types'

export const digitalFoldersRepo = {
  list(): Promise<DigitalFolder[]> {
    return db.digitalFolders.orderBy('name').toArray()
  },

  get(id: Id): Promise<DigitalFolder | undefined> {
    return db.digitalFolders.get(id)
  },

  listByParent(parentId: Id | undefined): Promise<DigitalFolder[]> {
    if (parentId) return db.digitalFolders.where('parentId').equals(parentId).sortBy('name')
    return db.digitalFolders.filter((f) => !f.parentId).sortBy('name')
  },

  async create(input: CreateDigitalFolderInput): Promise<DigitalFolder> {
    const ts = now()
    const folder: DigitalFolder = { ...input, id: uuid(), createdAt: ts, updatedAt: ts }
    await db.digitalFolders.add(folder)
    return folder
  },

  async update(id: Id, changes: Partial<CreateDigitalFolderInput>): Promise<void> {
    await db.digitalFolders.update(id, { ...changes, updatedAt: now() })
  },

  async remove(id: Id): Promise<void> {
    await db.transaction('rw', db.digitalFolders, db.digitalFiles, async () => {
      const childFolders = await db.digitalFolders.where('parentId').equals(id).toArray()
      for (const c of childFolders) await digitalFoldersRepo.remove(c.id)
      const files = await db.digitalFiles.where('folderId').equals(id).toArray()
      await Promise.all(files.map((f) => db.digitalFiles.delete(f.id)))
      await db.digitalFolders.delete(id)
    })
  },
}
