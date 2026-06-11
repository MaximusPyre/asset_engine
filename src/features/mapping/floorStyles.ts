/**
 * Floor materials for room maps. Each style is an SVG pattern recipe so the
 * floor reads like wood, tile, or carpet instead of flat white — a big part
 * of the "this is my actual room" feel.
 */

export type FloorStyleId =
  | 'plain'
  | 'wood'
  | 'tile'
  | 'concrete'
  | 'carpet'
  | 'grass'

export interface FloorStyle {
  id: FloorStyleId
  label: string
  emoji: string
  /** Base floor fill. */
  base: string
  /** Pattern stroke/detail color. */
  detail: string
}

export const FLOOR_STYLES: FloorStyle[] = [
  { id: 'plain', label: 'Plain', emoji: '⬜', base: '#ffffff', detail: '#e2e8f0' },
  { id: 'wood', label: 'Wood', emoji: '🪵', base: '#fbeed7', detail: '#e3c89f' },
  { id: 'tile', label: 'Tile', emoji: '🔲', base: '#f4f6f8', detail: '#d3dae3' },
  { id: 'concrete', label: 'Concrete', emoji: '🧱', base: '#eceef0', detail: '#d2d6db' },
  { id: 'carpet', label: 'Carpet', emoji: '🟫', base: '#efe7f7', detail: '#ddcdf0' },
  { id: 'grass', label: 'Grass', emoji: '🌿', base: '#e4f4dc', detail: '#c4e5b4' },
]

const byId = new Map(FLOOR_STYLES.map((s) => [s.id, s]))

export function floorStyle(id: FloorStyleId | undefined): FloorStyle {
  return byId.get(id ?? 'plain') ?? FLOOR_STYLES[0]!
}
