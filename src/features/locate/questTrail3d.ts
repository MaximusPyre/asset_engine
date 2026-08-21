import * as THREE from 'three'
import type { Collider2D } from '@/features/mapping/collision2d'
import { isArchitectureCollider } from '@/features/mapping/collision2d'

export interface QuestGuide3D {
  root: THREE.Group
  setActive(active: boolean): void
  setTarget(x: number, z: number): void
  update(opts: {
    playerX: number
    playerZ: number
    eyeH: number
    refS: number
    t: number
    colliders?: Collider2D[]
  }): { distanceM: number; arrived: boolean; progress: number }
  dispose(): void
}

interface ArrowSlot {
  mesh: THREE.Mesh
  kind: 'trail' | 'lead'
}

const MAX_ARROWS = 28
const ARRIVAL_FRAC = 0.09

function metersFromRef(dist: number, refS: number): number {
  return (dist / Math.max(refS, 1)) * 8
}

function pointBlocked(x: number, z: number, colliders: Collider2D[], pad: number): boolean {
  for (const c of colliders) {
    if (!isArchitectureCollider(c.id)) continue
    const dx = x - c.cx
    const dz = z - c.cz
    const cos = Math.cos(c.rotY)
    const sin = Math.sin(c.rotY)
    const lx = dx * cos + dz * sin
    const lz = -dx * sin + dz * cos
    if (Math.abs(lx) <= c.hw + pad && Math.abs(lz) <= c.hd + pad) return true
  }
  return false
}

function makeChevronMesh(refS: number): THREE.Mesh {
  const w = refS * 0.055
  const h = refS * 0.038
  const shape = new THREE.Shape()
  shape.moveTo(-w * 0.5, 0)
  shape.lineTo(0, h)
  shape.lineTo(w * 0.5, 0)
  shape.lineTo(w * 0.28, -h * 0.22)
  shape.lineTo(0, h * 0.42)
  shape.lineTo(-w * 0.28, -h * 0.22)
  shape.closePath()
  const geo = new THREE.ShapeGeometry(shape)
  geo.rotateX(-Math.PI / 2)
  const mat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
    side: THREE.DoubleSide,
  })
  return new THREE.Mesh(geo, mat)
}

function makeBeacon(refS: number, wallH: number): THREE.Group {
  const g = new THREE.Group()

  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xfbbf24,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
  })
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(refS * 0.012, refS * 0.022, wallH * 1.65, 12, 1, true),
    beamMat,
  )
  beam.position.y = wallH * 0.82
  g.add(beam)

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(refS * 0.028, refS * 0.048, 32),
    new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.7,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  )
  ring.rotation.x = -Math.PI / 2
  ring.position.y = refS * 0.004
  g.add(ring)

  const diamond = new THREE.Mesh(
    new THREE.OctahedronGeometry(refS * 0.035, 0),
    new THREE.MeshBasicMaterial({ color: 0xfde68a, transparent: true, opacity: 0.95 }),
  )
  diamond.position.y = wallH * 1.55
  g.add(diamond)

  g.userData = { beamMat, ring, diamond, beam }
  return g
}

