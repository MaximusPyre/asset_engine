/** Oriented box collider on the XZ ground plane (Three.js Y-up). */
export interface Collider2D {
  id?: string
  cx: number
  cz: number
  hw: number
  hd: number
  rotY: number
}

/** True when a collider represents immovable architecture (walls, closed doors). */
export function isArchitectureCollider(id?: string): boolean {
  if (!id) return false
  return (
    id.startsWith('wall-') ||
    id.startsWith('rwall-') ||
    id.startsWith('swall-') ||
    id.startsWith('door-open-') ||
    id.startsWith('window-')
  )
}

function colliderOverlapsPoint(
  c: Collider2D,
  x: number,
  z: number,
  radius: number,
): boolean {
  const dx = x - c.cx
  const dz = z - c.cz
  const cos = Math.cos(c.rotY)
  const sin = Math.sin(c.rotY)
  const lx = Math.abs(dx * cos + dz * sin)
  const lz = Math.abs(-dx * sin + dz * cos)
  return lx < c.hw + radius && lz < c.hd + radius
}

/** Walk spawn in open floor space — polygon center, nudged off walls/fixtures. */
export function findSafeSpawn2D(
  outline: { x: number; y: number }[],
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number },
  colliders: Collider2D[],
  playerRadius: number,
): { x: number; z: number } {
  const cx = outline.reduce((s, pt) => s + pt.x, 0) / outline.length
  const cz = outline.reduce((s, pt) => s + pt.y, 0) / outline.length
  const arch = colliders.filter((c) => isArchitectureCollider(c.id))

  const fits = (x: number, z: number): boolean => {
    if (!pointInPolygon2D(x, z, outline)) return false
    if (x < bounds.minX || x > bounds.maxX || z < bounds.minZ || z > bounds.maxZ) return false
    for (const c of arch) {
      if (colliderOverlapsPoint(c, x, z, playerRadius * 1.05)) return false
    }
    return true
  }

  if (fits(cx, cz)) return { x: cx, z: cz }

  const span = Math.max(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ)
  for (let ring = 1; ring <= 14; ring++) {
    const r = span * 0.035 * ring
    for (let i = 0; i < 20; i++) {
      const ang = (i / 20) * Math.PI * 2
      const x = cx + Math.cos(ang) * r
      const z = cz + Math.sin(ang) * r
      if (fits(x, z)) return { x, z }
    }
  }

  return { x: cx, z: cz }
}

function orientedCorners(
  cx: number,
  cz: number,
  hw: number,
  hd: number,
  rotY: number,
): { x: number; z: number }[] {
  const cos = Math.cos(rotY)
  const sin = Math.sin(rotY)
  const pts = [
    { lx: hw, lz: hd },
    { lx: -hw, lz: hd },
    { lx: -hw, lz: -hd },
    { lx: hw, lz: -hd },
  ]
  return pts.map(({ lx, lz }) => ({
    x: cx + lx * cos - lz * sin,
    z: cz + lx * sin + lz * cos,
  }))
}

function polygonCentroid(poly: { x: number; y: number }[]): { x: number; z: number } {
  const x = poly.reduce((s, pt) => s + pt.x, 0) / poly.length
  const z = poly.reduce((s, pt) => s + pt.y, 0) / poly.length
  return { x, z }
}

