import type { Building, Container, Id, Item, LocationType, Room } from '@/types'
import { containerEmoji } from '@/features/containers/containerTypes'

export type WorldNodeKind = 'group' | 'building' | 'room' | 'container' | 'item'

/** A node in the World View hierarchy with rolled-up totals. */
export interface WorldNode {
  key: string
  kind: WorldNodeKind
  id: Id
  name: string
  emoji: string
  /** Accent colour (hex) used for the value bar; brand accent when absent. */
  color?: string
  /** Rolled-up asset count (sum of item quantities in this subtree). */
  itemCount: number
  /** Rolled-up estimated value of this subtree. */
  value: number
  /** Route to this node's detail screen, when it has one. */
  href?: string
  /** Set on container nodes — used for quick actions. */
  isMobile?: boolean
  /** Set on item nodes — parent container for transfer shortcuts. */
  parentContainerId?: Id
  children: WorldNode[]
}

export interface WorldTree {
  roots: WorldNode[]
  totalValue: number
  totalAssets: number
}

interface Ctx {
  containerById: Map<Id, Container>
  rooms: Map<Id, Room>
  buildings: Map<Id, Building>
  allRooms: Room[]
  itemsByBox: Map<Id, Item[]>
  childrenByParent: Map<string, Container[]>
  carried: Set<Id>
}

function effParent(c: Container): { type: LocationType; id: Id } | null {
  if (c.parentType && c.parentId) return { type: c.parentType, id: c.parentId }
  if (c.roomId) return { type: 'room', id: c.roomId }
  return null
}

function parentKey(type: LocationType, id: Id): string {
  return `${type}:${id}`
}

function sortChildren(nodes: WorldNode[]): WorldNode[] {
  return nodes.sort((a, b) => b.value - a.value || a.name.localeCompare(b.name))
}

function itemNode(item: Item): WorldNode {
  const qty = item.quantity ?? 1
  return {
    key: `item:${item.id}`,
    kind: 'item',
    id: item.id,
    name: item.name,
    emoji: '🏷️',
    itemCount: qty,
    value: (item.value ?? 0) * qty,
    href: `/containers/${item.boxId}`,
    parentContainerId: item.boxId,
    children: [],
  }
}

function rollup(children: WorldNode[]): { itemCount: number; value: number } {
  return children.reduce(
    (acc, n) => ({ itemCount: acc.itemCount + n.itemCount, value: acc.value + n.value }),
    { itemCount: 0, value: 0 },
  )
}

/** Container subtree including ALL descendants (used for carried roots). */
function containerSubtree(c: Container, ctx: Ctx): WorldNode {
  const childConts = ctx.childrenByParent.get(parentKey('container', c.id)) ?? []
  const children = sortChildren([
    ...childConts.map((cc) => containerSubtree(cc, ctx)),
    ...(ctx.itemsByBox.get(c.id) ?? []).map(itemNode),
  ])
  const { itemCount, value } = rollup(children)
  return {
    key: `container:${c.id}`,
    kind: 'container',
    id: c.id,
    name: c.label,
    emoji: containerEmoji(c.containerType),
    color: c.color,
    itemCount,
    value,
    href: `/containers/${c.id}`,
    isMobile: c.isMobile,
    children,
  }
}

/** Container subtree for the placed hierarchy (carried children are detached). */
function placedContainerNode(c: Container, ctx: Ctx): WorldNode {
  const childConts = (ctx.childrenByParent.get(parentKey('container', c.id)) ?? []).filter(
    (cc) => !ctx.carried.has(cc.id),
  )
  const children = sortChildren([
    ...childConts.map((cc) => placedContainerNode(cc, ctx)),
    ...(ctx.itemsByBox.get(c.id) ?? []).map(itemNode),
  ])
  const { itemCount, value } = rollup(children)
  return {
    key: `container:${c.id}`,
    kind: 'container',
    id: c.id,
    name: c.label,
    emoji: containerEmoji(c.containerType),
    color: c.color,
    itemCount,
    value,
    href: `/containers/${c.id}`,
    isMobile: c.isMobile,
    children,
  }
}

function roomNode(room: Room, ctx: Ctx): WorldNode | null {
  const conts = (ctx.childrenByParent.get(parentKey('room', room.id)) ?? []).filter(
    (c) => !ctx.carried.has(c.id),
  )
  if (conts.length === 0) return null // skip empty rooms to reduce noise
  const children = sortChildren(conts.map((c) => placedContainerNode(c, ctx)))
  const { itemCount, value } = rollup(children)
  return {
    key: `room:${room.id}`,
    kind: 'room',
    id: room.id,
    name: room.name,
    emoji: '🚪',
    color: room.color,
    itemCount,
    value,
    href: `/rooms/${room.id}`,
    children,
  }
}

function buildingNode(b: Building, ctx: Ctx): WorldNode {
  const roomNodes = ctx.allRooms
    .filter((r) => r.buildingId === b.id)
    .map((r) => roomNode(r, ctx))
    .filter((n): n is WorldNode => n !== null)
  const directConts = (ctx.childrenByParent.get(parentKey('building', b.id)) ?? []).filter(
    (c) => !ctx.carried.has(c.id),
  )
  const children = sortChildren([
    ...roomNodes,
    ...directConts.map((c) => placedContainerNode(c, ctx)),
  ])
  const { itemCount, value } = rollup(children)
  return {
    key: `building:${b.id}`,
    kind: 'building',
    id: b.id,
    name: b.name,
    emoji: '🏢',
    color: b.color,
    itemCount,
    value,
    href: `/buildings/${b.id}`,
    children,
  }
}

