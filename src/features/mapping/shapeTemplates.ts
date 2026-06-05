import type { Point, RoomShape } from '@/types'

/** Canvas dimensions used for polygon-based rooms (wide aspect). */
export const POLY_CANVAS = { width: 1400, height: 900 }

export interface ShapeOption {
  id: string
  label: string
  /** Canvas dimensions (drives aspect ratio). */
  width: number
  height: number
  shape: RoomShape
}

const L_SHAPE: Point[] = [
  { x: 0.1, y: 0.1 },
  { x: 0.6, y: 0.1 },
  { x: 0.6, y: 0.45 },
  { x: 0.9, y: 0.45 },
  { x: 0.9, y: 0.9 },
  { x: 0.1, y: 0.9 },
]

const T_SHAPE: Point[] = [
  { x: 0.1, y: 0.1 },
  { x: 0.9, y: 0.1 },
  { x: 0.9, y: 0.4 },
  { x: 0.65, y: 0.4 },
  { x: 0.65, y: 0.9 },
  { x: 0.35, y: 0.9 },
  { x: 0.35, y: 0.4 },
  { x: 0.1, y: 0.4 },
]

/** Built-in shape presets shown in the room form. */
export const SHAPE_OPTIONS: ShapeOption[] = [
  { id: 'square', label: 'Square', width: 1000, height: 1000, shape: { kind: 'rect' } },
  { id: 'wide', label: 'Wide', width: 1400, height: 900, shape: { kind: 'rect' } },
  { id: 'tall', label: 'Tall', width: 900, height: 1400, shape: { kind: 'rect' } },
  {
    id: 'l-shape',
    label: 'L-shape',
    width: POLY_CANVAS.width,
    height: POLY_CANVAS.height,
    shape: { kind: 'poly', points: L_SHAPE },
  },
  {
    id: 't-shape',
    label: 'T-shape',
    width: POLY_CANVAS.width,
    height: POLY_CANVAS.height,
    shape: { kind: 'poly', points: T_SHAPE },
  },
]

/** Default polygon offered when the user starts a custom shape. */
export const DEFAULT_CUSTOM: Point[] = [
  { x: 0.15, y: 0.15 },
  { x: 0.85, y: 0.15 },
  { x: 0.85, y: 0.85 },
  { x: 0.15, y: 0.85 },
]

/** Identify which preset (if any) matches a room's stored shape. */
export function matchShapeOption(
  width: number,
  height: number,
  shape: RoomShape | undefined,
): string {
  const kind = shape?.kind ?? 'rect'
  if (kind === 'rect') {
    return SHAPE_OPTIONS.find(
      (o) => o.shape.kind === 'rect' && o.width === width && o.height === height,
    )?.id ?? 'wide'
  }
  const points = shape?.kind === 'poly' ? shape.points : []
  const match = SHAPE_OPTIONS.find(
    (o) =>
      o.shape.kind === 'poly' &&
      JSON.stringify(o.shape.points) === JSON.stringify(points),
  )
  return match?.id ?? 'custom'
}

export function pointsToSvg(points: Point[], width: number, height: number): string {
  return points.map((p) => `${p.x * width},${p.y * height}`).join(' ')
}
