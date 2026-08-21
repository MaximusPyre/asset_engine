/**
 * Shared scale bridge between the 2D floor-plan editor (room.mapWidth × mapHeight)
 * and 3D walk space. Building-world slots may not match the room aspect ratio —
 * we letterbox the map inside the slot so furniture lands where you placed it.
 */

/** wallH = sceneSpan × this (RoomWalkPage + walkSceneContent). */
export const ROOM_WALL_HEIGHT_RATIO = 0.25

export interface RoomMapLayout {
  originX: number
  originZ: number
  layoutW: number
  layoutH: number
  /** Uniform scale from map canvas units → layout/world units. */
  unitScale: number
  /** max(mapW, mapH) × unitScale — used for wall height & sprites. */
  sceneSpan: number
}

/** Fit a room's map canvas inside a world slot rect (building world). */
export function fitRoomMapInSlot(
  slotX: number,
  slotZ: number,
  slotW: number,
  slotH: number,
  mapWidth: number,
  mapHeight: number,
): RoomMapLayout {
  const mapW = Math.max(mapWidth, 1)
  const mapH = Math.max(mapHeight, 1)
  const roomAspect = mapW / mapH
  const slotAspect = slotW / slotH

  let layoutW: number
  let layoutH: number
  if (roomAspect >= slotAspect) {
    layoutW = slotW
    layoutH = slotW / roomAspect
  } else {
    layoutH = slotH
    layoutW = slotH * roomAspect
  }

  const unitScale = layoutW / mapW
  return {
    originX: slotX + (slotW - layoutW) / 2,
    originZ: slotZ + (slotH - layoutH) / 2,
    layoutW,
    layoutH,
    unitScale,
    sceneSpan: Math.max(mapW, mapH) * unitScale,
  }
}

/** Stretch the room map to fill the slot — shared walls line up in building world. */
export function fitRoomMapFillSlot(
  slotX: number,
  slotZ: number,
  slotW: number,
  slotH: number,
  mapWidth: number,
  mapHeight: number,
): RoomMapLayout {
  const mapW = Math.max(mapWidth, 1)
  const mapH = Math.max(mapHeight, 1)
  return {
    originX: slotX,
    originZ: slotZ,
    layoutW: slotW,
    layoutH: slotH,
    unitScale: Math.max(slotW / mapW, slotH / mapH),
    sceneSpan: Math.max(slotW, slotH),
  }
}

/** Single-room walk: slot equals the map canvas (1:1 with the 2D editor). */
export function identityRoomMapLayout(mapWidth: number, mapHeight: number): RoomMapLayout {
  const mapW = Math.max(mapWidth, 1)
  const mapH = Math.max(mapHeight, 1)
  return {
    originX: 0,
    originZ: 0,
    layoutW: mapW,
    layoutH: mapH,
    unitScale: 1,
    sceneSpan: Math.max(mapW, mapH),
  }
}

export function mapNormToWorld(
  nx: number,
  ny: number,
  layout: RoomMapLayout,
): { x: number; z: number } {
  return {
    x: layout.originX + nx * layout.layoutW,
    z: layout.originZ + ny * layout.layoutH,
  }
}
