import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { containersRepo, fixturesRepo, roomsRepo } from '@/db/repositories'
import { fixtureSpec } from '@/features/mapping/fixtureCatalog'
import { floorStyle, type FloorStyleId } from '@/features/mapping/floorStyles'
import { containerEmoji } from '@/features/containers/containerTypes'
import { usePro } from '@/features/pro/ProContext'
import { PageLoader } from '@/components/ui/Spinner'
import type { Box, Fixture, Point, Room } from '@/types'

/**
 * First-person room walkthrough (Pro): a real WebGL scene built from the
 * floor plan. Orbit mode for a fly-around overview, Walk mode with a virtual
 * joystick + drag-to-look for strolling the room at eye level. Containers
 * with 3D scans stand in the room as their actual AI meshes; everything else
 * renders as extruded boxes with emoji billboards. Tap a container to open it.
 *
 * The engine is the prop-driven `WalkScene`, reused by tour visiting
 * (walking other people's homes) — `RoomWalkPage` is its database wrapper.
 */

/** Relative heights (fraction of wall height) per fixture kind. */
export const KIND_HEIGHT: Record<string, number> = {
  bed: 0.28, sofa: 0.36, armchair: 0.36, desk: 0.34, table: 0.34,
  dresser: 0.42, wardrobe: 0.88, bookshelf: 0.8, tv: 0.5, fridge: 0.82,
  stove: 0.42, washer: 0.42, sink: 0.4, toilet: 0.22, bathtub: 0.26,
  door: 0.85, window: 0.5, closet: 0.88, stairs: 0.5, fireplace: 0.5,
  counter: 0.42, workbench: 0.42, toolchest: 0.4, shelving: 0.8,
  safe: 0.34, pallet: 0.08, car: 0.6, rug: 0.015, carpet: 0.012,
  plant: 0.45, lamp: 0.65, arcade: 0.78, aquarium: 0.5, piano: 0.45,
  fountain: 0.4, statue: 0.7, discoball: 0.1,
}

type WalkMode = 'orbit' | 'walk'

/** Emoji → sprite texture (cached per emoji within a scene build). */
function emojiSprite(emoji: string, cache: Map<string, THREE.Texture>): THREE.Texture {
  let tex = cache.get(emoji)
  if (!tex) {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 128
    const ctx = canvas.getContext('2d')!
    ctx.font = '96px sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(emoji, 64, 70)
    tex = new THREE.CanvasTexture(canvas)
    cache.set(emoji, tex)
  }
  return tex
}

interface SceneRefs {
  renderer: THREE.WebGLRenderer
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  orbit: OrbitControls
  wallMats: THREE.MeshLambertMaterial[]
  tappables: THREE.Object3D[]
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number }
  eyeH: number
  speed: number
  center: THREE.Vector3
}

export interface WalkSceneProps {
  room: Room
  fixtures: Fixture[]
  boxes: Box[]
  /** Title pill text; defaults to the room name. */
  title?: string
  onBack: () => void
  /** Open a tapped container; omit (tours) to hide the Open action. */
  onOpenBox?: (boxId: string) => void
  /** Travel through a linked stairs/door portal. */
  onTravel: (roomId: string) => void
}

