import type { Building, Room } from '@/types'
import { spawnAtRoomCenterWorld } from './worldLayout'

/** Spawn point when opening the building world walk scene. */
export type WorldWalkSpawn = {
  x?: number
  z?: number
  yaw?: number
  roomId?: string
  /** Item id — light the 3D locate beacon on this item. */
  find?: string
  /** Container id — light the beacon on this box. */
  findBox?: string
}

export function spawnAtRoomCenter(
  room: Room,
  roomIndex: number,
  building: Building,
  allRooms: Room[],
): Required<Pick<WorldWalkSpawn, 'x' | 'z'>> & WorldWalkSpawn {
  void roomIndex
  const p = spawnAtRoomCenterWorld(room, allRooms, building.mapWidth, building.mapHeight)
  return { x: p.x, z: p.z, roomId: room.id }
}

/** Fill x/z from roomId when only a room target was passed (deep links). */
export function resolveWorldWalkSpawn(
  spawn: WorldWalkSpawn | null | undefined,
  rooms: Room[],
  building: Building,
): WorldWalkSpawn | null {
  if (!spawn) return null
  if (spawn.x != null && spawn.z != null) return spawn
  if (!spawn.roomId) return spawn
  const room = rooms.find((r) => r.id === spawn.roomId)
  if (!room) return spawn
  const at = spawnAtRoomCenter(room, rooms.indexOf(room), building, rooms)
  return { ...spawn, x: at.x, z: at.z }
}

export function buildingWorldWalkPath(buildingId: string): string {
  return `/buildings/${buildingId}/world`
}
