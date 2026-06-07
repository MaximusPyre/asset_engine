import type { Building, Container, Id, Item, LocationRef, Room } from '@/types'

export interface SideSummary {
  itemCount: number
  lineCount: number
  value: number
}

export function summarizeItems(items: Item[]): SideSummary {
  let itemCount = 0
  let value = 0
  for (const it of items) {
    itemCount += it.quantity ?? 1
    value += (it.value ?? 0) * (it.quantity ?? 1)
  }
  return { itemCount, lineCount: items.length, value }
}

/** Non-mobile containers physically at a building (direct or via room). */
export function stashContainersAtBuilding(
  buildingId: Id,
  containers: Container[],
  rooms: Room[],
): Container[] {
  const roomIds = new Set(
    rooms.filter((r) => r.buildingId === buildingId).map((r) => r.id),
  )
  return containers
    .filter((c) => {
      if (c.isMobile) return false
      if (c.parentType === 'building' && c.parentId === buildingId) return true
      if (c.parentType === 'room' && c.parentId && roomIds.has(c.parentId)) return true
      return false
    })
    .sort((a, b) => a.label.localeCompare(b.label))
}

export function defaultStashContainer(
  buildingId: Id,
  containers: Container[],
  rooms: Room[],
): Container | undefined {
  return stashContainersAtBuilding(buildingId, containers, rooms)[0]
}

export function buildingForRef(
  ref: LocationRef,
  rooms: Room[],
  buildings: Building[],
): Building | undefined {
  if (ref.type === 'building') return buildings.find((b) => b.id === ref.id)
  if (ref.type === 'room') {
    const room = rooms.find((r) => r.id === ref.id)
    return room ? buildings.find((b) => b.id === room.buildingId) : undefined
  }
  return undefined
}

export function buildingIdForRef(ref: LocationRef, rooms: Room[]): Id | undefined {
  if (ref.type === 'building') return ref.id
  if (ref.type === 'room') return rooms.find((r) => r.id === ref.id)?.buildingId
  return undefined
}

/** Human-readable list for notifications: "A, B, and C". */
export function formatNameList(names: string[]): string {
  if (names.length === 0) return ''
  if (names.length === 1) return names[0]!
  if (names.length === 2) return `${names[0]} and ${names[1]}`
  return `${names.slice(0, -1).join(', ')}, and ${names[names.length - 1]}`
}