/** Keep an oriented footprint fully inside a polygon (for grabbed boxes/fixtures). */
export function constrainPlacedObject2D(
  p: { x: number; z: number },
  outline: { x: number; y: number }[],
  hw: number,
  hd: number,
  rotY: number,
  colliders: Collider2D[],
  skipId?: string,
): void {
  const centroid = polygonCentroid(outline)

  for (let iter = 0; iter < 16; iter++) {
    const corners = orientedCorners(p.x, p.z, hw, hd, rotY)
    let outside = false
    for (const c of corners) {
      if (!pointInPolygon2D(c.x, c.z, outline)) {
        outside = true
        break
      }
    }
    if (!outside) break
    p.x += (centroid.x - p.x) * 0.12
    p.z += (centroid.z - p.z) * 0.12
  }

  const objectColliders = colliders.filter(
    (c) => c.id !== skipId && !isArchitectureCollider(c.id),
  )
  for (let pass = 0; pass < 4; pass++) {
    resolveCollisions2D(p, objectColliders, Math.max(hw, hd) * 0.15, skipId)
    const corners = orientedCorners(p.x, p.z, hw, hd, rotY)
    let outside = false
    for (const c of corners) {
      if (!pointInPolygon2D(c.x, c.z, outline)) {
        outside = true
        break
      }
    }
    if (!outside) break
    p.x += (centroid.x - p.x) * 0.1
    p.z += (centroid.z - p.z) * 0.1
  }
}

/** Push a walking point out of every collider it overlaps. */
export function resolveCollisions2D(
  p: { x: number; z: number },
  colliders: Collider2D[],
  r: number,
  skipId?: string,
): void {
  for (const c of colliders) {
    if (skipId && c.id === skipId) continue
    const dx = p.x - c.cx
    const dz = p.z - c.cz
    const cos = Math.cos(c.rotY)
    const sin = Math.sin(c.rotY)
    let lx = dx * cos + dz * sin
    let lz = -dx * sin + dz * cos
    const px = c.hw + r - Math.abs(lx)
    const pz = c.hd + r - Math.abs(lz)
    if (px <= 0 || pz <= 0) continue
    if (px < pz) lx += (lx >= 0 ? 1 : -1) * px
    else lz += (lz >= 0 ? 1 : -1) * pz
    p.x = c.cx + lx * cos - lz * sin
    p.z = c.cz + lx * sin + lz * cos
  }
}

/** Ray-cast point-in-polygon test on the XZ ground plane (outline uses `.y` as Z). */
export function pointInPolygon2D(
  x: number,
  z: number,
  poly: { x: number; y: number }[],
): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i]!.x
    const zi = poly[i]!.y
    const xj = poly[j]!.x
    const zj = poly[j]!.y
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) {
      inside = !inside
    }
  }
  return inside
}

/** Keep a walking point inside the room outline and out of colliders. */
export function constrainInsideRoom2D(
  p: { x: number; z: number },
  outline: { x: number; y: number }[],
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number },
  colliders: Collider2D[],
  radius: number,
  skipId?: string,
): void {
  if (!pointInPolygon2D(p.x, p.z, outline)) {
    const cx = outline.reduce((s, pt) => s + pt.x, 0) / outline.length
    const cz = outline.reduce((s, pt) => s + pt.y, 0) / outline.length
    let placed = false
    for (let t = 0.02; t <= 1; t += 0.02) {
      const tx = p.x + (cx - p.x) * t
      const tz = p.z + (cz - p.z) * t
      if (pointInPolygon2D(tx, tz, outline)) {
        p.x = tx
        p.z = tz
        placed = true
        break
      }
    }
    if (!placed) {
      p.x = cx
      p.z = cz
    }
  }

  p.x = Math.min(bounds.maxX, Math.max(bounds.minX, p.x))
  p.z = Math.min(bounds.maxZ, Math.max(bounds.minZ, p.z))

  resolveCollisions2D(p, colliders, radius, skipId)
}

/** Add a thin wall segment collider aligned to an edge from a → b. */
export function pushWallSegmentCollider(
  colliders: Collider2D[],
  ax: number,
  az: number,
  bx: number,
  bz: number,
  thickness: number,
  id?: string,
): void {
  const len = Math.hypot(bx - ax, bz - az)
  if (len < 1e-6) return
  colliders.push({
    id,
    cx: (ax + bx) / 2,
    cz: (az + bz) / 2,
    hw: len / 2,
    hd: thickness / 2,
    rotY: -Math.atan2(bz - az, bx - ax),
  })
}
