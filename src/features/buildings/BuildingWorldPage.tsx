import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { db } from '@/db/database'
import { buildingsRepo, roomsRepo } from '@/db/repositories'
import { uuid } from '@/lib/ids'
import type { Building, Box, Fixture, GardenPlant, GardenPlantKind, Room } from '@/types'
import { PageLoader } from '@/components/ui/Spinner'
import { usePro } from '@/features/pro/ProContext'
import { useGame } from '@/features/game/useGame'
import { spendCoins, addBonusCoins, emitLoot } from '@/features/game/wallet'
import { floorStyle, type FloorStyleId } from '@/features/mapping/floorStyles'
import { fixtureSpec } from '@/features/mapping/fixtureCatalog'
import { containerEmoji } from '@/features/containers/containerTypes'
import { autoTileRect } from './layout'
import {
  dressWorld,
  makePlantMesh,
  plantGrowth,
  PLANT_DEFS,
  type Dressing,
} from '@/features/rooms/worldDressing'
import { getSavedSceneMode, saveSceneMode } from '@/features/rooms/sceneMode'
import { RARITY_INFO } from '@/features/decor/decorPacks'

/**
 * Manticore World — the whole building as one floating island. Every room
 * stands on the lawn where you placed it on the building map (upper floors
 * hover above, basements sit sunken), and the yard is yours to decorate:
 * plant flowers, bushes and trees with coins and watch them grow in real
 * time. Tap a room to walk inside it.
 */

type WorldMode = 'orbit' | 'walk'

interface WorldRefs {
  renderer: THREE.WebGLRenderer
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  orbit: OrbitControls
  dressing: Dressing
  tappables: THREE.Object3D[]
  ground: THREE.Object3D[]
  colliders: { cx: number; cz: number; hw: number; hd: number }[]
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number }
  eyeH: number
  speed: number
  center: THREE.Vector3
  W: number
  H: number
  S: number
}

const KIND_HEIGHT_DEFAULT = 0.5

function emojiTexture(emoji: string, cache: Map<string, THREE.Texture>): THREE.Texture {
  let tex = cache.get(emoji)
  if (!tex) {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 128
    const ctx = canvas.getContext('2d')!
    ctx.font = '96px serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(emoji, 64, 70)
    tex = new THREE.CanvasTexture(canvas)
    tex.colorSpace = THREE.SRGBColorSpace
    cache.set(emoji, tex)
  }
  return tex
}

