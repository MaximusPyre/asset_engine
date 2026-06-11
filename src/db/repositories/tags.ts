import { db } from '@/db/database'
import { uuid } from '@/lib/ids'
import { now } from '@/lib/format'
import type { Id, Tag, TagMaterial, TagStatus, TagTargetType } from '@/types'

export interface ClaimTagInput {
  code: string
  targetType: TagTargetType
  targetId: Id
  material?: TagMaterial
  note?: string
}

export const tagsRepo = {
  getByCode(code: string): Promise<Tag | undefined> {
    return db.tags.where('code').equals(code).first()
  },

  get(id: Id): Promise<Tag | undefined> {
    return db.tags.get(id)
  },

  /** Tags bound to a given container or item. */
  listForTarget(targetType: TagTargetType, targetId: Id): Promise<Tag[]> {
    return db.tags
      .where('targetId')
      .equals(targetId)
      .filter((t) => t.targetType === targetType)
      .toArray()
  },

  countAll(): Promise<number> {
    return db.tags.count()
  },

  /** IDs of containers that already have at least one tag. */
  async taggedContainerIds(): Promise<Set<Id>> {
    const tags = await db.tags.where('targetType').equals('container').toArray()
    return new Set(tags.map((t) => t.targetId))
  },

  /** Bind an (unclaimed) code to a container or item. */
  async claim(input: ClaimTagInput): Promise<Tag> {
    const existing = await this.getByCode(input.code)
    if (existing) {
      throw new Error('That tag is already claimed.')
    }
    const ts = now()
    const tag: Tag = {
      id: uuid(),
      code: input.code,
      targetType: input.targetType,
      targetId: input.targetId,
      material: input.material,
      note: input.note,
      status: 'active',
      claimedAt: ts,
      createdAt: ts,
      updatedAt: ts,
    }
    await db.tags.add(tag)
    return tag
  },

  async setStatus(id: Id, status: TagStatus): Promise<void> {
    await db.tags.update(id, { status, updatedAt: now() })
  },

  async setNote(id: Id, note: string | undefined): Promise<void> {
    await db.tags.update(id, { note, updatedAt: now() })
  },

  /** Move a tag to a different container or item. */
  async reassign(id: Id, targetType: TagTargetType, targetId: Id): Promise<void> {
    await db.tags.update(id, { targetType, targetId, updatedAt: now() })
  },

  async remove(id: Id): Promise<void> {
    await db.tags.delete(id)
  },
}
