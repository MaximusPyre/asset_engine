import type { Fixture, Id } from '@/types'
import type { LocationMaps } from '@/features/containers/location'
import { positionTag } from '@/lib/location'
import { fixturePhraseName, fixtureSpec } from './fixtureCatalog'

/**
 * Turn a container's map position into a human phrase anchored to the room's
 * fixtures: "under the bed", "by the TV", falling back to compass-style
 * bands ("toward the back-left of the room") when nothing is close.
 *
 * All math runs in room-canvas units so distances respect the room's aspect
 * ratio (a 0.1 step across a wide room is further than a 0.1 step down it).
 */

/** How close (relative to the room's short side) counts as "by" a fixture. */
const NEAR_FACTOR = 0.22

interface RoomSize {
  mapWidth: number
  mapHeight: number
}

interface FixtureMatch {
  fixture: Fixture
  /** 0 when inside the footprint, else distance from its edge (canvas units). */
  distance: number
}

/** Point distance from a fixture's rotated rectangular footprint. */
function distanceToFixture(
  px: number,
  py: number,
  fixture: Fixture,
  room: RoomSize,
): number {
  const cx = fixture.x * room.mapWidth
  const cy = fixture.y * room.mapHeight
  const halfW = (fixture.w * room.mapWidth) / 2
  const halfH = (fixture.h * room.mapHeight) / 2
  // Rotate the point into the fixture's local frame.
  const rad = (-fixture.rotation * Math.PI) / 180
  const dx = px - cx
  const dy = py - cy
  const lx = dx * Math.cos(rad) - dy * Math.sin(rad)
  const ly = dx * Math.sin(rad) + dy * Math.cos(rad)
  const ox = Math.max(Math.abs(lx) - halfW, 0)
  const oy = Math.max(Math.abs(ly) - halfH, 0)
  return Math.hypot(ox, oy)
}

function bestFixtureMatch(
  x: number,
  y: number,
  fixtures: Fixture[],
  room: RoomSize,
): FixtureMatch | null {
  const px = x * room.mapWidth
  const py = y * room.mapHeight
  let best: FixtureMatch | null = null
  for (const fixture of fixtures) {
    const distance = distanceToFixture(px, py, fixture, room)
    if (!best || distance < best.distance) {
      best = { fixture, distance }
    }
  }
  return best
}

/**
 * Fixture-anchored phrase, e.g. "under the bed" or "by the TV".
 * Null when no fixture is close enough to be a useful landmark.
 */
export function fixturePhrase(
  x: number,
  y: number,
  fixtures: Fixture[],
  room: RoomSize,
): string | null {
  const match = bestFixtureMatch(x, y, fixtures, room)
  if (!match) return null

  const name = fixturePhraseName(match.fixture.name, match.fixture.kind)
  if (match.distance === 0) {
    const spec = fixtureSpec(match.fixture.kind)
    return `${spec.inside} the ${name}`
  }
  const nearThreshold = Math.min(room.mapWidth, room.mapHeight) * NEAR_FACTOR
  if (match.distance <= nearThreshold) {
    return `by the ${name}`
  }
  return null
}

/**
 * Compact phrase for list rows: "under the bed", "by the TV", or the band
 * fallback "back-left of the room".
 */
export function locationPhrase(
  x: number,
  y: number,
  fixtures: Fixture[],
  room: RoomSize,
): string {
  const phrase = fixturePhrase(x, y, fixtures, room)
  if (phrase) return phrase
  const tag = positionTag(x, y)
  return tag === 'center' ? 'near the center of the room' : `${tag} of the room`
}

/** Group fixtures by room for cheap lookups across many search rows. */
export function groupFixturesByRoom(fixtures: Fixture[]): Map<Id, Fixture[]> {
  const byRoom = new Map<Id, Fixture[]>()
  for (const f of fixtures) {
    const list = byRoom.get(f.roomId)
    if (list) list.push(f)
    else byRoom.set(f.roomId, [f])
  }
  return byRoom
}

/**
 * Spatial hint for anything living in (or nested under) a container: walk up
 * to the outermost container, and if it is placed on a room map, describe its
 * spot relative to that room's fixtures — "under the bed", "by the TV".
 */
export function spatialHint(
  boxId: Id,
  maps: LocationMaps,
  fixturesByRoom: Map<Id, Fixture[]>,
): string | null {
  let container = maps.containers.get(boxId)
  const visited = new Set<Id>()
  while (
    container &&
    container.parentType === 'container' &&
    container.parentId &&
    !visited.has(container.id)
  ) {
    visited.add(container.id)
    container = maps.containers.get(container.parentId)
  }
  if (!container || !container.roomId || container.x == null || container.y == null) {
    return null
  }
  const room = maps.rooms.get(container.roomId)
  if (!room) return null
  return locationPhrase(
    container.x,
    container.y,
    fixturesByRoom.get(container.roomId) ?? [],
    room,
  )
}

/**
 * Full locate-banner sentence, e.g.
 * "Under the bed, toward the back-left of the room."
 */
export function locationHintSentence(
  x: number,
  y: number,
  fixtures: Fixture[],
  room: RoomSize,
): string {
  const phrase = fixturePhrase(x, y, fixtures, room)
  const tag = positionTag(x, y)
  const band =
    tag === 'center' ? 'near the center of the room' : `toward the ${tag} of the room`
  if (!phrase) {
    return `${band.charAt(0).toUpperCase()}${band.slice(1)}.`
  }
  return `${phrase.charAt(0).toUpperCase()}${phrase.slice(1)}, ${band}.`
}