function labelTexture(text: string): THREE.Texture {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 128
  const ctx = canvas.getContext('2d')!
  ctx.font = 'bold 52px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  // Pill behind the name keeps it readable against the sky.
  const w = Math.min(490, ctx.measureText(text).width + 60)
  ctx.fillStyle = 'rgba(15,23,42,0.72)'
  ctx.beginPath()
  ctx.roundRect(256 - w / 2, 22, w, 84, 42)
  ctx.fill()
  ctx.fillStyle = '#ffffff'
  ctx.fillText(text, 256, 66)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function buildWorld(
  host: HTMLDivElement,
  building: Building,
  rooms: Room[],
  fixtures: Fixture[],
  boxes: Box[],
  decorModels: Map<string, Blob>,
  objectUrls: string[],
): WorldRefs {
  const W = building.mapWidth
  const H = building.mapHeight
  const S = Math.max(W, H)
  const wallH = S * 0.055
  const eyeH = wallH * 0.62
  const emojiCache = new Map<string, THREE.Texture>()
  const loader = new GLTFLoader()

  const scene = new THREE.Scene()
  const dressing = dressWorld(scene, { S, minX: 0, maxX: W, minZ: 0, maxZ: H })

  const tappables: THREE.Object3D[] = []
  const ground: THREE.Object3D[] = []
  const colliders: { cx: number; cz: number; hw: number; hd: number }[] = []

  // Invisible plate over the whole island for plant-placement raycasts.
  const m = S * 0.55
  const plate = new THREE.Mesh(
    new THREE.PlaneGeometry(W + m * 2, H + m * 2).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ visible: false }),
  )
  plate.position.set(W / 2, 0.001 * S, H / 2)
  scene.add(plate)
  ground.push(plate)

  /* ------------------------------- rooms ------------------------------- */
  const fixturesByRoom = new Map<string, Fixture[]>()
  for (const f of fixtures) {
    ;(fixturesByRoom.get(f.roomId) ?? fixturesByRoom.set(f.roomId, []).get(f.roomId)!).push(f)
  }
  const boxesByRoom = new Map<string, Box[]>()
  for (const b of boxes) {
    if (b.roomId) {
      ;(boxesByRoom.get(b.roomId) ?? boxesByRoom.set(b.roomId, []).get(b.roomId)!).push(b)
    }
  }

  rooms.forEach((room, idx) => {
    const rect = room.buildingRect ?? autoTileRect(idx)
    const rx = rect.x * W
    const rz = rect.y * H
    const rw = rect.w * W
    const rd = rect.h * H
    const lvl = room.floor ?? 0
    const floorY = lvl * wallH * 1.35
    const style = floorStyle(room.floorStyle as FloorStyleId | undefined)
    const slabT = S * 0.006
    const userData = { roomId: room.id, label: room.name }

    // Floor slab.
    const slab = new THREE.Mesh(
      new THREE.BoxGeometry(rw, slabT, rd),
      new THREE.MeshLambertMaterial({ color: style.base }),
    )
    slab.position.set(rx + rw / 2, floorY + slabT / 2, rz + rd / 2)
    slab.userData = userData
    scene.add(slab)
    tappables.push(slab)

    // Hovering platform under upper floors / dark base under basements.
    if (lvl !== 0) {
      const pad = new THREE.Mesh(
        new THREE.BoxGeometry(rw * 1.04, slabT * 1.6, rd * 1.04),
        new THREE.MeshLambertMaterial({
          color: lvl > 0 ? 0xcbd5e1 : 0x64748b,
          transparent: true,
          opacity: 0.8,
        }),
      )
      pad.position.set(rx + rw / 2, floorY - slabT * 0.6, rz + rd / 2)
      scene.add(pad)
    }

    // Walls: tinted by the room color, translucent so contents tease through.
    const wallMat = new THREE.MeshLambertMaterial({
      color: new THREE.Color(room.color).lerp(new THREE.Color('#ffffff'), 0.55),
      transparent: true,
      opacity: 0.46,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
    const sides = [
      { len: rw, x: rx + rw / 2, z: rz, rot: 0 },
      { len: rw, x: rx + rw / 2, z: rz + rd, rot: 0 },
      { len: rd, x: rx, z: rz + rd / 2, rot: Math.PI / 2 },
      { len: rd, x: rx + rw, z: rz + rd / 2, rot: Math.PI / 2 },
    ]
    for (const side of sides) {
      const wall = new THREE.Mesh(new THREE.PlaneGeometry(side.len, wallH), wallMat)
      wall.position.set(side.x, floorY + wallH / 2, side.z)
      wall.rotation.y = side.rot
      wall.userData = userData
      scene.add(wall)
      tappables.push(wall)
    }
    // Ground-floor rooms are solid to the walking player (tap to enter).
    if (lvl === 0) {
      colliders.push(
        { cx: rx + rw / 2, cz: rz, hw: rw / 2, hd: S * 0.004 },
        { cx: rx + rw / 2, cz: rz + rd, hw: rw / 2, hd: S * 0.004 },
        { cx: rx, cz: rz + rd / 2, hw: S * 0.004, hd: rd / 2 },
        { cx: rx + rw, cz: rz + rd / 2, hw: S * 0.004, hd: rd / 2 },
      )
    }

    // Name banner.
    const banner = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: labelTexture(room.name), transparent: true, depthWrite: false }),
    )
    const bw = Math.max(rw * 0.8, S * 0.16)
    banner.scale.set(bw, bw * 0.25, 1)
    banner.position.set(rx + rw / 2, floorY + wallH * 1.35, rz + rd / 2)
    banner.userData = userData
    scene.add(banner)
    tappables.push(banner)

    // Furniture: scanned GLBs when available, else mini colored blocks.
    for (const f of fixturesByRoom.get(room.id) ?? []) {
      const spec = fixtureSpec(f.kind)
      const fx = rx + f.x * rw
      const fz = rz + f.y * rd
      const fw = f.w * rw
      const fd = f.h * rd
      const fh = wallH * KIND_HEIGHT_DEFAULT * 0.8

      if (f.model3d) {
        const url = URL.createObjectURL(f.model3d)
        objectUrls.push(url)
        const holder = new THREE.Group()
        holder.position.set(fx, floorY + slabT, fz)
        holder.rotation.y = (-f.rotation * Math.PI) / 180
        holder.userData = userData
        scene.add(holder)
        loader.load(url, (gltf) => {
          const obj = gltf.scene
          const bbox = new THREE.Box3().setFromObject(obj)
          const dims = bbox.getSize(new THREE.Vector3())
          const target = Math.max(fw, fd, fh)
          const sc = (target / Math.max(dims.x, dims.y, dims.z, 1e-6)) * (f.model3dScale ?? 1)
          obj.scale.setScalar(sc)
          const c = bbox.getCenter(new THREE.Vector3())
          obj.position.set(-c.x * sc, -bbox.min.y * sc, -c.z * sc)
          holder.add(obj)
        })
      } else {
        const block = new THREE.Mesh(
          new THREE.BoxGeometry(Math.max(fw, S * 0.004), fh, Math.max(fd, S * 0.004)),
          new THREE.MeshLambertMaterial({ color: spec.color }),
        )
        block.position.set(fx, floorY + slabT + fh / 2, fz)
        block.rotation.y = (-f.rotation * Math.PI) / 180
        block.userData = userData
        scene.add(block)
        tappables.push(block)
      }
    }

    // Containers: tiny cubes with their emoji floating above.
    for (const b of boxesByRoom.get(room.id) ?? []) {
      if (b.x == null || b.y == null) continue
      const size = Math.min(rw, rd) * 0.07 + S * 0.004
      const px = rx + b.x * rw
      const pz = rz + b.y * rd
      const cube = new THREE.Mesh(
        new THREE.BoxGeometry(size, size, size),
        new THREE.MeshLambertMaterial({ color: b.color || '#6366f1' }),
      )
      cube.position.set(px, floorY + slabT + size / 2, pz)
      cube.userData = userData
      scene.add(cube)
      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: emojiTexture(containerEmoji(b.containerType), emojiCache),
          transparent: true,
        }),
      )
      sprite.scale.set(size * 1.1, size * 1.1, 1)
      sprite.position.set(px, floorY + slabT + size * 1.35, pz)
      scene.add(sprite)
    }
  })

  /* ------------------------------- garden ------------------------------- */
  for (const plant of building.garden ?? []) {
    const userScale = plant.scale ?? 1
    // Gacha decor pieces render their actual AI-built model.
    const decorBlob = plant.decorId ? decorModels.get(plant.decorId) : undefined
    if (decorBlob) {
      const url = URL.createObjectURL(decorBlob)
      objectUrls.push(url)
      const holder = new THREE.Group()
      holder.position.set(plant.x * W, 0, plant.y * H)
      holder.userData = { decorPlantId: plant.id, decorId: plant.decorId }
      scene.add(holder)
      tappables.push(holder)
      const target = S * 0.16 * userScale
      loader.load(url, (gltf) => {
        const obj = gltf.scene
        const bbox = new THREE.Box3().setFromObject(obj)
        const dims = bbox.getSize(new THREE.Vector3())
        const scale = target / Math.max(dims.x, dims.y, dims.z, 1e-6)
        obj.scale.setScalar(scale)
        const center = bbox.getCenter(new THREE.Vector3())
        obj.position.set(-center.x * scale, -bbox.min.y * scale, -center.z * scale)
        holder.add(obj)
      })
      colliders.push({
        cx: plant.x * W,
        cz: plant.y * H,
        hw: S * 0.02 * userScale,
        hd: S * 0.02 * userScale,
      })
      continue
    }

    const def = PLANT_DEFS[plant.kind]
    const growth = plantGrowth(plant)
    const mesh = makePlantMesh(
      plant.kind,
      growth,
      plant.color ?? def.colors[0]!,
      S * (plant.kind === 'tree' ? 0.28 : plant.kind === 'bush' ? 0.16 : 0.1) * userScale,
    )
    mesh.position.set(plant.x * W, 0, plant.y * H)
    mesh.userData = { plantId: plant.id, kind: plant.kind, growth }
    scene.add(mesh)
    tappables.push(mesh)
    // Small collision so trees aren't walked through once grown.
    if (plant.kind === 'tree' && growth > 0.5) {
      colliders.push({ cx: plant.x * W, cz: plant.y * H, hw: S * 0.018, hd: S * 0.018 })
    }
  }

  /* ---------------------------- renderer/camera --------------------------- */
  const renderer = new THREE.WebGLRenderer({ antialias: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.setSize(host.clientWidth, host.clientHeight)
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.12
  host.appendChild(renderer.domElement)

  const camera = new THREE.PerspectiveCamera(
    60,
    host.clientWidth / host.clientHeight,
    S * 0.002,
    S * 14,
  )
  const center = new THREE.Vector3(W / 2, 0, H / 2)

  const orbit = new OrbitControls(camera, renderer.domElement)
  orbit.enableDamping = true
  orbit.dampingFactor = 0.08
  orbit.maxPolarAngle = Math.PI / 2 - 0.03
  orbit.minDistance = S * 0.2
  orbit.maxDistance = S * 3.2

  return {
    renderer,
    scene,
    camera,
    orbit,
    dressing,
    tappables,
    ground,
    colliders,
    bounds: {
      minX: -m * 0.85,
      maxX: W + m * 0.85,
      minZ: -m * 0.85,
      maxZ: H + m * 0.85,
    },
    eyeH,
    speed: S * 0.35,
    center,
    W,
    H,
    S,
  }
}

export function BuildingWorldPage() {
  const { buildingId } = useParams()
  const navigate = useNavigate()
  const { isPro, openPaywall } = usePro()
  const game = useGame()

  const building = useLiveQuery(
    () => (buildingId ? buildingsRepo.get(buildingId) : undefined),
    [buildingId],
  )
  const rooms = useLiveQuery(
    () => (buildingId ? roomsRepo.listByBuilding(buildingId) : []),
    [buildingId],
  )
  const fixtures = useLiveQuery(async () => {
    if (!rooms) return undefined
    const ids = rooms.map((r) => r.id)
    return ids.length ? db.fixtures.where('roomId').anyOf(ids).toArray() : []
  }, [rooms])
  const boxes = useLiveQuery(async () => {
    if (!rooms) return undefined
    const ids = rooms.map((r) => r.id)
    return ids.length ? db.boxes.where('roomId').anyOf(ids).toArray() : []
  }, [rooms])
  // Gacha decor placeable on the island (plants & exterior pieces).
  const islandDecor = useLiveQuery(
    () =>
      db.decor
        .where('stage')
        .equals('ready')
        .filter((d) => d.kind === 'plant' || d.kind === 'exterior')
        .toArray(),
    [],
  )

  const hostRef = useRef<HTMLDivElement>(null)
  const joyRef = useRef<HTMLDivElement>(null)
  const knobRef = useRef<HTMLDivElement>(null)
  const worldRef = useRef<WorldRefs | null>(null)
  const modeRef = useRef<WorldMode>(getSavedSceneMode())
  const yawRef = useRef(0)
  const pitchRef = useRef(-0.08)
  const moveRef = useRef({ x: 0, y: 0 })
  const lookPointer = useRef<{ id: number; x: number; y: number } | null>(null)
  const camSaveRef = useRef<{
    pos: THREE.Vector3
    yaw: number
    pitch: number
    target: THREE.Vector3
  } | null>(null)
  // Either a procedural plant kind, or "decor:<id>" for a gacha pull.
  const plantModeRef = useRef<GardenPlantKind | `decor:${string}` | null>(null)

  const [mode, setMode] = useState<WorldMode>(getSavedSceneMode())
  const [plantMode, setPlantMode] = useState<GardenPlantKind | `decor:${string}` | null>(null)
  const [selectedRoom, setSelectedRoom] = useState<{ id: string; label: string } | null>(null)
  const [selectedPlant, setSelectedPlant] = useState<{
    id: string
    label: string
    isDecor: boolean
    /** Fully grown plant — harvestable for coins. */
    ready?: boolean
    kind?: GardenPlantKind
  } | null>(null)
  const [decorSheet, setDecorSheet] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  plantModeRef.current = plantMode

  // Each decor piece is ONE object — it can only stand in one spot,
  // anywhere across all of your buildings.
  const allBuildings = useLiveQuery(() => db.buildings.toArray(), [])
  const placedDecorIds = new Set(
    (allBuildings ?? [])
      .flatMap((b) => b.garden ?? [])
      .map((p) => p.decorId)
      .filter((id): id is string => !!id),
  )

  useEffect(() => {
    if (!isPro) {
      openPaywall('ar-scan')
      navigate(-1)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPro])

  // Build / rebuild the world when data changes (garden growth included).
  useEffect(() => {
    const host = hostRef.current
    if (!host || !building || !rooms || !fixtures || !boxes) return

    const objectUrls: string[] = []
    const decorMap = new Map<string, Blob>()
    for (const d of islandDecor ?? []) if (d.model3d) decorMap.set(d.id, d.model3d)
    const refs = buildWorld(host, building, rooms, fixtures, boxes, decorMap, objectUrls)
    worldRef.current = refs

    const saved = camSaveRef.current
    if (saved) {
      refs.camera.position.copy(saved.pos)
      yawRef.current = saved.yaw
      pitchRef.current = saved.pitch
      if (modeRef.current === 'orbit') {
        refs.orbit.target.copy(saved.target)
        refs.orbit.update()
      } else {
        refs.orbit.enabled = false
        refs.camera.rotation.set(saved.pitch, saved.yaw, 0, 'YXZ')
      }
    } else if (modeRef.current === 'orbit') {
      refs.camera.position.set(refs.W / 2, refs.S * 0.9, refs.H * 1.7)
      refs.orbit.target.copy(refs.center)
      refs.orbit.update()
    } else {
      refs.orbit.enabled = false
      refs.camera.position.set(refs.W / 2, refs.eyeH, refs.H + refs.S * 0.35)
      refs.camera.rotation.set(pitchRef.current, yawRef.current, 0, 'YXZ')
    }

    let raf = 0
    let last = performance.now()
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      const w = worldRef.current
      if (w) {
        if (modeRef.current === 'orbit') {
          w.orbit.update()
        } else {
          const { x, y } = moveRef.current
          if (x !== 0 || y !== 0) {
            const yaw = yawRef.current
            const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw))
            const right = new THREE.Vector3(-fwd.z, 0, fwd.x)
            const delta = fwd
              .multiplyScalar(-y * w.speed * dt)
              .add(right.multiplyScalar(x * w.speed * dt))
            const p = w.camera.position.add(delta)
            p.x = Math.min(w.bounds.maxX, Math.max(w.bounds.minX, p.x))
            p.z = Math.min(w.bounds.maxZ, Math.max(w.bounds.minZ, p.z))
            p.y = w.eyeH
            // Push out of room walls / grown trees.
            for (const c of w.colliders) {
              const dx = p.x - c.cx
              const dz = p.z - c.cz
              const px = c.hw + w.S * 0.02 - Math.abs(dx)
              const pz = c.hd + w.S * 0.02 - Math.abs(dz)
              if (px <= 0 || pz <= 0) continue
              if (px < pz) p.x = c.cx + (dx >= 0 ? 1 : -1) * (c.hw + w.S * 0.02)
              else p.z = c.cz + (dz >= 0 ? 1 : -1) * (c.hd + w.S * 0.02)
            }
          }
          w.camera.rotation.set(pitchRef.current, yawRef.current, 0, 'YXZ')
        }
        w.dressing.update(dt)
        w.renderer.render(w.scene, w.camera)
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)

    const onResize = () => {
      const w = worldRef.current
      if (!w) return
      w.camera.aspect = host.clientWidth / host.clientHeight
      w.camera.updateProjectionMatrix()
      w.renderer.setSize(host.clientWidth, host.clientHeight)
    }
    window.addEventListener('resize', onResize)

    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', onResize)
      camSaveRef.current = {
        pos: refs.camera.position.clone(),
        yaw: yawRef.current,
        pitch: pitchRef.current,
        target: refs.orbit.target.clone(),
      }
      refs.orbit.dispose()
      refs.renderer.dispose()
      refs.renderer.domElement.remove()
      for (const url of objectUrls) URL.revokeObjectURL(url)
      worldRef.current = null
    }
  }, [building, rooms, fixtures, boxes, islandDecor])

  /* ------------------------------ interactions ----------------------------- */

  const raycast = (clientX: number, clientY: number, targets: THREE.Object3D[]) => {
    const w = worldRef.current
    const host = hostRef.current
    if (!w || !host) return null
    const rect = host.getBoundingClientRect()
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    )
    const ray = new THREE.Raycaster()
    ray.setFromCamera(ndc, w.camera)
    return ray.intersectObjects(targets, true)[0] ?? null
  }

  const handleTap = (clientX: number, clientY: number) => {
    const w = worldRef.current
    if (!w || !building) return

    // Plant mode: place on the lawn (not inside a ground-floor room).
    const kind = plantModeRef.current
    if (kind) {
      const hit = raycast(clientX, clientY, w.ground)
      if (!hit) return
      const nx = hit.point.x / w.W
      const nz = hit.point.z / w.H
      const insideRoom = (rooms ?? []).some((r, i) => {
        if ((r.floor ?? 0) !== 0) return false
        const rect = r.buildingRect ?? autoTileRect(i)
        return nx >= rect.x && nx <= rect.x + rect.w && nz >= rect.y && nz <= rect.y + rect.h
      })
      if (insideRoom) {
        setMsg('🚫 That spot is inside a room — plant on the lawn!')
        return
      }

      // Gacha decor: already paid for in diamonds — placing is free,
      // but each piece is one object and can only stand in one spot.
      if (kind.startsWith('decor:')) {
        const decorId = kind.slice(6)
        if (placedDecorIds.has(decorId)) {
          setMsg('🚫 Already placed — pick it up first to move it.')
          setPlantMode(null)
          return
        }
        const piece = (islandDecor ?? []).find((d) => d.id === decorId)
        const plant: GardenPlant = {
          id: uuid(),
          kind: 'bush', // fallback renderer if the decor is ever deleted
          x: nx,
          y: nz,
          plantedAt: Date.now(),
          decorId,
        }
        void buildingsRepo.update(building.id, {
          garden: [...(building.garden ?? []), plant],
        })
        emitLoot(`🎁 ${piece?.name ?? 'Decor'} placed!`)
        setMsg(null)
        setPlantMode(null)
        return
      }

      const def = PLANT_DEFS[kind as GardenPlantKind]
      if (!spendCoins(def.costCoins, game.coins)) {
        setMsg(`Not enough coins — ${def.label.toLowerCase()}s cost ${def.costCoins} 🪙`)
        return
      }
      const plant: GardenPlant = {
        id: uuid(),
        kind: kind as GardenPlantKind,
        x: nx,
        y: nz,
        color: def.colors[Math.floor(Math.random() * def.colors.length)],
        plantedAt: Date.now(),
      }
      void buildingsRepo.update(building.id, {
        garden: [...(building.garden ?? []), plant],
      })
      emitLoot(`🌱 ${def.label} planted! Come back to watch it grow.`)
      setMsg(null)
      return
    }

    // Normal tap: rooms (enter) or plants/decor (edit chip).
    const hit = raycast(clientX, clientY, w.tappables)
    if (!hit) {
      setSelectedRoom(null)
      setSelectedPlant(null)
      return
    }
    let node: THREE.Object3D | null = hit.object
    while (node) {
      const u = node.userData
      if (u?.roomId) {
        setSelectedPlant(null)
        setSelectedRoom({ id: u.roomId as string, label: u.label as string })
        return
      }
      if (u?.plantId) {
        const def = PLANT_DEFS[u.kind as GardenPlantKind]
        const pct = Math.round((u.growth as number) * 100)
        const ready = (u.growth as number) >= 1
        setSelectedRoom(null)
        setSelectedPlant({
          id: u.plantId as string,
          label: `${def.emoji} ${def.label}${ready ? ' · ready!' : ` · ${pct}%`}`,
          isDecor: false,
          ready,
          kind: u.kind as GardenPlantKind,
        })
        return
      }
      if (u?.decorPlantId) {
        const piece = (islandDecor ?? []).find((d) => d.id === u.decorId)
        setSelectedRoom(null)
        setSelectedPlant({
          id: u.decorPlantId as string,
          label: `🎁 ${piece?.name ?? 'Decor'}`,
          isDecor: true,
        })
        return
      }
      node = node.parent
    }
    setSelectedRoom(null)
    setSelectedPlant(null)
  }

  /* ----------------------- garden editing (resize/move) ----------------------- */

  const patchPlant = (plantId: string, patch: Partial<GardenPlant>) => {
    if (!building) return
    void buildingsRepo.update(building.id, {
      garden: (building.garden ?? []).map((p) =>
        p.id === plantId ? { ...p, ...patch } : p,
      ),
    })
  }

  const scalePlant = (plantId: string, factor: number) => {
    const plant = (building?.garden ?? []).find((p) => p.id === plantId)
    if (!plant) return
    const next = Math.min(3, Math.max(0.4, (plant.scale ?? 1) * factor))
    patchPlant(plantId, { scale: Math.round(next * 100) / 100 })
  }

  /** Remove from the lawn. Decor returns to your collection; plants are dug up. */
  const removePlant = (plantId: string) => {
    if (!building) return
    const plant = (building.garden ?? []).find((p) => p.id === plantId)
    void buildingsRepo.update(building.id, {
      garden: (building.garden ?? []).filter((p) => p.id !== plantId),
    })
    setSelectedPlant(null)
    if (plant?.decorId) emitLoot('🎁 Picked up — back in your collection.')
  }

  /** Harvest a fully grown plant: coins in, plant out. Replant to farm again. */
  const harvestPlant = (plantId: string) => {
    if (!building) return
    const plant = (building.garden ?? []).find((p) => p.id === plantId)
    if (!plant || plant.decorId) return
    const def = PLANT_DEFS[plant.kind]
    void buildingsRepo.update(building.id, {
      garden: (building.garden ?? []).filter((p) => p.id !== plantId),
    })
    addBonusCoins(def.harvestCoins)
    setSelectedPlant(null)
    emitLoot(`🌾 ${def.label} harvested! +${def.harvestCoins} 🪙`)
  }

  // Tap vs drag-to-look (walk mode).
  const downAt = useRef<{ x: number; y: number; moved: boolean } | null>(null)
  const onPointerDown = (e: React.PointerEvent) => {
    downAt.current = { x: e.clientX, y: e.clientY, moved: false }
    if (modeRef.current === 'walk' && lookPointer.current == null) {
      lookPointer.current = { id: e.pointerId, x: e.clientX, y: e.clientY }
    }
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const d = downAt.current
    if (d && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 8) d.moved = true
    const lp = lookPointer.current
    if (modeRef.current === 'walk' && lp && lp.id === e.pointerId) {
      yawRef.current -= (e.clientX - lp.x) * 0.0042
      pitchRef.current = Math.max(
        -1.2,
        Math.min(1.2, pitchRef.current - (e.clientY - lp.y) * 0.0042),
      )
      lp.x = e.clientX
      lp.y = e.clientY
    }
  }
  const onPointerUp = (e: React.PointerEvent) => {
    if (lookPointer.current?.id === e.pointerId) lookPointer.current = null
    const d = downAt.current
    downAt.current = null
    if (d && !d.moved) handleTap(e.clientX, e.clientY)
  }

  // Joystick (walk mode).
  const joyPointer = useRef<number | null>(null)
  const updateJoy = (e: React.PointerEvent) => {
    const joy = joyRef.current
    const knob = knobRef.current
    if (!joy || !knob) return
    const rect = joy.getBoundingClientRect()
    const cx = rect.left + rect.width / 2
    const cy = rect.top + rect.height / 2
    let dx = (e.clientX - cx) / (rect.width / 2)
    let dy = (e.clientY - cy) / (rect.height / 2)
    const len = Math.hypot(dx, dy)
    if (len > 1) {
      dx /= len
      dy /= len
    }
    moveRef.current = { x: dx, y: dy }
    knob.style.transform = `translate(${dx * 28}px, ${dy * 28}px)`
  }
  const onJoyDown = (e: React.PointerEvent) => {
    joyPointer.current = e.pointerId
    ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
    updateJoy(e)
  }
  const onJoyMove = (e: React.PointerEvent) => {
    if (joyPointer.current === e.pointerId) updateJoy(e)
  }
  const onJoyUp = (e: React.PointerEvent) => {
    if (joyPointer.current !== e.pointerId) return
    joyPointer.current = null
    moveRef.current = { x: 0, y: 0 }
    if (knobRef.current) knobRef.current.style.transform = 'translate(0px, 0px)'
  }

  const switchMode = (next: WorldMode) => {
    const w = worldRef.current
    setMode(next)
    modeRef.current = next
    saveSceneMode(next)
    if (!w) return
    if (next === 'orbit') {
      w.orbit.enabled = true
      w.camera.position.set(w.W / 2, w.S * 0.9, w.H * 1.7)
      w.orbit.target.copy(w.center)
      w.orbit.update()
    } else {
      w.orbit.enabled = false
      w.camera.position.set(w.W / 2, w.eyeH, w.H + w.S * 0.35)
      yawRef.current = 0
      pitchRef.current = -0.05
      w.camera.rotation.set(pitchRef.current, yawRef.current, 0, 'YXZ')
    }
  }

  if (!building || !rooms || !fixtures || !boxes || !isPro) return <PageLoader />

  return (
    <div className="fixed inset-0 z-50 bg-slate-900">
      <div
        ref={hostRef}
        className="h-full w-full touch-none"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
      />

      {/* Top bar */}
      <div className="absolute inset-x-0 top-0 flex items-center justify-between p-3">
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="rounded-full bg-slate-900/70 px-4 py-2 text-sm font-bold text-white backdrop-blur"
        >
          ← Back
        </button>
        <span className="rounded-full bg-slate-900/70 px-4 py-2 text-sm font-bold text-white backdrop-blur">
          🌍 {building.name}
        </span>
        <div className="flex overflow-hidden rounded-full bg-slate-900/70 backdrop-blur">
          {(
            [
              ['orbit', '🛸'],
              ['walk', '🚶'],
            ] as const
          ).map(([mId, label]) => (
            <button
              key={mId}
              type="button"
              onClick={() => switchMode(mId)}
              className={`px-3.5 py-2 text-sm font-bold ${
                mode === mId ? 'bg-brand-500 text-white' : 'text-white/60'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Status / hint line */}
      {msg ? (
        <div className="pointer-events-none absolute inset-x-0 top-16 flex justify-center px-4">
          <button
            type="button"
            className="pointer-events-auto rounded-full bg-slate-900/80 px-4 py-1.5 text-xs font-bold text-white"
            onClick={() => setMsg(null)}
          >
            {msg}
          </button>
        </div>
      ) : plantMode ? (
        <p className="pointer-events-none absolute inset-x-0 top-16 text-center text-xs font-bold text-white/90">
          {plantMode.startsWith('decor:')
            ? '🎁 Tap the lawn to place your decor (free — you own it)'
            : `${PLANT_DEFS[plantMode as GardenPlantKind].emoji} Tap the lawn to plant · ${PLANT_DEFS[plantMode as GardenPlantKind].costCoins} 🪙 each`}
        </p>
      ) : (
        <p className="pointer-events-none absolute inset-x-0 top-16 text-center text-[11px] font-medium text-white/60">
          {mode === 'orbit'
            ? 'Drag to orbit · pinch to zoom · tap a room to enter'
            : 'Stick to move · drag to look · tap a room to enter'}
        </p>
      )}

      {/* Garden bar */}
      <div className="no-scrollbar absolute inset-x-0 bottom-6 flex items-center gap-2 overflow-x-auto px-4">
        <span className="shrink-0 rounded-full bg-slate-900/70 px-3 py-2 text-xs font-bold text-amber-300 backdrop-blur">
          🪙 {game.coins}
        </span>
        {(Object.keys(PLANT_DEFS) as GardenPlantKind[]).map((kind) => (
          <button
            key={kind}
            type="button"
            onClick={() => setPlantMode((p) => (p === kind ? null : kind))}
            className={`shrink-0 rounded-full px-3.5 py-2 text-sm font-bold backdrop-blur transition-colors ${
              plantMode === kind
                ? 'bg-emerald-500 text-white'
                : 'bg-slate-900/70 text-white/85'
            }`}
          >
            {PLANT_DEFS[kind].emoji} {PLANT_DEFS[kind].costCoins}
          </button>
        ))}
        {/* Owned gacha decor — opens the placement drawer. */}
        {(islandDecor ?? []).length > 0 && (
          <button
            type="button"
            onClick={() => setDecorSheet(true)}
            className={`shrink-0 rounded-full px-3.5 py-2 text-xs font-bold backdrop-blur transition-colors ${
              plantMode?.startsWith('decor:')
                ? 'bg-fuchsia-500 text-white'
                : 'bg-slate-900/70 text-fuchsia-200'
            }`}
          >
            🎁 Decor ({(islandDecor ?? []).filter((d) => !placedDecorIds.has(d.id)).length})
          </button>
        )}
        <button
          type="button"
          onClick={() => navigate('/decor')}
          className="shrink-0 rounded-full bg-violet-600/90 px-3.5 py-2 text-xs font-bold text-white backdrop-blur"
        >
          🎴 Packs
        </button>
      </div>

      {/* Decor placement drawer */}
      {decorSheet && (
        <div
          className="absolute inset-0 z-10 flex flex-col justify-end bg-slate-950/50"
          onClick={() => setDecorSheet(false)}
        >
          <div
            className="max-h-[60%] overflow-y-auto rounded-t-3xl bg-slate-900/95 p-4 pb-8 backdrop-blur"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <p className="text-sm font-extrabold text-white">🎁 Your decor</p>
              <button
                type="button"
                onClick={() => setDecorSheet(false)}
                className="rounded-full bg-white/10 px-3 py-1 text-xs font-bold text-white/70"
              >
                ✕ Close
              </button>
            </div>
            <p className="mb-3 text-[11px] text-white/50">
              Pick a piece, then tap the lawn to place it. Each piece can stand
              in one spot — tap a placed piece to resize or pick it up.
            </p>
            <div className="grid grid-cols-2 gap-2">
              {(islandDecor ?? []).map((d) => {
                const placed = placedDecorIds.has(d.id)
                const info = RARITY_INFO[d.rarity]
                return (
                  <button
                    key={d.id}
                    type="button"
                    disabled={placed}
                    onClick={() => {
                      setPlantMode(`decor:${d.id}`)
                      setDecorSheet(false)
                    }}
                    className={`flex flex-col gap-1 rounded-2xl border-2 p-3 text-left ${
                      placed ? 'opacity-40' : 'bg-white/5 active:bg-white/10'
                    }`}
                    style={{ borderColor: info.color }}
                  >
                    <span className="text-xl">{d.kind === 'plant' ? '🌱' : '🏝️'}</span>
                    <span className="line-clamp-2 text-xs font-bold text-white">
                      {d.name}
                    </span>
                    <span
                      className="self-start rounded-full px-2 py-0.5 text-[9px] font-extrabold text-white uppercase"
                      style={{ backgroundColor: info.color }}
                    >
                      {placed ? 'Placed' : info.label}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      )}

      {/* Joystick */}
      {mode === 'walk' && (
        <div
          ref={joyRef}
          className="absolute bottom-24 left-6 h-28 w-28 touch-none rounded-full border-2 border-white/25 bg-white/10 backdrop-blur"
          onPointerDown={onJoyDown}
          onPointerMove={onJoyMove}
          onPointerUp={onJoyUp}
          onPointerCancel={onJoyUp}
        >
          <div
            ref={knobRef}
            className="absolute left-1/2 top-1/2 -ml-7 -mt-7 h-14 w-14 rounded-full bg-white/70 shadow-lg transition-transform duration-75"
          />
        </div>
      )}

      {/* Plant / decor edit chip: resize or remove anything on the lawn */}
      {selectedPlant && (
        <div className="absolute inset-x-0 bottom-20 flex justify-center">
          <div className="flex items-center gap-1.5 rounded-full bg-slate-900/85 py-2 pl-4 pr-2 text-white shadow-xl backdrop-blur">
            <span className="max-w-[34vw] truncate text-sm font-semibold">
              {selectedPlant.label}
            </span>
            <button
              type="button"
              onClick={() => scalePlant(selectedPlant.id, 1 / 1.2)}
              className="rounded-full bg-white/15 px-2.5 py-1 text-sm font-bold"
            >
              ➖
            </button>
            <button
              type="button"
              onClick={() => scalePlant(selectedPlant.id, 1.2)}
              className="rounded-full bg-white/15 px-2.5 py-1 text-sm font-bold"
            >
              ➕
            </button>
            {selectedPlant.isDecor ? (
              <button
                type="button"
                onClick={() => removePlant(selectedPlant.id)}
                className="rounded-full bg-amber-500 px-3 py-1 text-xs font-bold"
              >
                🫳 Pick up
              </button>
            ) : selectedPlant.ready ? (
              <button
                type="button"
                onClick={() => harvestPlant(selectedPlant.id)}
                className="rounded-full bg-emerald-500 px-3 py-1 text-xs font-bold"
              >
                🌾 Harvest
                {selectedPlant.kind
                  ? ` +${PLANT_DEFS[selectedPlant.kind].harvestCoins} 🪙`
                  : ''}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => removePlant(selectedPlant.id)}
                className="rounded-full bg-amber-500 px-3 py-1 text-xs font-bold"
              >
                🪏 Dig up
              </button>
            )}
            <button
              type="button"
              onClick={() => setSelectedPlant(null)}
              className="pr-1 text-white/50"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {/* Room chip */}
      {selectedRoom && (
        <div className="absolute inset-x-0 bottom-20 flex justify-center">
          <div className="flex items-center gap-2 rounded-full bg-slate-900/85 py-2 pl-4 pr-2 text-white shadow-xl backdrop-blur">
            <span className="max-w-[44vw] truncate text-sm font-semibold">
              🚪 {selectedRoom.label}
            </span>
            <button
              type="button"
              onClick={() => navigate(`/rooms/${selectedRoom.id}/walk`)}
              className="rounded-full bg-brand-500 px-3 py-1 text-xs font-bold"
            >
              Enter →
            </button>
            <button
              type="button"
              onClick={() => setSelectedRoom(null)}
              className="pr-1 text-white/50"
            >
              ✕
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
