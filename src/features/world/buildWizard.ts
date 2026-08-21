import { worldPlaceholdersRepo } from '@/db/repositories/worldPlaceholders'
import { defaultPromptForKind } from '@/features/world/placeholderPrompts'
import type { Building, Fixture, FixtureKind, Room, Structure, WorldPlaceholder } from '@/types'
import type { PlaceholderKind } from '@/types'

const OPENING_KINDS: Record<string, PlaceholderKind> = {
  door: 'door-frame',
  window: 'window-frame',
  stairs: 'stairs',
}

/** Ensure default habitat shell + build-kit placeholders exist for a building. */
export async function ensureDefaultWorldPlaceholders(buildingId: string): Promise<void> {
  const existing = await worldPlaceholdersRepo.listByBuilding(buildingId)
  if (existing.some((p) => p.kind === 'habitat-shell')) return

  await worldPlaceholdersRepo.create({
    buildingId,
    kind: 'habitat-shell',
    x: 0,
    y: 0,
    z: 0,
    rotation: 0,
    scale: 2.5,
    meshyPrompt: defaultPromptForKind('habitat-shell'),
    status: 'empty',
  })

  for (const [id, prompt] of [
    ['U03', 'massive ringworld segment horizon arc, distant scale, low detail silhouette'],
    ['U05', 'dormant moon sphere with crater detail, gray, distant backdrop scale'],
  ] as const) {
    await worldPlaceholdersRepo.create({
      buildingId,
      kind: 'exterior-prop',
      x: (Math.random() - 0.5) * 80,
      y: 20 + Math.random() * 40,
      z: -120 - Math.random() * 80,
      rotation: Math.random() * Math.PI * 2,
      meshyPrompt: prompt,
      status: 'empty',
    })
    void id
  }
}

/** Sync floor slabs, wall segments, fixture skins, and structure footprints from 2D data. */
export async function syncBuildPlaceholders(input: {
  building: Building
  rooms: Room[]
  fixtures: Fixture[]
  structures: Structure[]
  refRoomS: number
}): Promise<number> {
  const { building, rooms, fixtures, structures, refRoomS } = input
  const buildingId = building.id
  const existing = await worldPlaceholdersRepo.listByBuilding(buildingId)
  const key = (kind: string, roomId?: string, fixtureId?: string) =>
    `${kind}:${roomId ?? ''}:${fixtureId ?? ''}`
  const have = new Set(
    existing.map((p) => key(p.kind, p.roomId, p.fixtureKind)),
  )

  let added = 0
  const add = async (row: Omit<WorldPlaceholder, 'id' | 'createdAt' | 'updatedAt'>) => {
    const k = key(row.kind, row.roomId, row.fixtureKind)
    if (have.has(k)) return
    have.add(k)
    await worldPlaceholdersRepo.create(row)
    added++
  }

  for (const room of rooms) {
    if (!room.buildingId) continue
    const floorY = (room.floor ?? 0) * refRoomS * 0.32
    const rect = room.buildingRect
    if (!rect) continue
    const cx = rect.x * refRoomS + (rect.w * refRoomS) / 2
    const cz = rect.y * refRoomS + (rect.h * refRoomS) / 2

    await add({
      buildingId,
      roomId: room.id,
      kind: 'floor-slab',
      x: cx,
      y: floorY,
      z: cz,
      rotation: 0,
      meshyPrompt: defaultPromptForKind('floor-slab'),
      status: 'empty',
    })

    const wallCount = 4
    for (let i = 0; i < wallCount; i++) {
      const angle = (i / wallCount) * Math.PI * 2
      await add({
        buildingId,
        roomId: room.id,
        kind: i % 2 === 0 ? 'wall-segment' : 'wall-corner',
        x: cx + Math.cos(angle) * rect.w * refRoomS * 0.4,
        y: floorY + refRoomS * 0.08,
        z: cz + Math.sin(angle) * rect.h * refRoomS * 0.4,
        rotation: angle,
        meshyPrompt: defaultPromptForKind(i % 2 === 0 ? 'wall-segment' : 'wall-corner'),
        status: 'empty',
      })
    }
  }

  for (const f of fixtures) {
    if (f.model3d) continue
    const room = rooms.find((r) => r.id === f.roomId)
    if (!room?.buildingRect) continue
    const opening = OPENING_KINDS[f.kind]
    const kind: PlaceholderKind = opening ?? 'fixture-skin'
    await add({
      buildingId,
      roomId: f.roomId,
      kind,
      fixtureKind: f.kind as FixtureKind,
      x: room.buildingRect.x * refRoomS + f.x * room.buildingRect.w * refRoomS,
      y: (room.floor ?? 0) * refRoomS * 0.32,
      z: room.buildingRect.y * refRoomS + f.y * room.buildingRect.h * refRoomS,
      rotation: (-f.rotation * Math.PI) / 180,
      meshyPrompt: defaultPromptForKind(kind, f.kind),
      status: 'empty',
    })
  }

  const main = structures.find((s) => s.isMain) ?? structures[0]
  if (main) {
    await add({
      buildingId,
      kind: 'structure-footprint',
      x: main.rect.x * refRoomS + (main.rect.w * refRoomS) / 2,
      y: 0,
      z: main.rect.y * refRoomS + (main.rect.h * refRoomS) / 2,
      rotation: 0,
      scale: 1.2,
      meshyPrompt: defaultPromptForKind('structure-footprint'),
      status: 'empty',
    })
  }

  return added
}
