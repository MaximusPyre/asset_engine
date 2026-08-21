import type { Point } from '@/types'

const DEG = Math.PI / 180

/** Remove vertices that sit on a nearly straight edge between neighbours. */
export function removeCollinearVertices(points: Point[], minTurnDeg = 8): Point[] {
  if (points.length <= 3) return points
  const minTurn = minTurnDeg * DEG
  let pts = [...points]
  let changed = true
  while (changed && pts.length > 3) {
    changed = false
    const next: Point[] = []
    for (let i = 0; i < pts.length; i++) {
      const prev = pts[(i - 1 + pts.length) % pts.length]
      const curr = pts[i]
      const nxt = pts[(i + 1) % pts.length]
      const turn = interiorAngle(prev, curr, nxt)
      if (Math.abs(Math.PI - turn) < minTurn) {
        changed = true
        continue
      }
      next.push(curr)
    }
    pts = next
  }
  return pts
}

/**
 * Snap each wall to horizontal/vertical in the room's dominant frame.
 * Keeps the same corner count and overall footprint (L-shapes, bays, etc.).
 */
export function straightenOrthogonalWalls(points: Point[]): Point[] {
  if (points.length < 3) return points

  const n = points.length
  const edgeAngles: number[] = []
  for (let i = 0; i < n; i++) {
    edgeAngles.push(
      Math.atan2(
        points[(i + 1) % n].y - points[i].y,
        points[(i + 1) % n].x - points[i].x,
      ),
    )
  }

  const axis = findPrimaryAxis(edgeAngles)
  const snapped = edgeAngles.map((a) => snapToOrthogonal(a, axis))

  const lines = snapped.map((angle, i) => {
    const a = points[i]
    const b = points[(i + 1) % n]
    return lineThroughMidpoint(a, b, angle)
  })

  const out: Point[] = []
  for (let i = 0; i < n; i++) {
    const hit = intersectLines(lines[(i - 1 + n) % n], lines[i])
    out.push(hit ?? points[i])
  }

  return clampPolygon(normalizeToUnitBox(out))
}

/** Bevel each corner slightly so walls meet cleanly (normalized bevel distance). */
export function softenCorners(points: Point[], bevel = 0.018): Point[] {
  if (points.length < 3 || bevel <= 0) return points
  const n = points.length
  const out: Point[] = []

  for (let i = 0; i < n; i++) {
    const prev = points[(i - 1 + n) % n]
    const curr = points[i]
    const next = points[(i + 1) % n]
    const toPrev = unit(sub(prev, curr))
    const toNext = unit(sub(next, curr))
    const lenPrev = dist(prev, curr)
    const lenNext = dist(next, curr)
    const d = Math.min(bevel, lenPrev * 0.4, lenNext * 0.4)
    if (d < 0.002) {
      out.push(curr)
      continue
    }
    out.push(add(curr, scale(toPrev, d)))
    out.push(add(curr, scale(toNext, d)))
  }

  return clampPolygon(out)
}

/** Default cleanup after an AR scan: drop stray corners, square walls, align to map north. */
export function refineScanShape(points: Point[]): Point[] {
  const straight = straightenOrthogonalWalls(removeCollinearVertices(points, 10))
  return alignToMapNorth(straight)
}

/** Rotate the footprint and return a mapper for box/fixture positions in the same transform. */
export function layoutRotation(
  shapePoints: Point[],
  degrees: number,
): { shape: Point[]; mapPoint: (p: Point) => Point } {
  if (shapePoints.length < 3 || degrees === 0) {
    return { shape: shapePoints, mapPoint: (p) => p }
  }

  const c = centroid(shapePoints)
  const rad = degrees * DEG
  const cos = Math.cos(rad)
  const sin = Math.sin(rad)
  const rotate = (p: Point): Point => {
    const x = p.x - c.x
    const y = p.y - c.y
    return {
      x: c.x + x * cos - y * sin,
      y: c.y + x * sin + y * cos,
    }
  }

  const rotated = shapePoints.map(rotate)
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const p of rotated) {
    minX = Math.min(minX, p.x)
    minY = Math.min(minY, p.y)
    maxX = Math.max(maxX, p.x)
    maxY = Math.max(maxY, p.y)
  }
  const w = Math.max(maxX - minX, 1e-6)
  const h = Math.max(maxY - minY, 1e-6)

  const toNorm = (p: Point): Point => ({
    x: (rotate(p).x - minX) / w,
    y: (rotate(p).y - minY) / h,
  })

  return {
    shape: rotated.map((p) => ({
      x: (p.x - minX) / w,
      y: (p.y - minY) / h,
    })),
    mapPoint: toNorm,
  }
}

/** Rotate the polygon by degrees (centroid pivot, refit to map). */
export function rotatePolygon(points: Point[], degrees: number): Point[] {
  return layoutRotation(points, degrees).shape
}

