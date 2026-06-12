import { db } from '@/db/database'
import { blobToDataUrl, dataUrlToBlob } from '@/features/backup/backup'
import { shareOrDownload } from '@/lib/labelRender'
import type { Fixture, FixtureKind, Room, RoomShape } from '@/types'

/**
 * Walkable home tours — MMO Phase 1.
 *
 * A tour is a self-contained, privacy-safe snapshot of one room or a whole
 * building: geometry, floor styles, furniture (including scanned 3D meshes),
 * and stairs/door links. It deliberately contains NO containers, items,
 * values, photos, or anchors — your inventory is a map of your valuables,
 * and a tour must never be a burglary blueprint. Visitors walk an empty,
 * furnished home.
 *
 * Tours travel two ways: as a shareable .maetour.json file (works fully
 * offline), or published to the Manticore Tours worker for a 6-char visit
 * code (when the cloud endpoint is configured).
 */

export const TOUR_APP_TAG = 'manticore-tour'
export const TOUR_VERSION = 1

export interface TourFixture {
  kind: FixtureKind
  name: string
  x: number
  y: number
  w: number
  h: number
  rotation: number
  /** Remapped to tour room ids; stripped if the target isn't in the tour. */
  linkRoomId?: string
  /** Scanned furniture mesh as a GLB data URL. */
  model3d?: string
}

export interface TourRoom {
  id: string
  name: string
  color: string
  floor: number
  floorStyle?: string
  mapWidth: number
  mapHeight: number
  shape?: RoomShape
  fixtures: TourFixture[]
}

export interface TourFile {
  app: typeof TOUR_APP_TAG
  version: number
  /** Display name: room name, building name, or whatever the host calls it. */
  name: string
  exportedAt: string
  rooms: TourRoom[]
}

async function tourRoom(room: Room, fixtures: Fixture[], keepLinks: Set<string>): Promise<TourRoom> {
  return {
    id: room.id,
    name: room.name,
    color: room.color,
    floor: room.floor ?? 0,
    floorStyle: room.floorStyle,
    mapWidth: room.mapWidth,
    mapHeight: room.mapHeight,
    shape: room.shape,
    fixtures: await Promise.all(
      fixtures.map(async (f) => ({
        kind: f.kind,
        name: f.name,
        x: f.x,
        y: f.y,
        w: f.w,
        h: f.h,
        rotation: f.rotation,
        linkRoomId:
          f.linkRoomId && keepLinks.has(f.linkRoomId) ? f.linkRoomId : undefined,
        model3d: f.model3d ? await blobToDataUrl(f.model3d) : undefined,
      })),
    ),
  }
}

/** Snapshot a single room (stairs/door links outside the room are stripped). */
export async function buildRoomTour(roomId: string): Promise<TourFile> {
  const room = await db.rooms.get(roomId)
  if (!room) throw new Error('Room not found')
  const fixtures = await db.fixtures.where('roomId').equals(roomId).toArray()
  return {
    app: TOUR_APP_TAG,
    version: TOUR_VERSION,
    name: room.name,
    exportedAt: new Date().toISOString(),
    rooms: [await tourRoom(room, fixtures, new Set([roomId]))],
  }
}

/** Snapshot a whole building: every room, with portal links intact. */
export async function buildBuildingTour(buildingId: string): Promise<TourFile> {
  const building = await db.buildings.get(buildingId)
  if (!building) throw new Error('Building not found')
  const rooms = await db.rooms.where('buildingId').equals(buildingId).toArray()
  if (rooms.length === 0) throw new Error('This building has no rooms yet.')
  const ids = new Set(rooms.map((r) => r.id))
  const tourRooms = await Promise.all(
    rooms.map(async (room) => {
      const fixtures = await db.fixtures.where('roomId').equals(room.id).toArray()
      return tourRoom(room, fixtures, ids)
    }),
  )
  return {
    app: TOUR_APP_TAG,
    version: TOUR_VERSION,
    name: building.name,
    exportedAt: new Date().toISOString(),
    rooms: tourRooms,
  }
}

/** Parse + validate raw tour JSON (from a file or the cloud). */
export function parseTour(raw: string): TourFile {
  let parsed: TourFile
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new Error("That file isn't a Manticore tour.")
  }
  if (parsed.app !== TOUR_APP_TAG || !Array.isArray(parsed.rooms) || parsed.rooms.length === 0) {
    throw new Error("That file isn't a Manticore tour.")
  }
  if (parsed.version > TOUR_VERSION) {
    throw new Error('This tour was made with a newer app version — update to visit it.')
  }
  return parsed
}

/**
 * Materialize tour rooms/fixtures into the shapes WalkScene expects
 * (data URLs decoded back to blobs). Pure in-memory — nothing touches the DB.
 */
export async function materializeTour(tour: TourFile): Promise<{
  rooms: Room[]
  fixturesByRoom: Map<string, Fixture[]>
}> {
  const ts = tour.exportedAt
  const rooms: Room[] = tour.rooms.map((r) => ({
    id: r.id,
    name: r.name,
    color: r.color,
    floor: r.floor,
    floorStyle: r.floorStyle,
    mapWidth: r.mapWidth,
    mapHeight: r.mapHeight,
    shape: r.shape,
    createdAt: ts,
    updatedAt: ts,
  }))
  const fixturesByRoom = new Map<string, Fixture[]>()
  for (const r of tour.rooms) {
    fixturesByRoom.set(
      r.id,
      await Promise.all(
        r.fixtures.map(async (f, i) => ({
          id: `${r.id}-fx${i}`,
          roomId: r.id,
          kind: f.kind,
          name: f.name,
          x: f.x,
          y: f.y,
          w: f.w,
          h: f.h,
          rotation: f.rotation,
          linkRoomId: f.linkRoomId,
          model3d: f.model3d ? await dataUrlToBlob(f.model3d) : undefined,
          createdAt: ts,
          updatedAt: ts,
        })),
      ),
    )
  }
  return { rooms, fixturesByRoom }
}

/** Share a tour as a .maetour.json file via the system share sheet. */
export async function shareTourFile(tour: TourFile): Promise<void> {
  const safe = tour.name.replace(/[^\w-]+/g, '_').slice(0, 40) || 'tour'
  const blob = new Blob([JSON.stringify(tour)], { type: 'application/json' })
  await shareOrDownload(blob, `${safe}.maetour.json`, 'Walkable home tour')
}