/** The walkthrough engine: renders any room data, local or visited. */
export function WalkScene({
  room,
  fixtures,
  boxes,
  title,
  onBack,
  onOpenBox,
  onTravel,
}: WalkSceneProps) {
  const hostRef = useRef<HTMLDivElement>(null)
  const joyRef = useRef<HTMLDivElement>(null)
  const knobRef = useRef<HTMLDivElement>(null)
  const sceneRef = useRef<SceneRefs | null>(null)
  const modeRef = useRef<WalkMode>('orbit')
  const yawRef = useRef(0)
  const pitchRef = useRef(-0.1)
  const moveRef = useRef({ x: 0, y: 0 })
  const [mode, setMode] = useState<WalkMode>('orbit')
  const [selected, setSelected] = useState<
    | { kind: 'box'; id: string; label: string }
    | { kind: 'portal'; roomId: string; label: string; portalKind: string }
    | null
  >(null)

  // Traveling through a portal swaps rooms in place — clear stale selection.
  useEffect(() => setSelected(null), [room.id])

  // Build the scene once data is in.
  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    const objectUrls: string[] = []
    const refs = buildScene(host, room, fixtures, boxes, objectUrls)
    sceneRef.current = refs
    applyMode(refs, modeRef.current, yawRef, pitchRef)

    let raf = 0
    let last = performance.now()
    const clockTick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      const s = sceneRef.current
      if (s) {
        if (modeRef.current === 'orbit') {
          s.orbit.update()
        } else {
          // Walk: joystick moves on the ground plane relative to yaw.
          const { x, y } = moveRef.current
          if (x !== 0 || y !== 0) {
            const yaw = yawRef.current
            const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw))
            const right = new THREE.Vector3(-fwd.z, 0, fwd.x)
            const delta = fwd
              .multiplyScalar(-y * s.speed * dt)
              .add(right.multiplyScalar(x * s.speed * dt))
            const p = s.camera.position.add(delta)
            p.x = Math.min(s.bounds.maxX, Math.max(s.bounds.minX, p.x))
            p.z = Math.min(s.bounds.maxZ, Math.max(s.bounds.minZ, p.z))
            p.y = s.eyeH
          }
          s.camera.rotation.set(pitchRef.current, yawRef.current, 0, 'YXZ')
        }
        s.renderer.render(s.scene, s.camera)
      }
      raf = requestAnimationFrame(clockTick)
    }
    raf = requestAnimationFrame(clockTick)

    const onResize = () => {
      const s = sceneRef.current
      if (!s) return
      s.camera.aspect = host.clientWidth / host.clientHeight
      s.camera.updateProjectionMatrix()
      s.renderer.setSize(host.clientWidth, host.clientHeight)
    }
    window.addEventListener('resize', onResize)

    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', onResize)
      refs.orbit.dispose()
      refs.renderer.dispose()
      host.removeChild(refs.renderer.domElement)
      for (const url of objectUrls) URL.revokeObjectURL(url)
      sceneRef.current = null
    }
  }, [room, fixtures, boxes])

  // Look-around + tap handling. React props (not effects) so the listeners
  // exist whenever the canvas does — the page initially renders a loader,
  // so a mount-once effect would grab a null ref and never re-attach.
  const lookRef = useRef({ id: null as number | null, lastX: 0, lastY: 0, downX: 0, downY: 0, moved: false })

  const onHostDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const l = lookRef.current
    l.id = e.pointerId
    l.lastX = l.downX = e.clientX
    l.lastY = l.downY = e.clientY
    l.moved = false
    // Capture in walk mode so the drag keeps reporting; orbit mode leaves
    // capture to OrbitControls.
    if (modeRef.current === 'walk') e.currentTarget.setPointerCapture(e.pointerId)
  }
  const onHostMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const l = lookRef.current
    if (e.pointerId !== l.id) return
    const dx = e.clientX - l.lastX
    const dy = e.clientY - l.lastY
    l.lastX = e.clientX
    l.lastY = e.clientY
    if (Math.abs(e.clientX - l.downX) + Math.abs(e.clientY - l.downY) > 8) l.moved = true
    if (modeRef.current === 'walk') {
      yawRef.current -= dx * 0.0045
      pitchRef.current = Math.max(-1.2, Math.min(1.2, pitchRef.current - dy * 0.0045))
    }
  }
  const onHostUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const l = lookRef.current
    if (e.pointerId !== l.id) return
    l.id = null
    const s = sceneRef.current
    const host = hostRef.current
    if (l.moved || !s || !host) return
    // Tap: raycast for a container.
    const rect = host.getBoundingClientRect()
    const ndc = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1,
    )
    const ray = new THREE.Raycaster()
    ray.setFromCamera(ndc, s.camera)
    const hits = ray.intersectObjects(s.tappables, true)
    let found: typeof selected = null
    for (const hit of hits) {
      let obj: THREE.Object3D | null = hit.object
      while (obj) {
        if (obj.userData.boxId) {
          found = { kind: 'box', id: obj.userData.boxId, label: obj.userData.label }
          break
        }
        if (obj.userData.linkRoomId) {
          found = {
            kind: 'portal',
            roomId: obj.userData.linkRoomId,
            label: obj.userData.label,
            portalKind: obj.userData.portalKind,
          }
          break
        }
        obj = obj.parent
      }
      if (found) break
    }
    setSelected(found)
  }

  // Virtual joystick (walk mode), also via props — it mounts conditionally.
  const joyActiveRef = useRef<number | null>(null)

  const setKnob = (x: number, y: number) => {
    if (knobRef.current) {
      knobRef.current.style.transform = `translate(${x * 28}px, ${y * 28}px)`
    }
  }
  const joyApply = (e: React.PointerEvent<HTMLDivElement>) => {
    const joy = joyRef.current
    if (!joy) return
    const rect = joy.getBoundingClientRect()
    const cx = rect.left + rect.width / 2
    const cy = rect.top + rect.height / 2
    let x = (e.clientX - cx) / (rect.width / 2)
    let y = (e.clientY - cy) / (rect.height / 2)
    const len = Math.hypot(x, y)
    if (len > 1) {
      x /= len
      y /= len
    }
    moveRef.current = { x, y }
    setKnob(x, y)
  }
  const onJoyDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation()
    joyActiveRef.current = e.pointerId
    e.currentTarget.setPointerCapture(e.pointerId)
    joyApply(e)
  }
  const onJoyMove = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation()
    if (e.pointerId === joyActiveRef.current) joyApply(e)
  }
  const onJoyUp = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation()
    if (e.pointerId !== joyActiveRef.current) return
    joyActiveRef.current = null
    moveRef.current = { x: 0, y: 0 }
    setKnob(0, 0)
  }

  const switchMode = (m: WalkMode) => {
    setMode(m)
    modeRef.current = m
    const s = sceneRef.current
    if (s) applyMode(s, m, yawRef, pitchRef)
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900">
      <div
        ref={hostRef}
        className="absolute inset-0 touch-none"
        onPointerDown={onHostDown}
        onPointerMove={onHostMove}
        onPointerUp={onHostUp}
        onPointerCancel={onHostUp}
      />

      {/* Top bar */}
      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between p-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <button
          type="button"
          onClick={onBack}
          className="pointer-events-auto rounded-full bg-slate-900/70 px-3 py-1.5 text-sm font-semibold text-white backdrop-blur"
        >
          ← Back
        </button>
        <span className="rounded-full bg-slate-900/70 px-3 py-1.5 text-sm font-bold text-white backdrop-blur">
          {title ?? room.name}
        </span>
        <div className="pointer-events-auto flex gap-1 rounded-full bg-slate-900/70 p-1 backdrop-blur">
          {(
            [
              ['orbit', '🛰️'],
              ['walk', '🚶'],
            ] as const
          ).map(([m, icon]) => (
            <button
              key={m}
              type="button"
              onClick={() => switchMode(m)}
              className={`rounded-full px-2.5 py-1 text-sm transition-colors ${
                mode === m ? 'bg-white text-slate-900' : 'text-white/70'
              }`}
            >
              {icon}
            </button>
          ))}
        </div>
      </div>

      {/* Hint */}
      <p className="pointer-events-none absolute inset-x-0 top-16 text-center text-[11px] font-medium text-white/60">
        {mode === 'orbit'
          ? 'Drag to orbit · pinch to zoom · tap a container'
          : 'Stick to move · drag to look · tap a container'}
      </p>

      {/* Joystick */}
      {mode === 'walk' && (
        <div
          ref={joyRef}
          className="absolute bottom-8 left-6 h-28 w-28 touch-none rounded-full border-2 border-white/25 bg-white/10 backdrop-blur"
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

      {/* Selected container / portal chip */}
      {selected && (
        <div className="absolute inset-x-0 bottom-8 flex justify-center">
          <div className="flex items-center gap-3 rounded-full bg-slate-900/85 py-2 pl-4 pr-2 text-white shadow-xl backdrop-blur">
            <span className="text-sm font-semibold">
              {selected.kind === 'box'
                ? `📦 ${selected.label}`
                : `${selected.portalKind === 'stairs' ? '🪜' : '🚪'} ${selected.label}`}
            </span>
            {(selected.kind === 'portal' || onOpenBox) && (
              <button
                type="button"
                onClick={() =>
                  selected.kind === 'box'
                    ? onOpenBox?.(selected.id)
                    : onTravel(selected.roomId)
                }
                className="rounded-full bg-brand-500 px-3 py-1 text-xs font-bold"
              >
                {selected.kind === 'box' ? 'Open' : 'Travel →'}
              </button>
            )}
            <button
              type="button"
              onClick={() => setSelected(null)}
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

/** Database-backed walkthrough of one of YOUR rooms (Pro). */
export function RoomWalkPage() {
  const { roomId } = useParams()
  const navigate = useNavigate()
  const { isPro, openPaywall } = usePro()

  const room = useLiveQuery(() => (roomId ? roomsRepo.get(roomId) : undefined), [roomId])
  const boxes = useLiveQuery(
    () => (roomId ? containersRepo.listByRoom(roomId) : []),
    [roomId],
  )
  const fixtures = useLiveQuery(
    () => (roomId ? fixturesRepo.listByRoom(roomId) : []),
    [roomId],
  )

  useEffect(() => {
    if (!isPro) {
      openPaywall('ar-scan')
      navigate(-1)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPro])

  if (!room || !boxes || !fixtures || !isPro) return <PageLoader />

  return (
    <WalkScene
      room={room}
      fixtures={fixtures}
      boxes={boxes}
      onBack={() => navigate(-1)}
      onOpenBox={(id) => navigate(`/containers/${id}`)}
      onTravel={(id) => navigate(`/rooms/${id}/walk`, { replace: true })}
    />
  )
}

function applyMode(
  s: SceneRefs,
  mode: WalkMode,
  yawRef: { current: number },
  pitchRef: { current: number },
) {
  if (mode === 'orbit') {
    s.orbit.enabled = true
    for (const m of s.wallMats) {
      m.opacity = 0.28
      m.needsUpdate = true
    }
    const dist = Math.max(s.bounds.maxX - s.bounds.minX, s.bounds.maxZ - s.bounds.minZ)
    s.camera.position.set(s.center.x + dist * 0.8, dist * 0.9, s.center.z + dist * 0.8)
    s.orbit.target.copy(s.center)
    s.orbit.update()
  } else {
    s.orbit.enabled = false
    for (const m of s.wallMats) {
      m.opacity = 0.92
      m.needsUpdate = true
    }
    // Drop to eye level at the room center, facing "north".
    s.camera.position.set(s.center.x, s.eyeH, s.bounds.maxZ - (s.bounds.maxZ - s.bounds.minZ) * 0.15)
    yawRef.current = 0
    pitchRef.current = -0.05
    s.camera.rotation.set(pitchRef.current, yawRef.current, 0, 'YXZ')
  }
}

function buildScene(
  host: HTMLDivElement,
  room: Room,
  fixtures: Fixture[],
  boxes: Box[],
  objectUrls: string[],
): SceneRefs {
  const W = room.mapWidth
  const H = room.mapHeight
  const S = Math.max(W, H)
  const wallH = S * 0.25
  const eyeH = wallH * 0.62
  const floor = floorStyle(room.floorStyle as FloorStyleId | undefined)
  const emojiCache = new Map<string, THREE.Texture>()

  const scene = new THREE.Scene()
  scene.background = new THREE.Color('#cfe3f5')
  scene.fog = new THREE.Fog(0xcfe3f5, S * 2, S * 6)

  scene.add(new THREE.AmbientLight(0xffffff, 0.75))
  const sun = new THREE.DirectionalLight(0xffffff, 1.1)
  sun.position.set(S * 0.6, S * 1.2, S * 0.3)
  scene.add(sun)

  // Floor (poly or rect outline).
  const outline: Point[] =
    room.shape?.kind === 'poly' && room.shape.points.length >= 3
      ? room.shape.points.map((p) => ({ x: p.x * W, y: p.y * H }))
      : [
          { x: 0, y: 0 },
          { x: W, y: 0 },
          { x: W, y: H },
          { x: 0, y: H },
        ]
  const shape = new THREE.Shape(outline.map((p) => new THREE.Vector2(p.x, p.y)))
  const floorGeo = new THREE.ShapeGeometry(shape)
  floorGeo.rotateX(Math.PI / 2) // shape XY → XZ plane, normal up after flip
  const floorMesh = new THREE.Mesh(
    floorGeo,
    new THREE.MeshLambertMaterial({ color: floor.base, side: THREE.DoubleSide }),
  )
  scene.add(floorMesh)

  // Subtle floor grid in the style's detail color.
  const grid = new THREE.GridHelper(S, 14, floor.detail, floor.detail)
  grid.position.set(W / 2, 0.002 * S, H / 2)
  ;(grid.material as THREE.Material).transparent = true
  ;(grid.material as THREE.Material).opacity = 0.35
  scene.add(grid)

  // Ground plane beyond the room so orbit mode doesn't float in a void.
  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(S * 4, 48).rotateX(-Math.PI / 2),
    new THREE.MeshLambertMaterial({ color: 0xb8cfe3 }),
  )
  ground.position.set(W / 2, -0.01 * S, H / 2)
  scene.add(ground)

  // Walls.
  const wallMats: THREE.MeshLambertMaterial[] = []
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i]!
    const b = outline[(i + 1) % outline.length]!
    const len = Math.hypot(b.x - a.x, b.y - a.y)
    if (len < 1e-6) continue
    const mat = new THREE.MeshLambertMaterial({
      color: 0xe2e8f0,
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
    wallMats.push(mat)
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(len, wallH), mat)
    wall.position.set((a.x + b.x) / 2, wallH / 2, (a.y + b.y) / 2)
    wall.rotation.y = -Math.atan2(b.y - a.y, b.x - a.x)
    scene.add(wall)
  }

  const tappables: THREE.Object3D[] = []

  // Fixtures: scanned GLB meshes when available, else extruded boxes with
  // emoji billboards. Linked stairs/doors become tappable portals.
  const loader = new GLTFLoader()
  for (const f of fixtures) {
    const spec = fixtureSpec(f.kind)
    const fw = f.w * W
    const fh = f.h * H
    const fH3 = wallH * (KIND_HEIGHT[f.kind] ?? 0.35)
    const portal = (f.kind === 'stairs' || f.kind === 'door') && f.linkRoomId
    const userData = portal
      ? { linkRoomId: f.linkRoomId, label: f.name, portalKind: f.kind }
      : {}

    if (f.model3d) {
      const url = URL.createObjectURL(f.model3d)
      objectUrls.push(url)
      const holder = new THREE.Group()
      holder.userData = userData
      holder.position.set(f.x * W, 0, f.y * H)
      holder.rotation.y = (-f.rotation * Math.PI) / 180
      scene.add(holder)
      if (portal) tappables.push(holder)
      loader.load(url, (gltf) => {
        const obj = gltf.scene
        const bbox = new THREE.Box3().setFromObject(obj)
        const dims = bbox.getSize(new THREE.Vector3())
        const target = Math.max(fw, fh, fH3)
        const scale = target / Math.max(dims.x, dims.y, dims.z, 1e-6)
        obj.scale.setScalar(scale)
        const center = bbox.getCenter(new THREE.Vector3())
        obj.position.set(-center.x * scale, -bbox.min.y * scale, -center.z * scale)
        holder.add(obj)
      })
      continue
    }

    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(fw, fH3, fh),
      new THREE.MeshLambertMaterial({ color: spec.color }),
    )
    mesh.position.set(f.x * W, fH3 / 2, f.y * H)
    mesh.rotation.y = (-f.rotation * Math.PI) / 180
    mesh.userData = userData
    scene.add(mesh)
    if (portal) tappables.push(mesh)

    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: emojiSprite(spec.emoji, emojiCache), transparent: true }),
    )
    const sSize = Math.min(fw, fh) * 0.9 + S * 0.02
    sprite.scale.set(sSize, sSize, 1)
    sprite.position.set(f.x * W, fH3 + sSize * 0.55, f.y * H)
    sprite.userData = userData
    scene.add(sprite)
    if (portal) tappables.push(sprite)
  }

  // Containers: real GLB if scanned, else colored cube + icon/emoji billboard.
  for (const b of boxes) {
    if (b.x == null || b.y == null) continue
    const size = S * 0.055
    const px = b.x * W
    const pz = b.y * H

    if (b.model3d) {
      const url = URL.createObjectURL(b.model3d)
      objectUrls.push(url)
      const holder = new THREE.Group()
      holder.userData = { boxId: b.id, label: b.label }
      holder.position.set(px, 0, pz)
      scene.add(holder)
      tappables.push(holder)
      loader.load(url, (gltf) => {
        const obj = gltf.scene
        const bbox = new THREE.Box3().setFromObject(obj)
        const dims = bbox.getSize(new THREE.Vector3())
        const scale = (size * 1.8) / Math.max(dims.x, dims.y, dims.z, 1e-6)
        obj.scale.setScalar(scale)
        const center = bbox.getCenter(new THREE.Vector3())
        obj.position.set(-center.x * scale, -bbox.min.y * scale, -center.z * scale)
        holder.add(obj)
      })
      continue
    }

    const cube = new THREE.Mesh(
      new THREE.BoxGeometry(size, size * 0.9, size),
      new THREE.MeshLambertMaterial({ color: b.color || '#6366f1' }),
    )
    cube.position.set(px, size * 0.45, pz)
    cube.userData = { boxId: b.id, label: b.label }
    scene.add(cube)
    tappables.push(cube)

    let tex: THREE.Texture | null = null
    if (b.modelIcon) {
      const url = URL.createObjectURL(b.modelIcon)
      objectUrls.push(url)
      tex = new THREE.TextureLoader().load(url)
    } else {
      tex = emojiSprite(containerEmoji(b.containerType), emojiCache)
    }
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true }))
    const sSize = size * 1.4
    sprite.scale.set(sSize, sSize, 1)
    sprite.position.set(px, size * 0.9 + sSize * 0.55, pz)
    sprite.userData = { boxId: b.id, label: b.label }
    scene.add(sprite)
    tappables.push(sprite)
  }

  // Renderer + camera.
  const renderer = new THREE.WebGLRenderer({ antialias: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.setSize(host.clientWidth, host.clientHeight)
  host.appendChild(renderer.domElement)

  const camera = new THREE.PerspectiveCamera(
    62,
    host.clientWidth / host.clientHeight,
    S * 0.002,
    S * 12,
  )
  const center = new THREE.Vector3(W / 2, 0, H / 2)

  const orbit = new OrbitControls(camera, renderer.domElement)
  orbit.enableDamping = true
  orbit.dampingFactor = 0.08
  orbit.maxPolarAngle = Math.PI / 2 - 0.04
  orbit.minDistance = S * 0.15
  orbit.maxDistance = S * 3

  const pad = S * 0.03
  return {
    renderer,
    scene,
    camera,
    orbit,
    wallMats,
    tappables,
    bounds: {
      minX: Math.min(...outline.map((p) => p.x)) + pad,
      maxX: Math.max(...outline.map((p) => p.x)) - pad,
      minZ: Math.min(...outline.map((p) => p.y)) + pad,
      maxZ: Math.max(...outline.map((p) => p.y)) - pad,
    },
    eyeH,
    speed: S * 0.45,
    center,
  }
}
