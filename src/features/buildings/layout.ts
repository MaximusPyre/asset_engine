import type { Rect, Room } from '@/types'

/** Default building-plan canvas dimensions (wide aspect). */
export const BUILDING_CANVAS = { width: 1400, height: 900 }

const COLS = 3
const MARGIN = 0.03
const GAP = 0.02

function verticalSpanOverlap(a: Rect, b: Rect): number {
  const lo = Math.max(a.y, b.y)
  const hi = Math.min(a.y + a.h, b.y + b.h)
  return Math.max(0, hi - lo)
}

function horizontalSpanOverlap(a: Rect, b: Rect): number {
  const lo = Math.max(a.x, b.x)
  const hi = Math.min(a.x + a.w, b.x + b.w)
  return Math.max(0, hi - lo)
}

/**
 * Snap `moving` flush onto `fixed` along the closest pair of edges.
 * Shared span is aligned to the fixed wall so both rooms share one continuous edge.
 */
export function snapRectAdjacentTo(moving: Rect, fixed: Rect, eps = 0.18): Rect | null {
  let bestDist = Infinity
  let bestRect: Rect | null = null

  const consider = (dist: number, rect: Rect) => {
    if (dist > eps) return
    if (dist < bestDist) {
      bestDist = dist
      bestRect = rect
    }
  }

  // moving right → fixed left (share vertical edge)
  {
    const dist = Math.abs(moving.x + moving.w - fixed.x)
    consider(dist, {
      x: fixed.x - moving.w,
      y: moving.y,
      w: moving.w,
      h: moving.h,
    })
  }
  // moving left → fixed right
  {
    const dist = Math.abs(moving.x - (fixed.x + fixed.w))
    consider(dist, {
      x: fixed.x + fixed.w,
      y: moving.y,
      w: moving.w,
      h: moving.h,
    })
  }
  // moving bottom → fixed top (share horizontal edge) — translate only, never resize
  {
    const dist = Math.abs(moving.y + moving.h - fixed.y)
    consider(dist, {
      x: moving.x,
      y: fixed.y - moving.h,
      w: moving.w,
      h: moving.h,
    })
  }
  // moving top → fixed bottom
  {
    const dist = Math.abs(moving.y - (fixed.y + fixed.h))
    consider(dist, {
      x: moving.x,
      y: fixed.y + fixed.h,
      w: moving.w,
      h: moving.h,
    })
  }

  // Partial overlap fallbacks — flush position only, keep original size
  if (verticalSpanOverlap(moving, fixed) > 0) {
    const distR = Math.abs(moving.x + moving.w - fixed.x)
    consider(distR, { x: fixed.x - moving.w, y: moving.y, w: moving.w, h: moving.h })

    const distL = Math.abs(moving.x - (fixed.x + fixed.w))
    consider(distL, { x: fixed.x + fixed.w, y: moving.y, w: moving.w, h: moving.h })
  }
  if (horizontalSpanOverlap(moving, fixed) > 0) {
    const distB = Math.abs(moving.y + moving.h - fixed.y)
    consider(distB, { x: moving.x, y: fixed.y - moving.h, w: moving.w, h: moving.h })

    const distT = Math.abs(moving.y - (fixed.y + fixed.h))
    consider(distT, { x: moving.x, y: fixed.y + fixed.h, w: moving.w, h: moving.h })
  }

  return bestRect
}

/** Align every room in a building group — each snaps to closest edge of the cluster. */
export function alignBuildingGroupRects(rooms: Room[]): Map<string, Rect> {
  const updates = new Map<string, Rect>()
  const placed = rooms.filter((r) => r.buildingRect)
  if (placed.length < 2) return updates

  const rectOf = (id: string): Rect => {
    const r = placed.find((p) => p.id === id)!
    return updates.get(id) ?? r.buildingRect!
  }

  const anchor = placed[0]!
  updates.set(anchor.id, { ...anchor.buildingRect! })

  for (let i = 1; i < placed.length; i++) {
    const room = placed[i]!
    let bestSnap: Rect | null = null
    let bestDist = Infinity
    const cur = room.buildingRect!

    for (const other of placed) {
      if (other.id === room.id) continue
      const fixed = rectOf(other.id)
      const snapped = snapRectAdjacentTo(cur, fixed)
      if (!snapped) continue
      const dist = Math.hypot(snapped.x - cur.x, snapped.y - cur.y)
      if (dist < bestDist) {
        bestDist = dist
        bestSnap = snapped
      }
    }

    if (bestSnap) updates.set(room.id, bestSnap)
  }

  return updates
}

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