/** Turn the longest wall horizontal so the plan sits straight on the map. */
export function alignToMapNorth(points: Point[]): Point[] {
  if (points.length < 3) return points
  const deg = alignmentDegrees(points)
  if (Math.abs(deg) < 0.5) return clampPolygon(normalizeToUnitBox(points))
  return rotatePolygon(points, deg)
}

/** Degrees to rotate so primary walls align with map north (top = up). */
export function alignmentDegrees(points: Point[]): number {
  if (points.length < 3) return 0
  const n = points.length
  const edgeAngles: number[] = []
  const edgeLengths: number[] = []
  for (let i = 0; i < n; i++) {
    const a = points[i]
    const b = points[(i + 1) % n]
    edgeAngles.push(Math.atan2(b.y - a.y, b.x - a.x))
    edgeLengths.push(dist(a, b))
  }
  const axis = findPrimaryAxis(edgeAngles)
  let delta = (-axis * 180) / Math.PI
  while (delta > 90) delta -= 180
  while (delta < -90) delta += 180
  return delta
}

function centroid(points: Point[]): Point {
  const sum = points.reduce((acc, p) => ({ x: acc.x + p.x, y: acc.y + p.y }), { x: 0, y: 0 })
  return { x: sum.x / points.length, y: sum.y / points.length }
}

function findPrimaryAxis(edgeAngles: number[]): number {
  const normalized = edgeAngles.map((a) => normalizeHalfPi(a))
  let bestAxis = 0
  let bestScore = -1
  const tol = 18 * DEG

  for (const candidate of normalized) {
    let score = 0
    for (const e of normalized) {
      const d1 = angleDiff(e, candidate)
      const d2 = angleDiff(e, candidate + Math.PI / 2)
      if (d1 <= tol || d2 <= tol) score++
    }
    if (score > bestScore) {
      bestScore = score
      bestAxis = candidate
    }
  }
  return bestAxis
}

function snapToOrthogonal(angle: number, axis: number): number {
  const options = [axis, axis + Math.PI / 2, axis + Math.PI, axis + (3 * Math.PI) / 2]
  let best = angle
  let bestDiff = Infinity
  for (const opt of options) {
    const d = angleDiff(angle, opt)
    if (d < bestDiff) {
      bestDiff = d
      best = opt
    }
  }
  return best
}

type Line = { px: number; py: number; dx: number; dy: number }

function lineThroughMidpoint(a: Point, b: Point, angle: number): Line {
  return {
    px: (a.x + b.x) / 2,
    py: (a.y + b.y) / 2,
    dx: Math.cos(angle),
    dy: Math.sin(angle),
  }
}

function intersectLines(l1: Line, l2: Line): Point | null {
  const cross = l1.dx * l2.dy - l1.dy * l2.dx
  if (Math.abs(cross) < 1e-9) return null
  const t = ((l2.px - l1.px) * l2.dy - (l2.py - l1.py) * l2.dx) / cross
  return { x: l1.px + t * l1.dx, y: l1.py + t * l1.dy }
}

function normalizeToUnitBox(points: Point[]): Point[] {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const p of points) {
    minX = Math.min(minX, p.x)
    minY = Math.min(minY, p.y)
    maxX = Math.max(maxX, p.x)
    maxY = Math.max(maxY, p.y)
  }
  const w = Math.max(maxX - minX, 1e-6)
  const h = Math.max(maxY - minY, 1e-6)
  return points.map((p) => ({ x: (p.x - minX) / w, y: (p.y - minY) / h }))
}

function clampPolygon(points: Point[]): Point[] {
  return points.map((p) => ({
    x: Math.min(1, Math.max(0, p.x)),
    y: Math.min(1, Math.max(0, p.y)),
  }))
}

function interiorAngle(a: Point, b: Point, c: Point): number {
  const v1 = unit(sub(a, b))
  const v2 = unit(sub(c, b))
  return Math.acos(clamp(dot(v1, v2), -1, 1))
}

function normalizeHalfPi(a: number): number {
  let t = a % Math.PI
  if (t < 0) t += Math.PI
  return t
}

function angleDiff(a: number, b: number): number {
  return Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)))
}

function sub(a: Point, b: Point): Point {
  return { x: a.x - b.x, y: a.y - b.y }
}

function add(a: Point, b: Point): Point {
  return { x: a.x + b.x, y: a.y + b.y }
}

function scale(a: Point, s: number): Point {
  return { x: a.x * s, y: a.y * s }
}

function dist(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

function dot(a: Point, b: Point): number {
  return a.x * b.x + a.y * b.y
}

function unit(a: Point): Point {
  const len = Math.hypot(a.x, a.y)
  if (len < 1e-9) return { x: 0, y: 0 }
  return { x: a.x / len, y: a.y / len }
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v))
}