function hasCarriedAncestor(c: Container, ctx: Ctx): boolean {
  const seen = new Set<Id>([c.id])
  let cur: Container | undefined = c
  while (cur) {
    const p = effParent(cur)
    if (!p || p.type !== 'container') return false
    if (ctx.carried.has(p.id)) return true
    const parent = ctx.containerById.get(p.id)
    if (!parent || seen.has(parent.id)) return false
    seen.add(parent.id)
    cur = parent
  }
  return false
}

function isUnplacedRoot(c: Container, ctx: Ctx): boolean {
  if (ctx.carried.has(c.id)) return false
  const p = effParent(c)
  if (!p) return true
  if (p.type === 'building') return !ctx.buildings.has(p.id)
  if (p.type === 'room') return !ctx.rooms.has(p.id)
  return !ctx.containerById.has(p.id)
}

/**
 * Build the World View hierarchy. Branches partition every container/item
 * exactly once: carried mobile containers (and their contents) move to a
 * "With you" group, everything resolvable sits under its building, and the
 * rest falls into "Unplaced".
 */
export function buildWorldTree(
  containers: Container[],
  rooms: Room[],
  buildings: Building[],
  items: Item[],
  carriedIds: Set<Id>,
): WorldTree {
  const itemsByBox = new Map<Id, Item[]>()
  for (const it of items) {
    const list = itemsByBox.get(it.boxId)
    if (list) list.push(it)
    else itemsByBox.set(it.boxId, [it])
  }

  const childrenByParent = new Map<string, Container[]>()
  for (const c of containers) {
    const p = effParent(c)
    if (!p) continue
    const k = parentKey(p.type, p.id)
    const list = childrenByParent.get(k)
    if (list) list.push(c)
    else childrenByParent.set(k, [c])
  }

  const ctx: Ctx = {
    containerById: new Map(containers.map((c) => [c.id, c])),
    rooms: new Map(rooms.map((r) => [r.id, r])),
    buildings: new Map(buildings.map((b) => [b.id, b])),
    allRooms: rooms,
    itemsByBox,
    childrenByParent,
    carried: new Set([...carriedIds].filter((id) => containers.some((c) => c.id === id))),
  }

  const roots: WorldNode[] = []

  // With you: always pinned at the top (even when empty).
  const withYouRoots = containers.filter(
    (c) => ctx.carried.has(c.id) && !hasCarriedAncestor(c, ctx),
  )
  const withYouChildren = sortChildren(withYouRoots.map((c) => containerSubtree(c, ctx)))
  const withYouRollup = rollup(withYouChildren)
  roots.push({
    key: 'group:with-you',
    kind: 'group',
    id: 'with-you',
    name: 'With you',
    emoji: '🎒',
    itemCount: withYouRollup.itemCount,
    value: withYouRollup.value,
    children: withYouChildren,
  })

  // Buildings (sorted by value, biggest first).
  const buildingNodes = sortChildren(buildings.map((b) => buildingNode(b, ctx)))
  roots.push(...buildingNodes)

  // Unplaced: roots with no resolvable location.
  const unplacedRoots = containers.filter((c) => isUnplacedRoot(c, ctx))
  if (unplacedRoots.length > 0) {
    const children = sortChildren(unplacedRoots.map((c) => placedContainerNode(c, ctx)))
    const { itemCount, value } = rollup(children)
    roots.push({
      key: 'group:no-location',
      kind: 'group',
      id: 'no-location',
      name: 'No location',
      emoji: '📭',
      itemCount,
      value,
      children,
    })
  }

  const { itemCount: totalAssets, value: totalValue } = rollup(roots)
  return { roots, totalValue, totalAssets }
}

/** Collect every node key in the tree (for expand-all). */
export function collectKeys(nodes: WorldNode[], acc: Set<string> = new Set()): Set<string> {
  for (const n of nodes) {
    if (n.children.length > 0) {
      acc.add(n.key)
      collectKeys(n.children, acc)
    }
  }
  return acc
}

/** Filter the tree to nodes matching `query`, keeping ancestor paths. */
export function filterWorldTree(
  roots: WorldNode[],
  query: string,
): { roots: WorldNode[]; expandKeys: Set<string> } {
  const q = query.trim().toLowerCase()
  if (!q) return { roots, expandKeys: new Set() }

  const expandKeys = new Set<string>()

  function walk(node: WorldNode): WorldNode | null {
    const selfMatch = node.name.toLowerCase().includes(q)
    if (selfMatch) {
      for (const key of collectKeys([node])) expandKeys.add(key)
      return node
    }

    const filteredChildren: WorldNode[] = []
    for (const child of node.children) {
      const kept = walk(child)
      if (kept) filteredChildren.push(kept)
    }

    if (filteredChildren.length === 0) return null
    if (node.children.length > 0) expandKeys.add(node.key)
    return { ...node, children: filteredChildren }
  }

  const filtered = roots.map(walk).filter((n): n is WorldNode => n !== null)
  return { roots: filtered, expandKeys }
}
