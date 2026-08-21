import type { Box, Fixture, Item } from '@/types'

export interface FindTargetInfo {
  x: number
  z: number
  label: string
  hint: string
}

interface SlotMeta {
  rx: number
  rz: number
  rw: number
  rd: number
}

interface FindMaps {
  loosePos: Map<string, { x: number; z: number }>
  boxPos: Map<string, { x: number; z: number }>
  roomSlotMeta: Map<string, SlotMeta>
}

function boxWorldPos(maps: FindMaps, box: Box): { x: number; z: number } | null {
  const placed = maps.boxPos.get(box.id)
  if (placed) return placed
  if (box.x == null || box.y == null || !box.roomId) return null
  const meta = maps.roomSlotMeta.get(box.roomId)
  if (!meta) return null
  return { x: meta.rx + box.x * meta.rw, z: meta.rz + box.y * meta.rd }
}

function looseItemWorldPos(maps: FindMaps, it: Item): { x: number; z: number } | null {
  const placed = maps.loosePos.get(it.id)
  if (placed) return placed
  if (it.roomId && it.posX != null && it.posY != null) {
    const meta = maps.roomSlotMeta.get(it.roomId)
    if (meta) {
      return {
        x: meta.rx + it.posX * meta.rw,
        z: meta.rz + it.posY * meta.rd,
      }
    }
  }
  return null
}

export function resolveItemFindTarget(
  maps: FindMaps,
  item: Item,
  boxes: Box[],
  fixtures: Fixture[],
): FindTargetInfo | null {
  const loose = looseItemWorldPos(maps, item)
  if (loose) {
    const fx = item.surfaceFixtureId
      ? fixtures.find((f) => f.id === item.surfaceFixtureId)
      : undefined
    const hint =
      item.surface === 'under' && fx
        ? `under the ${fx.name}`
        : item.surface === 'on' && fx
          ? `on the ${fx.name}`
          : 'on the floor'
    return { x: loose.x, z: loose.z, label: item.name, hint }
  }

  if (!item.boxId) return null
  const box = boxes.find((b) => b.id === item.boxId)
  if (!box) return null
  const bp = boxWorldPos(maps, box)
  if (!bp) return null
  return { x: bp.x, z: bp.z, label: item.name, hint: `in ${box.label}` }
}

export function resolveBoxFindTarget(
  maps: FindMaps,
  box: Box,
): FindTargetInfo | null {
  const bp = boxWorldPos(maps, box)
  if (!bp) return null
  return { x: bp.x, z: bp.z, label: box.label, hint: `container ${box.code}` }
}

/** Turn camera yaw so walk mode faces the beacon. */
export function yawToward(fromX: number, fromZ: number, toX: number, toZ: number): number {
  const dx = toX - fromX
  const dz = toZ - fromZ
  return Math.atan2(-dx, -dz)
}
