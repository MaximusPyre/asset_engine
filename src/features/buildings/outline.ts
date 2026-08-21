import type { Point, RoomShape, Structure } from '@/types'

/** Normalised footprint (0–1), defaulting to full rect. */
export function roomShapePoints(shape?: RoomShape): Point[] {
  if (shape?.kind === 'poly' && shape.points.length >= 3) return shape.points
  return [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ]
}

/** Legacy building footprint points (prefer structures). */
export function buildingShapePoints(building: { shape?: RoomShape }): Point[] {
  return roomShapePoints(building.shape)
}

/** Building footprint in map canvas units (legacy). */
export function buildingOutlineCanvas(building: {
  mapWidth: number
  mapHeight: number
  shape?: RoomShape
}): Point[] {
  const W = building.mapWidth
  const H = building.mapHeight
  return buildingShapePoints(building).map((p) => ({ x: p.x * W, y: p.y * H }))
}

/** Structure footprint on the location canvas. */
export function structureOutlineCanvas(
  structure: Structure,
  building: { mapWidth: number; mapHeight: number },
): Point[] {
  const W = building.mapWidth
  const H = building.mapHeight
  return roomShapePoints(structure.shape).map((p) => ({
    x: (structure.rect.x + p.x * structure.rect.w) * W,
    y: (structure.rect.y + p.y * structure.rect.h) * H,
  }))
}

/** Room wall outline in building-canvas coordinates. */
export function roomOutlineOnBuilding(
  room: { shape?: RoomShape },
  rect: { x: number; y: number; w: number; h: number },
  W: number,
  H: number,
): Point[] {
  return roomShapePoints(room.shape).map((p) => ({
    x: (rect.x + p.x * rect.w) * W,
    y: (rect.y + p.y * rect.h) * H,
  }))
}

/** Map a point from room walk canvas (X/Z) to building island canvas (X/Z). */
export function roomCanvasToBuildingCanvas(
  room: { mapWidth: number; mapHeight: number },
  building: { mapWidth: number; mapHeight: number },
  rect: { x: number; y: number; w: number; h: number },
  rx: number,
  rz: number,
): { x: number; z: number } {
  const W = room.mapWidth
  const H = room.mapHeight
  return {
    x: (rect.x + (rx / W) * rect.w) * building.mapWidth,
    z: (rect.y + (rz / H) * rect.h) * building.mapHeight,
  }
}