/** In-world quest trail: ground chevrons + destination beacon. */
export function createQuestGuide3D(
  scene: THREE.Scene,
  refS: number,
  wallH: number,
): QuestGuide3D {
  const root = new THREE.Group()
  root.visible = false
  scene.add(root)

  const trail = new THREE.Group()
  root.add(trail)

  const arrows: ArrowSlot[] = []
  for (let i = 0; i < MAX_ARROWS; i++) {
    const m = makeChevronMesh(refS)
    m.visible = false
    trail.add(m)
    arrows.push({ mesh: m, kind: 'trail' })
  }

  const leadArrow = makeChevronMesh(refS)
  leadArrow.scale.setScalar(1.35)
  leadArrow.visible = false
  trail.add(leadArrow)
  arrows.push({ mesh: leadArrow, kind: 'lead' })

  const pathRibbonMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
    side: THREE.DoubleSide,
  })
  const pathRibbon = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), pathRibbonMat)
  pathRibbon.rotation.x = -Math.PI / 2
  pathRibbon.visible = false
  trail.add(pathRibbon)

  const beacon = makeBeacon(refS, wallH)
  root.add(beacon)

  let targetX = 0
  let targetZ = 0
  let startDist = 1

  const setActive = (active: boolean) => {
    root.visible = active
  }

  const setTarget = (x: number, z: number) => {
    targetX = x
    targetZ = z
    beacon.position.set(x, 0, z)
  }

  const update = (opts: {
    playerX: number
    playerZ: number
    eyeH: number
    refS: number
    t: number
    colliders?: Collider2D[]
  }): { distanceM: number; arrived: boolean; progress: number } => {
    if (!root.visible) return { distanceM: 0, arrived: false, progress: 0 }

    const { playerX, playerZ, eyeH, refS: rs, t, colliders = [] } = opts
    const dx = targetX - playerX
    const dz = targetZ - playerZ
    const dist = Math.hypot(dx, dz)
    const distM = metersFromRef(dist, rs)
    const arrived = dist < rs * ARRIVAL_FRAC

    if (startDist < rs * 0.05 || dist > startDist * 0.98) startDist = dist
    const progress = Math.min(1, Math.max(0, 1 - dist / Math.max(startDist, rs * 0.15)))

    const yaw = Math.atan2(dx, dz)
    const spacing = rs * 0.13
    const lead = rs * 0.18
    const pad = rs * 0.02
    const floorY = eyeH * 0.02 + rs * 0.003

    let ai = 0
    const trailMeshes = arrows.filter((a) => a.kind === 'trail')
    if (dist > spacing * 0.6) {
      const steps = Math.min(trailMeshes.length, Math.max(2, Math.ceil((dist - lead) / spacing)))
      for (let i = 0; i < steps && ai < trailMeshes.length; i++) {
        const along = lead + (i + 1) * ((dist - lead * 1.2) / (steps + 0.5))
        if (along >= dist - rs * 0.06) break
        const tAlong = along / dist
        const px = playerX + dx * tAlong
        const pz = playerZ + dz * tAlong
        if (pointBlocked(px, pz, colliders, pad)) continue

        const mesh = trailMeshes[ai]!.mesh
        mesh.visible = true
        mesh.position.set(
          px,
          floorY + Math.sin(t * 5.5 + i * 0.65) * rs * 0.012,
          pz,
        )
        mesh.rotation.y = yaw
        const fade = 0.35 + 0.65 * (i / Math.max(steps - 1, 1))
        const mat = mesh.material as THREE.MeshBasicMaterial
        mat.opacity = 0.45 + fade * 0.5 + Math.sin(t * 4 + i) * 0.08
        mat.color.setHex(i >= steps - 2 ? 0xfbbf24 : 0x38bdf8)
        const s = 0.85 + Math.sin(t * 3.2 + i * 0.4) * 0.12
        mesh.scale.setScalar(s)
        ai++
      }
    }
    for (let j = ai; j < trailMeshes.length; j++) trailMeshes[j]!.mesh.visible = false

    if (!arrived && dist > rs * 0.15) {
      const leadDist = Math.min(rs * 0.42, dist * 0.35)
      const lx = playerX + (dx / dist) * leadDist
      const lz = playerZ + (dz / dist) * leadDist
      leadArrow.visible = true
      leadArrow.position.set(
        lx,
        eyeH * 0.28 + Math.sin(t * 5) * rs * 0.018,
        lz,
      )
      leadArrow.rotation.y = yaw
      const lmat = leadArrow.material as THREE.MeshBasicMaterial
      lmat.color.setHex(0x7dd3fc)
      lmat.opacity = 0.88 + Math.sin(t * 6) * 0.1
    } else {
      leadArrow.visible = false
    }

    if (dist > rs * 0.25 && ai >= 2) {
      pathRibbon.visible = true
      pathRibbon.position.set(
        (playerX + targetX) / 2,
        floorY * 0.5,
        (playerZ + targetZ) / 2,
      )
      pathRibbon.scale.set(dist * 0.92, rs * 0.09, 1)
      pathRibbon.rotation.y = yaw
      pathRibbonMat.opacity = 0.12 + Math.sin(t * 2) * 0.04
    } else {
      pathRibbon.visible = false
    }

    const ud = beacon.userData as {
      beamMat: THREE.MeshBasicMaterial
      ring: THREE.Mesh
      diamond: THREE.Mesh
    }
    const pulse = 1 + Math.sin(t * 4) * 0.15
    ud.ring.scale.setScalar(pulse)
    ud.beamMat.opacity = 0.32 + (Math.sin(t * 4) + 1) * 0.14
    ud.diamond.position.y = wallH * (1.52 + Math.sin(t * 2.4) * 0.07)
    ud.diamond.rotation.y = t * 1.6

    return { distanceM: distM, arrived, progress }
  }

  const dispose = () => {
    scene.remove(root)
    root.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose()
        const mats = Array.isArray(o.material) ? o.material : [o.material]
        for (const m of mats) m.dispose()
      }
    })
  }

  return { root, setActive, setTarget, update, dispose }
}
