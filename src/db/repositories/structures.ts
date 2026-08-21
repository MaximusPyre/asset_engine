import { db } from '@/db/database'
import { uuid } from '@/lib/ids'
import { now } from '@/lib/format'
import { BUILDING_CANVAS } from '@/features/buildings/layout'
import type { CreateStructureInput, Id, Structure } from '@/types'

/** Keep legacy building fields aligned with the main structure footprint. */
export async function syncMainStructureToBuilding(buildingId: Id): Promise<void> {
  const main = await db.structures
    .where('buildingId')
    .equals(buildingId)
    .filter((s) => s.isMain)
    .first()
  if (!main) return
  await db.buildings.update(buildingId, {
    mapWidth: main.mapWidth,
    mapHeight: main.mapHeight,
    shape: main.shape,
    updatedAt: now(),
  })
}

export const structuresRepo = {
  listByBuilding(buildingId: Id): Promise<Structure[]> {
    return db.structures.where('buildingId').equals(buildingId).sortBy('name')
  },

  get(id: Id): Promise<Structure | undefined> {
    return db.structures.get(id)
  },

  getMain(buildingId: Id): Promise<Structure | undefined> {
    return db.structures
      .where('buildingId')
      .equals(buildingId)
      .filter((s) => s.isMain)
      .first()
  },

  async createMain(buildingId: Id, mapWidth = BUILDING_CANVAS.width, mapHeight = BUILDING_CANVAS.height): Promise<Structure> {
    const timestamp = now()
    const structure: Structure = {
      id: uuid(),
      buildingId,
      name: 'Main structure',
      isMain: true,
      rect: { x: 0.04, y: 0.04, w: 0.92, h: 0.92 },
      mapWidth,
      mapHeight,
      createdAt: timestamp,
      updatedAt: timestamp,
    }
    await db.structures.add(structure)
    await syncMainStructureToBuilding(buildingId)
    return structure
  },

  async create(input: CreateStructureInput): Promise<Structure> {
    const timestamp = now()
    const structure: Structure = { ...input, id: uuid(), createdAt: timestamp, updatedAt: timestamp }
    await db.structures.add(structure)
    if (structure.isMain) await syncMainStructureToBuilding(structure.buildingId)
    return structure
  },

  async update(id: Id, changes: Partial<CreateStructureInput>): Promise<void> {
    const prev = await db.structures.get(id)
    await db.structures.update(id, { ...changes, updatedAt: now() })
    const buildingId = changes.buildingId ?? prev?.buildingId
    if (buildingId && (changes.isMain || prev?.isMain)) {
      await syncMainStructureToBuilding(buildingId)
    }
  },

  async setMain(id: Id): Promise<void> {
    const target = await db.structures.get(id)
    if (!target) return
    await db.transaction('rw', db.structures, async () => {
      const all = await db.structures.where('buildingId').equals(target.buildingId).toArray()
      for (const s of all) {
        await db.structures.update(s.id, {
          isMain: s.id === id,
          updatedAt: now(),
        })
      }
    })
    await syncMainStructureToBuilding(target.buildingId)
  },

  async remove(id: Id): Promise<void> {
    const s = await db.structures.get(id)
    if (!s) return
    const count = await db.structures.where('buildingId').equals(s.buildingId).count()
    if (count <= 1) throw new Error('Each location needs at least one structure.')
    if (s.isMain) throw new Error('Set another structure as main before removing this one.')
    await db.structures.delete(id)
  },
}
