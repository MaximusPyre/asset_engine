import { db } from '@/db/database'
import { uuid } from '@/lib/ids'
import type { PlaceholderKind, WorldAsset, WorldPlaceholder } from '@/types'

export const worldPlaceholdersRepo = {
  listByBuilding(buildingId: string) {
    return db.worldPlaceholders.where('buildingId').equals(buildingId).toArray()
  },

  get(id: string) {
    return db.worldPlaceholders.get(id)
  },

  async create(
    input: Omit<WorldPlaceholder, 'id' | 'createdAt' | 'updatedAt'>,
  ): Promise<WorldPlaceholder> {
    const now = new Date().toISOString()
    const row: WorldPlaceholder = { ...input, id: uuid(), createdAt: now, updatedAt: now }
    await db.worldPlaceholders.add(row)
    return row
  },

  async update(id: string, patch: Partial<WorldPlaceholder>) {
    await db.worldPlaceholders.update(id, { ...patch, updatedAt: new Date().toISOString() })
  },

  async remove(id: string) {
    await db.worldPlaceholders.delete(id)
  },
}

export const worldAssetsRepo = {
  listByBuilding(buildingId: string) {
    return db.worldAssets.where('buildingId').equals(buildingId).toArray()
  },

  get(id: string) {
    return db.worldAssets.get(id)
  },

  async upsert(input: Omit<WorldAsset, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }) {
    const now = new Date().toISOString()
    const id = input.id ?? uuid()
    const existing = await db.worldAssets.get(id)
    const row: WorldAsset = {
      id,
      buildingId: input.buildingId,
      kind: input.kind,
      prompt: input.prompt,
      model3d: input.model3d,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    }
    await db.worldAssets.put(row)
    return row
  },
}

export type { PlaceholderKind }
