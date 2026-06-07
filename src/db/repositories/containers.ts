import { db } from '@/db/database'
import { generateBoxCode, uuid } from '@/lib/ids'
import { now } from '@/lib/format'
import {
  buildLocationMaps,
  collectDescendantIds,
  resolveCurrentPlace,
  type PathNode,
} from '@/features/containers/location'
import { containerEmoji } from '@/features/containers/containerTypes'
import type {
  Container,
  CreateContainerInput,
  Id,
  LocationRef,
  LocationType,
  MovementSource,
} from '@/types'

async function uniqueCode(): Promise<string> {
  // Retry on the rare chance of a collision.
  for (let attempt = 0; attempt < 10; attempt++) {
    const code = generateBoxCode()
    const existing = await db.boxes.where('code').equals(code).count()
    if (existing === 0) return code
  }
  return generateBoxCode(6)
}

/** Normalised field changes for a move/arrival to a given destination. */
function locationChanges(
  dest: LocationRef,
  source?: MovementSource,
): Partial<Container> {
  const ts = now()
  const base: Partial<Container> = {
    updatedAt: ts,
    lastMovedAt: ts,
    ...(source ? { movementSource: source } : {}),
  }
  if (dest.type === 'room') {
    return { ...base, parentType: 'room', parentId: dest.id, roomId: dest.id }
  }
  return {
    ...base,
    parentType: dest.type,
    parentId: dest.id,
    roomId: undefined,
    x: undefined,
    y: undefined,
  }
}

export interface ContainerSummary {
  id: Id
  name: string
  code: string
  emoji: string
  containerType: Container['containerType']
  isMobile: boolean
  lastLocation: PathNode | null
  itemCount: number
  value: number
}

export const containersRepo = {
  list(): Promise<Container[]> {
    return db.boxes.orderBy('createdAt').reverse().toArray()
  },

  get(id: Id): Promise<Container | undefined> {
    return db.boxes.get(id)
  },

  getByCode(code: string): Promise<Container | undefined> {
    return db.boxes.where('code').equals(code).first()
  },

  listByRoom(roomId: Id): Promise<Container[]> {
    return db.boxes.where('roomId').equals(roomId).toArray()
  },

  /** Containers whose current parent is the given building/room/container. */
  listByParent(type: LocationType, id: Id): Promise<Container[]> {
    return db.boxes
      .where('parentId')
      .equals(id)
      .filter((c) => (c.parentType ?? (c.roomId ? 'room' : undefined)) === type)
      .toArray()
  },

  /** Direct child containers nested inside a container. */
  children(containerId: Id): Promise<Container[]> {
    return this.listByParent('container', containerId)
  },

  listMobile(): Promise<Container[]> {
    return db.boxes.filter((c) => c.isMobile === true).toArray()
  },

  async create(input: CreateContainerInput): Promise<Container> {
    const timestamp = now()
    const container: Container = {
      ...input,
      id: uuid(),
      code: input.code ?? (await uniqueCode()),
      createdAt: timestamp,
      updatedAt: timestamp,
    }
    await db.boxes.add(container)
    return container
  },

  async update(
    id: Id,
    changes: Partial<Omit<Container, 'id' | 'createdAt'>>,
  ): Promise<void> {
    await db.boxes.update(id, { ...changes, updatedAt: now() })
  },

  /** Persist a container's position on its room map (normalised 0-1). */
  async setPosition(id: Id, x: number, y: number): Promise<void> {
    await db.boxes.update(id, { x, y, updatedAt: now() })
  },

  /**
   * Move a container to a new location (building, room, or another container).
   * Everything nested inside follows automatically because location is derived
   * from the parent chain. Guards against moving a container into itself or one
   * of its own descendants.
   */
  async move(id: Id, dest: LocationRef, opts?: { source?: MovementSource }): Promise<void> {
    if (dest.type === 'container') {
      if (dest.id === id) throw new Error('A container cannot be placed inside itself.')
      const all = await db.boxes.toArray()
      if (collectDescendantIds(id, all).has(dest.id)) {
        throw new Error('Cannot move a container into one of its own contents.')
      }
    }
    await db.boxes.update(id, locationChanges(dest, opts?.source ?? 'manual'))
  },

  /** Bulk-move several mobile containers to a destination (arrival workflow). */
  async arrive(
    dest: LocationRef,
    containerIds: Id[],
    opts?: { source?: MovementSource },
  ): Promise<void> {
    const changes = locationChanges(dest, opts?.source ?? 'arrival_manual')
    await db.transaction('rw', db.boxes, async () => {
      await Promise.all(containerIds.map((id) => db.boxes.update(id, changes)))
    })
  },

  /** Lightweight summary shaped for a future home-screen widget. */
  async getSummary(id: Id): Promise<ContainerSummary | null> {
    const container = await db.boxes.get(id)
    if (!container) return null
    const [containers, rooms, buildings, items] = await Promise.all([
      db.boxes.toArray(),
      db.rooms.toArray(),
      db.buildings.toArray(),
      db.items.where('boxId').equals(id).toArray(),
    ])
    const maps = buildLocationMaps(containers, rooms, buildings)
    const value = items.reduce((s, it) => s + (it.value ?? 0) * (it.quantity ?? 1), 0)
    return {
      id: container.id,
      name: container.label,
      code: container.code,
      emoji: containerEmoji(container.containerType),
      containerType: container.containerType,
      isMobile: container.isMobile,
      lastLocation: resolveCurrentPlace(id, maps),
      itemCount: items.length,
      value,
    }
  },

  /**
   * Delete a container: remove its items and promote any nested child
   * containers up to this container's own parent (so they aren't orphaned).
   */
  async remove(id: Id): Promise<void> {
    await db.transaction('rw', db.boxes, db.items, async () => {
      const self = await db.boxes.get(id)
      await db.items.where('boxId').equals(id).delete()

      const children = await db.boxes
        .where('parentId')
        .equals(id)
        .filter((c) => c.parentType === 'container')
        .toArray()

      if (children.length > 0) {
        const promote: Partial<Container> =
          self?.parentType && self.parentId
            ? {
                ...locationChanges({ type: self.parentType, id: self.parentId }, 'manual'),
              }
            : {
                parentType: undefined,
                parentId: undefined,
                roomId: undefined,
                x: undefined,
                y: undefined,
                updatedAt: now(),
              }
        await Promise.all(children.map((c) => db.boxes.update(c.id, promote)))
      }

      await db.boxes.delete(id)
    })
  },
}
