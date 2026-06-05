import type { Rect } from '@/types'

/** Default building-plan canvas dimensions (wide aspect). */
export const BUILDING_CANVAS = { width: 1400, height: 900 }

const COLS = 3
const MARGIN = 0.03
const GAP = 0.02

/**
 * Auto-place a room as a tile in a 3-column grid so newly added rooms appear
 * adjacent ("connected") and can then be dragged/resized freely.
 */
export function autoTileRect(index: number): Rect {
  const usable = 1 - MARGIN * 2
  const w = (usable - GAP * (COLS - 1)) / COLS
  const h = 0.26
  const col = index % COLS
  const row = Math.floor(index / COLS)
  return {
    x: MARGIN + col * (w + GAP),
    y: MARGIN + row * (h + GAP),
    w,
    h,
  }
}
