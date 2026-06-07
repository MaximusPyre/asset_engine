import type { Building, Container, Id, LocationType, Room } from '@/types'

/** In-memory lookup maps used to resolve locations without extra DB reads. */
export interface LocationMaps {
  containers: Map<Id, Container>
  rooms: Map<Id, Room>
  buildings: Map<Id, Building>
}

export interface PathNode {
  type: LocationType
  id: Id
  name: string
}

/** Build lookup maps from arrays (convenience for live queries). */
export function buildLocationMaps(
  containers: Container[],
  rooms: Room[],
  buildings: Building[],
): LocationMaps {
  return {
    containers: new Map(containers.map((c) => [c.id, c])),
    rooms: new Map(rooms.map((r) => [r.id, r])),
    buildings: new Map(buildings.map((b) => [b.id, b])),
  }
}

/** The effective parent of a container (tolerates legacy room-only rows). */
function parentOf(container: Container): { type: LocationType; id: Id } | null {
  if (container.parentType && container.parentId) {
    return { type: container.parentType, id: container.parentId }
  }
  if (container.roomId) return { type: 'room', id: container.roomId }
  return null
}

/**
 * Ordered ancestors of a container, innermost first, e.g. for a Backpack inside
 * a Motorcycle parked at a Factory -> [Motorcycle (container), Factory
 * (building)]. Cycle-guarded so a corrupt parent chain can never loop forever.
 */
export function resolveContainerChain(
  containerId: Id,
  maps: LocationMaps,
): PathNode[] {
  const chain: PathNode[] = []
  const visited = new Set<Id>([containerId])

  let current = maps.containers.get(containerId)
  while (current) {
    const parent = parentOf(current)
    if (!parent) break

    if (parent.type === 'container') {
      if (visited.has(parent.id)) break // cycle guard
      visited.add(parent.id)
      const next = maps.containers.get(parent.id)
      if (!next) break
      chain.push({ type: 'container', id: next.id, name: next.label })
      current = next
      continue
    }

    if (parent.type === 'room') {
      const room = maps.rooms.get(parent.id)
      if (room) {
        chain.push({ type: 'room', id: room.id, name: room.name })
        if (room.buildingId) {
          const building = maps.buildings.get(room.buildingId)
          if (building) chain.push({ type: 'building', id: building.id, name: building.name })
        }
      }
      break
    }

    // parent.type === 'building'
    const building = maps.buildings.get(parent.id)
    if (building) chain.push({ type: 'building', id: building.id, name: building.name })
    break
  }

  return chain
}

/** Full path for a container including itself, innermost first. */
export function resolveContainerPath(containerId: Id, maps: LocationMaps): PathNode[] {
  const self = maps.containers.get(containerId)
  const head: PathNode[] = self
    ? [{ type: 'container', id: self.id, name: self.label }]
    : []
  return [...head, ...resolveContainerChain(containerId, maps)]
}

/** Full path for an item: its container, then the container's ancestors. */
export function resolveItemPath(containerId: Id, maps: LocationMaps): PathNode[] {
  return resolveContainerPath(containerId, maps)
}

/** The physical place (terminal room/building) a container resides in. */
export function resolveCurrentPlace(
  containerId: Id,
  maps: LocationMaps,
): PathNode | null {
  const chain = resolveContainerChain(containerId, maps)
  for (let i = chain.length - 1; i >= 0; i--) {
    if (chain[i].type !== 'container') return chain[i]
  }
  // No room/building ancestor; fall back to the outermost container (if any).
  return chain.length > 0 ? chain[chain.length - 1] : null
}

/** Join a path into a breadcrumb string, e.g. "Backpack -> Motorcycle -> Factory". */
export function formatLocationPath(nodes: PathNode[], separator = ' \u2192 '): string {
  return nodes.map((n) => n.name).join(separator)
}

/**
 * All container ids nested anywhere beneath `containerId` (direct + indirect).
 * Used to prevent moving a container into one of its own descendants.
 */
export function collectDescendantIds(containerId: Id, containers: Container[]): Set<Id> {
  const childrenByParent = new Map<Id, Container[]>()
  for (const c of containers) {
    if (c.parentType === 'container' && c.parentId) {
      ;(childrenByParent.get(c.parentId) ?? childrenByParent.set(c.parentId, []).get(c.parentId)!).push(c)
    }
  }
  const result = new Set<Id>()
  const stack = [containerId]
  while (stack.length) {
    const id = stack.pop()!
    for (const child of childrenByParent.get(id) ?? []) {
      if (!result.has(child.id)) {
        result.add(child.id)
        stack.push(child.id)
      }
    }
  }
  return result
}
