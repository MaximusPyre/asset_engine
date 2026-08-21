import * as THREE from 'three'
import type { GardenPlant, GardenPlantKind } from '@/types'

/**
 * "Manticore World" scene dressing — the shared aesthetic layer for every
 * 3D view: gradient sky dome with a sun and drifting clouds, warm two-tone
 * lighting, and a floating grass island the floor sits on. Pulled out of the
 * walkthrough so the room walk, the building world, and tours all share one
 * look.
 */

export interface Dressing {
  /** Per-frame animation: cloud drift, rocks, sky follow. */
  update: (dt: number, camera?: THREE.Vector3) => void
}

/* ------------------------------- textures ------------------------------- */

function gradientTexture(stops: [number, string][]): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 4
  canvas.height = 256
  const ctx = canvas.getContext('2d')!
  const grad = ctx.createLinearGradient(0, 0, 0, 256)
  for (const [at, color] of stops) grad.addColorStop(at, color)
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, 4, 256)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function cloudTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 128
  const ctx = canvas.getContext('2d')!
  // A few overlapping soft blobs read as a cartoon cloud.
  const blobs = [
    [70, 80, 42], [120, 64, 52], [180, 82, 40], [100, 92, 36], [150, 92, 38],
  ] as const
  for (const [x, y, r] of blobs) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r)
    g.addColorStop(0, 'rgba(255,255,255,0.95)')
    g.addColorStop(0.75, 'rgba(255,255,255,0.55)')
    g.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, 256, 128)
  }
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function sunTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 128
  canvas.height = 128
  const ctx = canvas.getContext('2d')!
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
  g.addColorStop(0, 'rgba(255,250,225,1)')
  g.addColorStop(0.3, 'rgba(255,238,170,0.9)')
  g.addColorStop(1, 'rgba(255,238,170,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 128, 128)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/* -------------------------------- plants -------------------------------- */

export const PLANT_DEFS: Record<
  GardenPlantKind,
  {
    emoji: string
    label: string
    costCoins: number
    /** Coins gained when harvested fully grown — always > cost, so a tended
     *  garden is a renewable (slow) coin farm. */
    harvestCoins: number
    growMs: number
    colors: string[]
  }
> = {
  flower: {
    emoji: '🌼', label: 'Flower', costCoins: 25, harvestCoins: 40,
    growMs: 30 * 60_000, // blooms in 30 min
    colors: ['#f472b6', '#fbbf24', '#f87171', '#a78bfa', '#fb923c', '#f9fafb'],
  },
  bush: {
    emoji: '🪴', label: 'Bush', costCoins: 60, harvestCoins: 100,
    growMs: 4 * 3_600_000, // fills out in 4 h
    colors: ['#22c55e', '#16a34a', '#4ade80'],
  },
  tree: {
    emoji: '🌳', label: 'Tree', costCoins: 150, harvestCoins: 260,
    growMs: 24 * 3_600_000, // a real tree takes a day
    colors: ['#16a34a', '#15803d', '#65a30d'],
  },
}

/** 0..1 growth from planting time; eases out so early growth feels fast. */
export function plantGrowth(plant: GardenPlant): number {
  const t = (Date.now() - plant.plantedAt) / PLANT_DEFS[plant.kind].growMs
  return Math.min(1, Math.max(0.05, 1 - Math.pow(1 - Math.min(1, t), 2)))
}

/** Fully grown = harvestable. */
export function plantReady(plant: GardenPlant): boolean {
  return Date.now() - plant.plantedAt >= PLANT_DEFS[plant.kind].growMs
}

/**
 * Low-poly plant mesh at a growth stage. Sprouts (<30%) render as a tiny
 * green shoot whatever the kind — coming back later to a grown garden is
 * the payoff.
 */
export function makePlantMesh(kind: GardenPlantKind, growth: number, color: string, s: number): THREE.Group {
  const g = new THREE.Group()
  const grown = growth >= 0.3

  if (!grown) {
    const shoot = new THREE.Mesh(
      new THREE.ConeGeometry(s * 0.06, s * 0.22, 5),
      new THREE.MeshLambertMaterial({ color: 0x65d06e }),
    )
    shoot.position.y = s * 0.11
    g.add(shoot)
    return g
  }

  const k = 0.3 + growth * 0.7 // grown plants still scale up a bit with age

  if (kind === 'flower') {
    const stem = new THREE.Mesh(
      new THREE.CylinderGeometry(s * 0.018, s * 0.026, s * 0.5 * k, 5),
      new THREE.MeshLambertMaterial({ color: 0x3f9d4a }),
    )
    stem.position.y = s * 0.25 * k
    g.add(stem)
    const bloom = new THREE.Mesh(
      new THREE.IcosahedronGeometry(s * 0.12 * k, 0),
      new THREE.MeshLambertMaterial({ color }),
    )
    bloom.position.y = s * 0.52 * k
    g.add(bloom)
    const heart = new THREE.Mesh(
      new THREE.SphereGeometry(s * 0.05 * k, 6, 6),
      new THREE.MeshLambertMaterial({ color: 0xfde047 }),
    )
    heart.position.y = s * 0.52 * k
    heart.position.z = s * 0.08 * k
    g.add(heart)
  } else if (kind === 'bush') {
    const blobs = [
      [0, 0.16, 0, 0.2], [0.12, 0.12, 0.06, 0.14], [-0.11, 0.12, -0.04, 0.13],
    ] as const
    for (const [x, y, z, r] of blobs) {
      const blob = new THREE.Mesh(
        new THREE.IcosahedronGeometry(s * r * k, 1),
        new THREE.MeshLambertMaterial({ color }),
      )
      blob.position.set(s * x * k, s * y * k, s * z * k)
      g.add(blob)
    }
  } else {
    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(s * 0.05, s * 0.08, s * 0.55 * k, 6),
      new THREE.MeshLambertMaterial({ color: 0x8a5a33 }),
    )
    trunk.position.y = s * 0.27 * k
    g.add(trunk)
    const canopy = new THREE.Mesh(
      new THREE.IcosahedronGeometry(s * 0.3 * k, 1),
      new THREE.MeshLambertMaterial({ color }),
    )
    canopy.position.y = s * 0.68 * k
    g.add(canopy)
    const canopy2 = new THREE.Mesh(
      new THREE.IcosahedronGeometry(s * 0.18 * k, 1),
      new THREE.MeshLambertMaterial({ color }),
    )
    canopy2.position.set(s * 0.16 * k, s * 0.52 * k, s * 0.1 * k)
    g.add(canopy2)
  }
  return g
}

