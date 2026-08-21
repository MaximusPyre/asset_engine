import type { FixtureKind, Point } from '@/types'

const WALL_KINDS = new Set<FixtureKind>(['door', 'window'])

export function isWallFixtureKind(kind: FixtureKind): boolean {
  return WALL_KINDS.has(kind)
}

/** Snap a fixture center to the nearest wall segment (layout pixel coords). */
export function snapFixtureToWall(
  outline: Point[],
  layoutW: number,
  layoutH: number,
  nx: number,
  ny: number,
): { x: number; y: number; rotation: number } {
  const px = nx * layoutW
  const py = ny * layoutH
  let bestDist = Infinity
  let bestX = nx
  let bestY = ny
  let bestRot = 0

  for (let i = 0; i < outline.length; i++) {
    const a = outline[i]!
    const b = outline[(i + 1) % outline.length]!
    const ax = a.x * layoutW
    const ay = a.y * layoutH
    const bx = b.x * layoutW
    const by = b.y * layoutH
    const dx = bx - ax
    const dy = by - ay
    const len2 = dx * dx + dy * dy
    if (len2 < 1e-8) continue
    const t = Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / len2))
    const qx = ax + dx * t
    const qy = ay + dy * t
    const dist = Math.hypot(px - qx, py - qy)
    if (dist < bestDist) {
      bestDist = dist
      bestX = qx / layoutW
      bestY = qy / layoutH
      const segAngle = (Math.atan2(dy, dx) * 180) / Math.PI
      bestRot = Math.round(segAngle / 90) * 90
    }
  }

  return { x: bestX, y: bestY, rotation: ((bestRot % 360) + 360) % 360 }
}

/** Slide a world X/Z point onto the nearest wall for a door/window grab. */
export function slideWallFixtureWorld(
  outline: Point[],
  originX: number,
  originZ: number,
  layoutW: number,
  layoutH: number,
  worldX: number,
  worldZ: number,
): { x: number; z: number; nx: number; ny: number; rotation: number } {
  const nx = (worldX - originX) / layoutW
  const ny = (worldZ - originZ) / layoutH
  const snapped = snapFixtureToWall(outline, layoutW, layoutH, nx, ny)
  return {
    x: originX + snapped.x * layoutW,
    z: originZ + snapped.y * layoutH,
    nx: snapped.x,
    ny: snapped.y,
    rotation: snapped.rotation,
  }
}
