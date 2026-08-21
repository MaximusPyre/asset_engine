import * as THREE from 'three'
import type { DressOptions, Dressing } from '@/features/rooms/worldDressing'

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

function starTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 512
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, 512, 512)
  for (let i = 0; i < 900; i++) {
    const x = Math.random() * 512
    const y = Math.random() * 512
    const r = Math.random() * 1.8 + 0.2
    const a = 0.3 + Math.random() * 0.7
    ctx.fillStyle = `rgba(255,255,255,${a})`
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  return tex
}

/**
 * Cosmic habitat dressing — deep space starfield, nebula dome, floating
 * station platform with emissive rim. Replaces the grass island aesthetic.
 */
export function dressCosmicWorld(scene: THREE.Scene, opts: DressOptions): Dressing {
  const { S, minX, maxX, minZ, maxZ } = opts
  const cx = (minX + maxX) / 2
  const cz = (minZ + maxZ) / 2
  const updates: ((dt: number, camera?: THREE.Vector3) => void)[] = []

  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(S * 90, 48, 32),
    new THREE.MeshBasicMaterial({
      map: gradientTexture([
        [0, '#020617'],
        [0.35, '#0f172a'],
        [0.55, '#1e1b4b'],
        [0.72, '#312e81'],
        [0.88, '#4c1d95'],
        [1, '#1e293b'],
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

  const stars = new THREE.Mesh(
    new THREE.SphereGeometry(S * 85, 32, 24),
    new THREE.MeshBasicMaterial({
      map: starTexture(),
      transparent: true,
      opacity: 0.85,
      side: THREE.BackSide,
      fog: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  )
  stars.frustumCulled = false
  stars.renderOrder = -999
  stars.position.copy(sky.position)
  scene.add(stars)

  scene.background = new THREE.Color(0x020617)
  scene.fog = new THREE.FogExp2(0x0f172a, 1 / (S * 18))

  scene.add(new THREE.HemisphereLight(0x6366f1, 0x0f172a, 0.55))
  const starLight = new THREE.DirectionalLight(0xc7d2fe, 1.1)
  starLight.position.set(cx + S * 1.2, S * 2.5, cz - S * 0.8)
  scene.add(starLight)
  scene.add(new THREE.AmbientLight(0x312e81, 0.35))

  const rimLight = new THREE.PointLight(0x22d3ee, 0.8, S * 8)
  rimLight.position.set(cx, S * 0.15, cz)
  scene.add(rimLight)

  const m = S * 0.55
  const gw = maxX - minX + m * 2
  const gd = maxZ - minZ + m * 2
  const lip = S * 0.035

  const deckShape = new THREE.Shape()
  const x0 = minX - m
  const z0 = minZ - m
  const x1 = maxX + m
  const z1 = maxZ + m
  const r = Math.min(gw, gd) * 0.12
  deckShape.moveTo(x0 + r, z0)
  deckShape.lineTo(x1 - r, z0)
  deckShape.quadraticCurveTo(x1, z0, x1, z0 + r)
  deckShape.lineTo(x1, z1 - r)
  deckShape.quadraticCurveTo(x1, z1, x1 - r, z1)
  deckShape.lineTo(x0 + r, z1)
  deckShape.quadraticCurveTo(x0, z1, x0, z1 - r)
  deckShape.lineTo(x0, z0 + r)
  deckShape.quadraticCurveTo(x0, z0, x0 + r, z0)

  const deckGeo = new THREE.ExtrudeGeometry(deckShape, {
    depth: lip,
    bevelEnabled: true,
    bevelSize: lip * 0.4,
    bevelThickness: lip * 0.25,
  })
  deckGeo.rotateX(Math.PI / 2)

  const deck = new THREE.Mesh(
    deckGeo,
    new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      metalness: 0.65,
      roughness: 0.35,
      emissive: 0x0e7490,
      emissiveIntensity: 0.08,
    }),
  )
  deck.position.y = -0.004 * S
  scene.add(deck)

  const ringGeo = new THREE.TorusGeometry(Math.max(gw, gd) * 0.48, S * 0.012, 8, 64)
  const ring = new THREE.Mesh(
    ringGeo,
    new THREE.MeshStandardMaterial({
      color: 0x22d3ee,
      emissive: 0x06b6d4,
      emissiveIntensity: 0.9,
      metalness: 0.8,
      roughness: 0.2,
      transparent: true,
      opacity: 0.85,
    }),
  )
  ring.rotateX(Math.PI / 2)
  ring.position.set(cx, lip * 0.5, cz)
  scene.add(ring)

  const underside = new THREE.Mesh(
    new THREE.ConeGeometry(Math.max(gw, gd) * 0.35, S * 0.9, 6),
    new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      emissive: 0x6366f1,
      emissiveIntensity: 0.15,
      metalness: 0.5,
      roughness: 0.6,
      flatShading: true,
    }),
  )
  underside.position.set(cx, -S * 0.45 - lip, cz)
  scene.add(underside)

  let drift = 0
  updates.push((dt, camera) => {
    drift += dt * 0.04
    ring.rotation.z = drift * 0.15
    underside.rotation.y = drift * 0.08
    if (camera) {
      sky.position.set(camera.x, S * 2, camera.z)
      stars.position.copy(sky.position)
    }
  })

  return {
    update: (dt, camera) => {
      for (const fn of updates) fn(dt, camera)
    },
  }
}