/* ------------------------------ the dressing ----------------------------- */

export interface DressOptions {
  /** Scene scale unit (max of map W/H). */
  S: number
  /** Island plate bounds in world units. */
  minX: number
  maxX: number
  minZ: number
  maxZ: number
  /** Skip the decorative ring of wild grass/flowers (world page plants its own). */
  sparse?: boolean
}

/**
 * Sky + lights + floating island. Replaces the flat background, ambient
 * light and ground-circle the walkthrough used to have.
 */
export function dressWorld(scene: THREE.Scene, opts: DressOptions): Dressing {
  const { S, minX, maxX, minZ, maxZ } = opts
  const cx = (minX + maxX) / 2
  const cz = (minZ + maxZ) / 2
  const updates: ((dt: number) => void)[] = []

  /* Sky dome — centered on camera (no offset) so you never see a faceted disk. */
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(S * 80, 32, 24),
    new THREE.MeshBasicMaterial({
      map: gradientTexture([
        [0, '#4f9be8'],
        [0.45, '#8ec3f2'],
        [0.62, '#d9edfb'],
        [1, '#eef7fd'],
      ]),
      side: THREE.BackSide,
      fog: false,
      depthWrite: false,
    }),
  )
  sky.frustumCulled = false
  sky.renderOrder = -1000
  sky.position.set(cx, S * 2, cz)
  scene.add(sky)
  scene.background = new THREE.Color(0xd9edfb)
  scene.fog = new THREE.Fog(0xd9edfb, S * 4, S * 14)

  /* Sun glow — depth-tested so it doesn't HUD-stick to the camera. */
  const sunSprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: sunTexture(),
      transparent: true,
      fog: false,
      depthWrite: false,
      depthTest: true,
    }),
  )
  sunSprite.scale.set(S * 0.28, S * 0.28, 1)
  sunSprite.position.set(cx + S * 2.6, S * 3.2, cz - S * 2.2)
  scene.add(sunSprite)

  scene.add(new THREE.HemisphereLight(0xbfdcff, 0x9a8a6a, 0.85))
  const sun = new THREE.DirectionalLight(0xfff1d6, 1.25)
  sun.position.set(cx + S * 0.9, S * 1.6, cz - S * 0.7)
  scene.add(sun)
  scene.add(new THREE.AmbientLight(0xffffff, 0.22))

  /* Clouds drifting in a slow ring. */
  const cloudTex = cloudTexture()
  const clouds: { sprite: THREE.Sprite; angle: number; radius: number; h: number; speed: number }[] = []
  for (let i = 0; i < 9; i++) {
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: cloudTex, transparent: true, opacity: 0.85, fog: false, depthWrite: false,
      }),
    )
    const w = S * (0.9 + Math.random() * 1.4)
    sprite.scale.set(w, w * 0.45, 1)
    clouds.push({
      sprite,
      angle: Math.random() * Math.PI * 2,
      radius: S * (2.2 + Math.random() * 3),
      h: S * (1.4 + Math.random() * 1.6),
      speed: 0.008 + Math.random() * 0.014,
    })
    scene.add(sprite)
  }
  updates.push((dt) => {
    for (const c of clouds) {
      c.angle += c.speed * dt
      c.sprite.position.set(
        cx + Math.cos(c.angle) * c.radius,
        c.h,
        cz + Math.sin(c.angle) * c.radius,
      )
    }
  })

  /* Floating island: grass plate w/ lip, dirt cliff tapering to a point. */
  const m = S * 0.55 // grass margin around the floor
  const gw = maxX - minX + m * 2
  const gd = maxZ - minZ + m * 2
  const lip = S * 0.04

  const grassShape = new THREE.Shape()
  const r = Math.min(gw, gd) * 0.18 // rounded corners
  const x0 = minX - m, z0 = minZ - m, x1 = maxX + m, z1 = maxZ + m
  grassShape.moveTo(x0 + r, z0)
  grassShape.lineTo(x1 - r, z0); grassShape.quadraticCurveTo(x1, z0, x1, z0 + r)
  grassShape.lineTo(x1, z1 - r); grassShape.quadraticCurveTo(x1, z1, x1 - r, z1)
  grassShape.lineTo(x0 + r, z1); grassShape.quadraticCurveTo(x0, z1, x0, z1 - r)
  grassShape.lineTo(x0, z0 + r); grassShape.quadraticCurveTo(x0, z0, x0 + r, z0)

  const grassGeo = new THREE.ExtrudeGeometry(grassShape, {
    depth: lip,
    bevelEnabled: true,
    bevelSize: lip * 0.35,
    bevelThickness: lip * 0.2,
  })
  grassGeo.rotateX(Math.PI / 2)
  const grass = new THREE.Mesh(
    grassGeo,
    new THREE.MeshLambertMaterial({ color: 0x6fbf57 }),
  )
  grass.position.y = -0.004 * S
  scene.add(grass)

  const grassDark = new THREE.Mesh(
    grassGeo.clone(),
    new THREE.MeshLambertMaterial({ color: 0x4a8f3c }),
  )
  grassDark.position.y = -lip * 0.85 - 0.004 * S
  grassDark.scale.set(0.992, 0.992, 1)
  scene.add(grassDark)

  // Dirt cliff: lathe from the island edge down to a point.
  const cliffR = Math.max(gw, gd) * 0.62
  const profile = [
    new THREE.Vector2(cliffR, 0),
    new THREE.Vector2(cliffR * 0.82, -S * 0.22),
    new THREE.Vector2(cliffR * 0.5, -S * 0.55),
    new THREE.Vector2(cliffR * 0.18, -S * 0.85),
    new THREE.Vector2(0.001, -S * 1.05),
  ]
  const cliff = new THREE.Mesh(
    new THREE.LatheGeometry(profile, 32),
    new THREE.MeshLambertMaterial({ color: 0x7a5538, flatShading: true }),
  )
  cliff.position.set(cx, -lip - 0.004 * S, cz)
  scene.add(cliff)

  // Bottom cap at the cliff tip — buried well below walk height (no center-of-screen disk).
  const cliffCap = new THREE.Mesh(
    new THREE.CircleGeometry(cliffR * 0.12, 24),
    new THREE.MeshLambertMaterial({ color: 0x3d2a1c, side: THREE.DoubleSide }),
  )
  cliffCap.rotateX(-Math.PI / 2)
  cliffCap.position.set(cx, -S * 1.06 - lip, cz)
  scene.add(cliffCap)

  // Soft shadow under the floating island.
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(cliffR * 0.72, 32),
    new THREE.MeshBasicMaterial({ color: 0x2a4a2a, transparent: true, opacity: 0.18 }),
  )
  shadow.rotateX(-Math.PI / 2)
  shadow.position.set(cx, -S * 1.08 - lip, cz)
  scene.add(shadow)

  /* Tiny floating rocks below — slow bob sells the "floating" fantasy. */
  const rocks: { mesh: THREE.Mesh; baseY: number; phase: number }[] = []
  for (let i = 0; i < 3; i++) {
    const rockR = S * (0.06 + Math.random() * 0.08)
    const rock = new THREE.Mesh(
      new THREE.DodecahedronGeometry(rockR, 0),
      new THREE.MeshLambertMaterial({ color: 0x7d6a55, flatShading: true }),
    )
    const angle = (i / 3) * Math.PI * 2 + 0.6
    const baseY = -S * (0.35 + Math.random() * 0.4)
    rock.position.set(
      cx + Math.cos(angle) * cliffR * (1.15 + Math.random() * 0.3),
      baseY,
      cz + Math.sin(angle) * cliffR * (1.15 + Math.random() * 0.3),
    )
    rocks.push({ mesh: rock, baseY, phase: Math.random() * Math.PI * 2 })
    scene.add(rock)
  }
  let t = 0
  updates.push((dt) => {
    t += dt
    for (const rk of rocks) {
      rk.mesh.position.y = rk.baseY + Math.sin(t * 0.6 + rk.phase) * S * 0.02
      rk.mesh.rotation.y += dt * 0.05
    }
  })

  /* Wild grass tufts + a couple of trees on the apron (skippable). */
  if (!opts.sparse) {
    const seeded = (n: number) => {
      // Deterministic per-index so rebuilds don't reshuffle the lawn.
      const v = Math.sin(n * 127.1 + 311.7) * 43758.5453
      return v - Math.floor(v)
    }
    for (let i = 0; i < 26; i++) {
      const side = i % 4
      const along = seeded(i * 2)
      const out = m * (0.18 + seeded(i * 2 + 1) * 0.72)
      let px = 0, pz = 0
      if (side === 0) { px = x0 + along * gw; pz = minZ - out }
      else if (side === 1) { px = x0 + along * gw; pz = maxZ + out }
      else if (side === 2) { px = minX - out; pz = z0 + along * gd }
      else { px = maxX + out; pz = z0 + along * gd }

      const tuft = new THREE.Mesh(
        new THREE.ConeGeometry(S * 0.018, S * 0.07, 4),
        new THREE.MeshLambertMaterial({ color: i % 3 === 0 ? 0x57a84c : 0x7ccb63 }),
      )
      tuft.position.set(px, S * 0.03, pz)
      tuft.rotation.y = seeded(i * 3) * Math.PI
      scene.add(tuft)
    }
    // Two corner trees frame the scene.
    const corners = [
      [minX - m * 0.55, minZ - m * 0.55],
      [maxX + m * 0.6, maxZ + m * 0.5],
    ] as const
    corners.forEach(([px, pz], i) => {
      const tree = makePlantMesh('tree', 1, i === 0 ? '#2f9e44' : '#56a32b', S * 0.8)
      tree.position.set(px, 0, pz)
      scene.add(tree)
    })
  }

  return {
    update: (dt, camera) => {
      if (camera) sky.position.copy(camera)
      for (const u of updates) u(dt)
    },
  }
}
