import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import QRCode from 'qrcode'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { dressWorld, type Dressing } from './worldDressing'
import { getSavedWalkMode, saveSceneMode } from './sceneMode'
import { db } from '@/db/database'
import { containersRepo, fixturesRepo, itemsRepo, roomsRepo, buildingsRepo } from '@/db/repositories'
import {
  buildingWorldWalkPath,
  spawnAtRoomCenter,
} from '@/features/buildings/worldWalkNav'
import { constrainInsideRoom2D, constrainPlacedObject2D, findSafeSpawn2D } from '@/features/mapping/collision2d'
import { buildRoomWalls, updateWalkDoors, type DoorPortalSel, type WalkDoor } from './roomWalkWalls'
import { isWallFixtureKind, slideWallFixtureWorld } from './wallFixtureSlide'
import { fixtureSpec } from '@/features/mapping/fixtureCatalog'
import { floorStyle, type FloorStyleId } from '@/features/mapping/floorStyles'
import { isEdible } from '@/features/items/provenance'
import { usePro } from '@/features/pro/ProContext'
import { useWalkKeyboard } from '@/hooks/useWalkKeyboard'
import { useFpsPointerLook } from '@/hooks/useFpsPointerLook'
import { startWorldAmbience, stopWorldAmbience } from './worldAmbience'
import { isDesktopWeb } from '@/lib/platform'
import { goBack } from '@/lib/navigation'
import { PageLoader } from '@/components/ui/Spinner'
import { captureItemPhoto } from '@/lib/photo'
import { encodeBoxPayload } from '@/lib/qr'
import {
  containerFootprint,
  containerWorldSpan,
  scaleContainerFootprint,
} from '@/features/containers/containerFootprint'
import type { Box, Fixture, Item, Point, Room } from '@/types'

/**
 * First-person room walkthrough (Pro): a real WebGL scene built from the
 * floor plan. Orbit mode for a fly-around overview, Walk mode with a virtual
 * joystick + drag-to-look, collision against walls and furniture, and a
 * little inventory game: items sit on their containers, you can pick one up,
 * carry it across the room, and drop it into another container (a backpack,
 * a shelf bin…) — the move is written to the real database, provenance log
 * included. Furniture and containers can be grabbed and repositioned too.
 *
 * The engine is the prop-driven `WalkScene`, reused by tour visiting
 * (walking other people's homes) — `RoomWalkPage` is its database wrapper.
 * Tours pass no items/callbacks, so they stay read-only.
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
  printer3d: 0.42, printer2d: 0.38, tablesaw: 0.38, lathe: 0.42, cncmill: 0.45,
  welder: 0.36, compressor: 0.5, bandsaw: 0.42, drillpress: 0.48, soldering: 0.32,
  lasercutter: 0.4, grinder: 0.34, planer: 0.38, router: 0.36,
  filingcabinet: 0.88, filedrawer: 0.34, folder: 0.28,
}

/** Kinds you can walk over / through — no collision box. */
const NO_COLLIDE = new Set(['rug', 'carpet', 'door', 'window', 'discoball'])

/** Fixtures you can stash things UNDER (drop prompt offers both). */
const UNDERABLE = new Set(['bed', 'desk', 'table', 'sofa', 'workbench', 'counter', 'stairs'])

/** Where a loose item physically sits. */
export interface LoosePlacement {
  x: number
  y: number
  surface: 'floor' | 'on' | 'under'
  fixtureId?: string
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

/** Stable pleasant color from a string (item cubes). */
function hashColor(s: string): string {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0
  return `hsl(${Math.abs(h) % 360}, 62%, 58%)`
}

/** Oriented-box collider on the ground plane. */
interface Collider {
  id: string
  cx: number
  cz: number
  hw: number
  hd: number
  rotY: number
}

interface SceneRefs {
  renderer: THREE.WebGLRenderer
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  orbit: OrbitControls
  wallMats: THREE.MeshLambertMaterial[]
  tappables: THREE.Object3D[]
  colliders: Collider[]
  /** Movable scene objects by entity id, for grab-and-place. */
  fixtureObjs: Map<string, THREE.Object3D[]>
  boxObjs: Map<string, THREE.Object3D[]>
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number }
  /** Room floor outline in world XZ coords (`.y` = Z). */
  outline: Point[]
  eyeH: number
  playerR: number
  speed: number
  center: THREE.Vector3
  W: number
  H: number
  /** Animated world dressing (clouds, floating rocks). */
  dressing: Dressing
  /** Door/stairs hotspots for walk-up travel prompts. */
  portals: { key: string; x: number; z: number; sel: DoorPortalSel }[]
  /** Wall-integrated doors with swing animation. */
  doors: WalkDoor[]
  /** World positions the item finder can target (container + loose items). */
  boxPos: Map<string, { x: number; z: number }>
  loosePos: Map<string, { x: number; z: number }>
  /** The floor mesh, for drop-placement raycasts. */
  floorMesh: THREE.Mesh
  /** Glowing locate beacon (hidden until a find target is set). */
  beacon: THREE.Group
  beaconUpdate: (t: number) => void
}

type WalkSelection =
  | { kind: 'box'; id: string; label: string }
  | { kind: 'portal'; roomId: string; label: string; portalKind: string }
  | { kind: 'exit'; label: string; portalKind: string }
  | { kind: 'item'; id: string; label: string; boxId: string }
  | { kind: 'fixture'; id: string; label: string }
  | null

/** A world position the finder beacon can fly to. */
interface FindTargetInfo {
  x: number
  z: number
  label: string
  /** "in BOX X12" / "under the Bed" / "on the floor" */
  hint: string
}

export interface WalkSceneProps {
  room: Room
  fixtures: Fixture[]
  boxes: Box[]
  /** Items inside this room's containers; omit (tours) to hide inventory. */
  items?: Item[]
  /** Items placed loose in the room (on the floor / on furniture / under the bed). */
  looseItems?: Item[]
  /** Ready decor models by id, for fixture skins. */
  decorModels?: Map<string, Blob>
  /** Title pill text; defaults to the room name. */
  title?: string
  onBack: () => void
  /** Open a tapped container; omit (tours) to hide the Open action. Legacy — prefer
   *  the built-in in-world container drawer when `items` is provided. */
  onOpenBox?: (boxId: string) => void
  /** Travel through linked stairs (tours / standalone rooms). Doors use building world walk-through. */
  onTravel?: (roomId: string) => void
  /** Walk out through an unlinked door — back to the world island. */
  onExitOutside?: (info: {
    door?: WalkDoor
    yaw: number
    camX: number
    camZ: number
  }) => void
  /** Move an item into another container; omit to disable the pickup game. */
  onMoveItem?: (itemId: string, toBoxId: string) => void | Promise<void>
  /** Drop the held item loose into the world at a spot. */
  onPlaceItem?: (itemId: string, placement: LoosePlacement) => void | Promise<void>
  /** Reposition a fixture (normalized 0-1 coords); omit to disable grabbing. */
  onMoveFixture?: (fixtureId: string, x: number, y: number) => void | Promise<void>
  /** Reposition a container (normalized 0-1 coords). */
  onMoveBox?: (boxId: string, x: number, y: number) => void | Promise<void>
  /** Scale a container footprint by a factor (live resize from inside the walkthrough). */
  onResizeBox?: (boxId: string, factor: number) => void | Promise<void>
  /** Eat one serving of a held food item — logs provenance. */
  onEatItem?: (itemId: string) => void | Promise<void>
  /** Scale a fixture's footprint by a factor (live resize from inside the walkthrough). */
  onResizeFixture?: (fixtureId: string, factor: number) => void | Promise<void>
  /** Capture a photo and apply it as the walkthrough wall texture. */
  onSetWallTexture?: (blob: Blob) => void | Promise<void>
  /** Room id → name, for door destination labels. */
  roomNames?: Map<string, string>
  /** Item id to auto-highlight on load (deep link from Find). */
  initialFindId?: string
}

/** The walkthrough engine: renders any room data, local or visited. */
export function WalkScene({
  room,
  fixtures,
  boxes,
  items,
  looseItems,
  decorModels,
  title,
  onBack,
  onOpenBox,
  onTravel,
  onExitOutside,
  onMoveItem,
  onPlaceItem,
  onMoveFixture,
  onMoveBox,
  onResizeBox,
  onEatItem,
  onResizeFixture,
  onSetWallTexture,
  roomNames,
  initialFindId,
}: WalkSceneProps) {
  const hostRef = useRef<HTMLDivElement>(null)
  const joyRef = useRef<HTMLDivElement>(null)
  const knobRef = useRef<HTMLDivElement>(null)
  const sceneRef = useRef<SceneRefs | null>(null)
  const modeRef = useRef<WalkMode>(getSavedWalkMode())
  const yawRef = useRef(0)
  const pitchRef = useRef(-0.1)
  const moveRef = useRef({ x: 0, y: 0 })
  /** Camera state preserved across scene rebuilds (item moves re-query data). */
  const camSaveRef = useRef<{ pos: THREE.Vector3; yaw: number; pitch: number; target: THREE.Vector3 } | null>(null)
  const grabbedRef = useRef<{ kind: 'fixture' | 'box'; id: string } | null>(null)
  const [mode, setMode] = useState<WalkMode>(getSavedWalkMode())
  const [fpsLocked, setFpsLocked] = useState(false)
  useWalkKeyboard(mode === 'walk', moveRef)
  useFpsPointerLook(mode === 'walk', hostRef, yawRef, pitchRef, setFpsLocked)
  const [selected, setSelected] = useState<WalkSelection>(null)
  const [held, setHeld] = useState<{ id: string; label: string } | null>(null)
  const [grabbed, setGrabbed] = useState<{ kind: 'fixture' | 'box'; id: string; label: string } | null>(null)
  // Item finder: pick something → glowing beacon + live direction HUD.
  const [findOpen, setFindOpen] = useState(false)
  const [findQuery, setFindQuery] = useState('')
  const [findTarget, setFindTarget] = useState<FindTargetInfo | null>(null)
  // Drop placement pending an on-top/underneath choice.
  const [dropChoice, setDropChoice] = useState<{
    x: number
    y: number
    fixtureId: string
    fixtureName: string
  } | null>(null)
  /** In-world container browser — grab items without leaving the walkthrough. */
  const [browseBox, setBrowseBox] = useState<{ id: string; label: string } | null>(null)
  const [eatMsg, setEatMsg] = useState<string | null>(null)
  const findTargetRef = useRef<FindTargetInfo | null>(null)
  findTargetRef.current = findTarget
  const findHudRef = useRef<HTMLDivElement>(null)
  const autoPortalRef = useRef<string | null>(null)
  const traveledDoorRef = useRef<string | null>(null)
  const onTravelRef = useRef(onTravel)
  const onExitOutsideRef = useRef(onExitOutside)
  onTravelRef.current = onTravel
  onExitOutsideRef.current = onExitOutside
  const selectedRef = useRef<WalkSelection>(null)
  selectedRef.current = selected

  const exitToWorld = (door?: WalkDoor) => {
    const s = sceneRef.current
    if (!s || !onExitOutsideRef.current) return
    onExitOutsideRef.current({
      door,
      yaw: yawRef.current,
      camX: s.camera.position.x,
      camZ: s.camera.position.z,
    })
  }

  // Traveling through a portal swaps rooms in place — clear stale state.
  useEffect(() => {
    setSelected(null)
    setHeld(null)
    setGrabbed(null)
    setFindTarget(null)
    setFindOpen(false)
    setDropChoice(null)
    grabbedRef.current = null
    camSaveRef.current = null
    autoPortalRef.current = null
    traveledDoorRef.current = null
  }, [room.id])

  useEffect(() => {
    void startWorldAmbience()
    return () => stopWorldAmbience()
  }, [])

  // Build the scene once data is in.
  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    const objectUrls: string[] = []
    const refs = buildScene(
      host,
      room,
      fixtures,
      boxes,
      items ?? [],
      looseItems ?? [],
      decorModels,
      objectUrls,
      roomNames ?? new Map(),
    )
    sceneRef.current = refs

    // Keep the locate beacon alive across data-driven rebuilds.
    const ft = findTargetRef.current
    if (ft) {
      refs.beacon.position.set(ft.x, 0, ft.z)
      refs.beacon.visible = true
    }

    // Restore the camera after a data-driven rebuild, else use mode defaults.
    const saved = camSaveRef.current
    applyMode(refs, modeRef.current, yawRef, pitchRef)
    if (saved) {
      refs.camera.position.copy(saved.pos)
      yawRef.current = saved.yaw
      pitchRef.current = saved.pitch
      if (modeRef.current === 'orbit') {
        refs.orbit.target.copy(saved.target)
        refs.orbit.update()
      } else {
        refs.camera.rotation.set(saved.pitch, saved.yaw, 0, 'YXZ')
      }
    }

    let raf = 0
    let last = performance.now()
    const fwdRay = new THREE.Vector3()
    const clockTick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      const s = sceneRef.current
      if (s) {
        if (modeRef.current === 'orbit') {
          s.orbit.update()
          const panR = s.speed * 1.1
          s.orbit.target.x = THREE.MathUtils.clamp(
            s.orbit.target.x,
            s.center.x - panR,
            s.center.x + panR,
          )
          s.orbit.target.z = THREE.MathUtils.clamp(
            s.orbit.target.z,
            s.center.z - panR,
            s.center.z + panR,
          )
          s.orbit.target.y = THREE.MathUtils.clamp(
            s.orbit.target.y,
            s.eyeH * 0.1,
            s.eyeH * 1.4,
          )
        } else {
          // Walk: joystick moves on the ground plane relative to yaw.
          const { x, y } = moveRef.current
          if (x !== 0 || y !== 0) {
            const yaw = yawRef.current
            const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw))
            const right = new THREE.Vector3(-fwd.z, 0, fwd.x)
            const delta = fwd
              .multiplyScalar(y * s.speed * dt)
              .add(right.multiplyScalar(x * s.speed * dt))
            const p = s.camera.position.add(delta)
            p.y = s.eyeH
            const pos = { x: p.x, z: p.z }
            constrainInsideRoom2D(
              pos,
              s.outline,
              s.bounds,
              s.colliders,
              s.playerR,
              grabbedRef.current?.id,
            )
            p.x = pos.x
            p.z = pos.z
          }
          s.camera.rotation.set(pitchRef.current, yawRef.current, 0, 'YXZ')
        }

        // Grabbed furniture follows the camera's look-point on the floor.
        const g = grabbedRef.current
        if (g) {
          const objs =
            g.kind === 'fixture' ? s.fixtureObjs.get(g.id) : s.boxObjs.get(g.id)
          if (objs && objs.length > 0) {
            s.camera.getWorldDirection(fwdRay)
            let t: number
            if (fwdRay.y < -0.05) {
              // Ray hits the floor: place at the hit point.
              t = -s.camera.position.y / fwdRay.y
            } else {
              // Looking level/up: hold it a fixed distance ahead.
              t = Math.max(s.W, s.H) * 0.25
            }
            const px = s.camera.position.x + fwdRay.x * t
            const pz = s.camera.position.z + fwdRay.z * t
            const pos = { x: px, z: pz }
            if (g.kind === 'box') {
              const box = boxes.find((b) => b.id === g.id)
              const fp = box ? containerFootprint(box) : { w: 0.11, h: 0.11 }
              constrainPlacedObject2D(
                pos,
                s.outline,
                fp.w * s.W * 0.5,
                fp.h * s.H * 0.5,
                0,
                s.colliders,
                g.id,
              )
            } else {
              const f = fixtures.find((fx) => fx.id === g.id)
              if (f && isWallFixtureKind(f.kind)) {
                const normOutline =
                  room.shape?.kind === 'poly' && room.shape.points.length >= 3
                    ? room.shape.points
                    : [
                        { x: 0, y: 0 },
                        { x: 1, y: 0 },
                        { x: 1, y: 1 },
                        { x: 0, y: 1 },
                      ]
                const slid = slideWallFixtureWorld(
                  normOutline,
                  0,
                  0,
                  s.W,
                  s.H,
                  pos.x,
                  pos.z,
                )
                pos.x = slid.x
                pos.z = slid.z
              } else {
                const f2 = fixtures.find((fx) => fx.id === g.id)
                const fw = (f2?.w ?? 0.1) * s.W * 0.5
                const fh = (f2?.h ?? 0.1) * s.H * 0.5
                const rotY = f2 ? (-f2.rotation * Math.PI) / 180 : 0
                constrainPlacedObject2D(pos, s.outline, fw, fh, rotY, s.colliders, g.id)
              }
            }
            for (const o of objs) {
              o.position.x = pos.x
              o.position.z = pos.z
            }
          }
        }

        if (modeRef.current === 'walk') {
          updateWalkDoors(
            s.doors,
            s.colliders,
            s.camera.position.x,
            s.camera.position.z,
            s.W,
            dt,
            undefined,
            (door) => exitToWorld(door),
            traveledDoorRef,
            (id) => onTravelRef.current?.(id),
          )
        }

        // Walk-up travel: stepping close to stairs pops the travel chip.
        if (modeRef.current === 'walk' && !grabbedRef.current) {
          const r = Math.max(s.W, s.H) * 0.12
          let near: (typeof s.portals)[number] | null = null
          for (const p of s.portals) {
            const sel = p.sel
            if (
              sel &&
              (sel.kind === 'portal' || sel.kind === 'exit') &&
              sel.portalKind === 'door'
            ) {
              continue
            }
            const dx = s.camera.position.x - p.x
            const dz = s.camera.position.z - p.z
            if (dx * dx + dz * dz < r * r) {
              near = p
              break
            }
          }
          if (near && autoPortalRef.current !== near.key) {
            autoPortalRef.current = near.key
            setSelected(near.sel)
          } else if (!near && autoPortalRef.current) {
            autoPortalRef.current = null
            const cur = selectedRef.current
            if (cur && (cur.kind === 'portal' || cur.kind === 'exit')) setSelected(null)
          }
        }

        // Locate HUD: live distance + turn direction toward the beacon.
        const ft2 = findTargetRef.current
        const hud = findHudRef.current
        if (ft2 && hud) {
          const dx = ft2.x - s.camera.position.x
          const dz = ft2.z - s.camera.position.z
          const dist = Math.hypot(dx, dz)
          const targetYaw = Math.atan2(-dx, -dz)
          let diff = targetYaw - yawRef.current
          while (diff > Math.PI) diff -= Math.PI * 2
          while (diff < -Math.PI) diff += Math.PI * 2
          const arrow =
            modeRef.current === 'orbit'
              ? '📍'
              : Math.abs(diff) < 0.35
                ? '⬆️'
                : diff > 0
                  ? '⬅️ turn left'
                  : '➡️ turn right'
          const meters = ((dist / Math.max(s.W, s.H)) * 8).toFixed(1)
          hud.textContent =
            dist < Math.max(s.W, s.H) * 0.09
              ? `🎯 RIGHT HERE — ${ft2.label} (${ft2.hint})`
              : `🔎 ${ft2.label} · ${ft2.hint} · ~${meters} m ${arrow}`
        }

        s.beaconUpdate(now / 1000)
        s.dressing.update(dt, s.camera.position)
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
      // Snapshot the camera so the next rebuild (e.g. after an item move)
      // doesn't teleport the player back to the start.
      camSaveRef.current = {
        pos: refs.camera.position.clone(),
        yaw: yawRef.current,
        pitch: pitchRef.current,
        target: refs.orbit.target.clone(),
      }
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', onResize)
      refs.orbit.dispose()
      refs.renderer.dispose()
      host.removeChild(refs.renderer.domElement)
      for (const url of objectUrls) URL.revokeObjectURL(url)
      sceneRef.current = null
    }
  }, [room, fixtures, boxes, items, looseItems, decorModels, roomNames])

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
    if (modeRef.current === 'walk' && document.pointerLockElement !== hostRef.current) {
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
    // Tap: raycast for an item / container / fixture / portal.
    const rect = host.getBoundingClientRect()
    const ndc = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1,
    )
    const ray = new THREE.Raycaster()
    ray.setFromCamera(ndc, s.camera)
    const hits = ray.intersectObjects(s.tappables, true)
    let found: WalkSelection = null
    for (const hit of hits) {
      let obj: THREE.Object3D | null = hit.object
      while (obj) {
        const u = obj.userData
        if (u.itemId && (onMoveItem || onPlaceItem)) {
          found = { kind: 'item', id: u.itemId, label: u.label, boxId: u.boxId }
          break
        }
        if (u.boxId && !u.itemId) {
          found = { kind: 'box', id: u.boxId, label: u.label }
          break
        }
        if (u.linkRoomId) {
          found = {
            kind: 'portal',
            roomId: u.linkRoomId,
            label: u.label,
            portalKind: u.portalKind,
          }
          break
        }
        if (u.exitOutside && onExitOutside) {
          found = { kind: 'exit', label: u.label, portalKind: u.portalKind }
          break
        }
        if (u.fixtureId && onMoveFixture) {
          found = { kind: 'fixture', id: u.fixtureId, label: u.label }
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
    // Screen Y grows downward — negate so push-up = forward (matches WASD W).
    moveRef.current = { x, y: -y }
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
    saveSceneMode(m)
    const s = sceneRef.current
    if (s) applyMode(s, m, yawRef, pitchRef)
  }

  const startGrab = (kind: 'fixture' | 'box', id: string, label: string) => {
    setGrabbed({ kind, id, label })
    grabbedRef.current = { kind, id }
    setSelected(null)
    const s = sceneRef.current
    const objs = kind === 'fixture' ? s?.fixtureObjs.get(id) : s?.boxObjs.get(id)
    for (const o of objs ?? []) setGhost(o, true)
  }

  const placeGrabbed = async () => {
    const g = grabbed
    const s = sceneRef.current
    if (!g || !s) return
    const objs = g.kind === 'fixture' ? s.fixtureObjs.get(g.id) : s.boxObjs.get(g.id)
    const obj = objs?.[0]
    setGrabbed(null)
    grabbedRef.current = null
    if (obj) {
      for (const o of objs ?? []) setGhost(o, false)
      const nx = Math.min(1, Math.max(0, obj.position.x / s.W))
      const ny = Math.min(1, Math.max(0, obj.position.z / s.H))
      if (g.kind === 'fixture') {
        const f = fixtures.find((fx) => fx.id === g.id)
        if (f && isWallFixtureKind(f.kind)) {
          const normOutline =
            room.shape?.kind === 'poly' && room.shape.points.length >= 3
              ? room.shape.points
              : [
                  { x: 0, y: 0 },
                  { x: 1, y: 0 },
                  { x: 1, y: 1 },
                  { x: 0, y: 1 },
                ]
          const slid = slideWallFixtureWorld(normOutline, 0, 0, s.W, s.H, obj.position.x, obj.position.z)
          await fixturesRepo.update(g.id, {
            x: slid.nx,
            y: slid.ny,
            rotation: slid.rotation,
          })
        } else {
          await onMoveFixture?.(g.id, nx, ny)
        }
      } else await onMoveBox?.(g.id, nx, ny)
    }
  }

  const cancelGrab = () => {
    setGrabbed(null)
    grabbedRef.current = null
    // Scene rebuild from the next data tick restores the real position; for
    // instant feedback just un-ghost (position resets on rebuild anyway).
    const s = sceneRef.current
    if (s && grabbed) {
      const objs =
        grabbed.kind === 'fixture' ? s.fixtureObjs.get(grabbed.id) : s.boxObjs.get(grabbed.id)
      for (const o of objs ?? []) setGhost(o, false)
    }
  }

  const placeHeldInto = async (boxId: string) => {
    if (!held) return
    const h = held
    setHeld(null)
    setSelected(null)
    await onMoveItem?.(h.id, boxId)
  }

  const resolveItem = (id: string): Item | undefined =>
    (items ?? []).find((i) => i.id === id) ?? (looseItems ?? []).find((i) => i.id === id)

  const eatItem = async (itemId: string) => {
    const it = resolveItem(itemId)
    if (!it || !isEdible(it) || !onEatItem) return
    await onEatItem(itemId)
    setHeld(null)
    setSelected(null)
    setEatMsg(`🍽️ Ate 1 serving of ${it.name}`)
    window.setTimeout(() => setEatMsg(null), 2500)
  }

  const heldItem = held ? resolveItem(held.id) : undefined
  const selectedItem =
    selected?.kind === 'item' ? resolveItem(selected.id) : undefined

  /* ------------------------------ item finder ------------------------------ */

  const startFind = (it: Item) => {
    const s = sceneRef.current
    if (!s) return
    let info: FindTargetInfo | null = null
    const loose = s.loosePos.get(it.id)
    if (loose) {
      const fx = it.surfaceFixtureId
        ? fixtures.find((f) => f.id === it.surfaceFixtureId)
        : undefined
      const hint =
        it.surface === 'under' && fx
          ? `under the ${fx.name}`
          : it.surface === 'on' && fx
            ? `on the ${fx.name}`
            : 'on the floor'
      info = { x: loose.x, z: loose.z, label: it.name, hint }
    } else {
      const box = boxes.find((b) => b.id === it.boxId)
      const bp = box ? s.boxPos.get(box.id) : undefined
      if (box && bp) info = { x: bp.x, z: bp.z, label: it.name, hint: `in ${box.label}` }
    }
    if (!info) return
    setFindTarget(info)
    s.beacon.position.set(info.x, 0, info.z)
    s.beacon.visible = true
    setFindOpen(false)
    setFindQuery('')
  }

  const stopFind = () => {
    setFindTarget(null)
    const s = sceneRef.current
    if (s) s.beacon.visible = false
  }

  // Deep link (?find=item): light the beacon as soon as the scene exists.
  const consumedFindRef = useRef(false)
  useEffect(() => {
    if (!initialFindId || consumedFindRef.current) return
    const all = [...(items ?? []), ...(looseItems ?? [])]
    const target = all.find((i) => i.id === initialFindId)
    if (!target) return
    const t = setTimeout(() => {
      consumedFindRef.current = true
      startFind(target)
    }, 250)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialFindId, items, looseItems])

  /* --------------------------- loose item dropping -------------------------- */

  const finishDrop = async (p: LoosePlacement) => {
    if (!held) return
    const h = held
    setHeld(null)
    setDropChoice(null)
    setSelected(null)
    await onPlaceItem?.(h.id, p)
  }

  const dropHeld = () => {
    const s = sceneRef.current
    if (!held || !s) return
    // Aim slightly below screen center, along the camera's view.
    const ray = new THREE.Raycaster()
    ray.setFromCamera(new THREE.Vector2(0, -0.2), s.camera)
    const hits = ray.intersectObjects([...s.tappables, s.floorMesh], true)
    let fixtureId: string | undefined
    let point: THREE.Vector3 | null = null
    for (const h of hits) {
      let o: THREE.Object3D | null = h.object
      let fid: string | undefined
      while (o) {
        if (o.userData.fixtureId) {
          fid = o.userData.fixtureId as string
          break
        }
        o = o.parent
      }
      if (fid) {
        fixtureId = fid
        point = h.point
        break
      }
      if (h.object === s.floorMesh) {
        point = h.point
        break
      }
    }
    if (!point) point = s.camera.position.clone()
    const pos = { x: point.x, z: point.z }
    constrainInsideRoom2D(pos, s.outline, s.bounds, s.colliders, s.W * 0.02)
    const nx = Math.min(0.98, Math.max(0.02, pos.x / s.W))
    const ny = Math.min(0.98, Math.max(0.02, pos.z / s.H))
    if (fixtureId) {
      const fx = fixtures.find((f) => f.id === fixtureId)
      if (fx && UNDERABLE.has(fx.kind)) {
        setDropChoice({ x: nx, y: ny, fixtureId, fixtureName: fx.name })
        return
      }
      void finishDrop({ x: nx, y: ny, surface: 'on', fixtureId })
      return
    }
    void finishDrop({ x: nx, y: ny, surface: 'floor' })
  }

  // Items grouped by container (in-world browse drawer).
  const itemsByBox = useMemo(() => {
    const map = new Map<string, Item[]>()
    for (const it of items ?? []) {
      if (it.status != null && it.status !== 'owned') continue
      if (!it.boxId) continue
      ;(map.get(it.boxId) ?? map.set(it.boxId, []).get(it.boxId)!).push(it)
    }
    for (const list of map.values()) list.sort((a, b) => a.name.localeCompare(b.name))
    return map
  }, [items])

  const browseItems = browseBox ? (itemsByBox.get(browseBox.id) ?? []) : []

  // Searchable list for the finder overlay (everything in this room).
  const findables = (() => {
    const seen = new Set<string>()
    const all: Item[] = []
    for (const it of [...(looseItems ?? []), ...(items ?? [])]) {
      if (seen.has(it.id)) continue
      if (it.status != null && it.status !== 'owned') continue
      seen.add(it.id)
      all.push(it)
    }
    const q = findQuery.trim().toLowerCase()
    return all
      .filter((it) => !q || it.name.toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, 60)
  })()

  return (
    <div className="fixed inset-0 z-50 bg-slate-900">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_42%,rgba(15,23,42,0.5)_100%)]" />
      <div
        ref={hostRef}
        className="absolute inset-0 touch-none"
        onPointerDown={onHostDown}
        onPointerMove={onHostMove}
        onPointerUp={onHostUp}
        onPointerCancel={onHostUp}
      />
      {mode === 'walk' && fpsLocked && (
        <div className="pointer-events-none absolute left-1/2 top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/70 bg-white/20 shadow-[0_0_8px_rgba(255,255,255,0.5)]" />
      )}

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
          {(items || looseItems) && (
            <button
              type="button"
              onClick={() => setFindOpen(true)}
              className="rounded-full px-2.5 py-1 text-sm text-white/80"
            >
              🔎
            </button>
          )}
          {onSetWallTexture && (
            <button
              type="button"
              title="Wall texture photo"
              onClick={async () => {
                const blob = await captureItemPhoto()
                if (blob) await onSetWallTexture(blob)
              }}
              className="rounded-full px-2.5 py-1 text-sm text-white/80"
            >
              🧱
            </button>
          )}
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

      {/* Hint / holding banner */}
      {held && dropChoice ? (
        <div className="pointer-events-none absolute inset-x-0 top-16 flex justify-center px-4">
          <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-2 rounded-2xl bg-slate-900/90 px-3 py-2 text-xs font-bold text-white shadow-lg">
            Place {held.label} where?
            <button
              type="button"
              onClick={() =>
                void finishDrop({
                  x: dropChoice.x,
                  y: dropChoice.y,
                  surface: 'on',
                  fixtureId: dropChoice.fixtureId,
                })
              }
              className="rounded-full bg-emerald-500 px-3 py-1"
            >
              🔝 On the {dropChoice.fixtureName}
            </button>
            <button
              type="button"
              onClick={() =>
                void finishDrop({
                  x: dropChoice.x,
                  y: dropChoice.y,
                  surface: 'under',
                  fixtureId: dropChoice.fixtureId,
                })
              }
              className="rounded-full bg-indigo-500 px-3 py-1"
            >
              ⬇️ Under it
            </button>
            <button
              type="button"
              onClick={() => setDropChoice(null)}
              className="rounded-full bg-white/20 px-2 py-1"
            >
              ✕
            </button>
          </div>
        </div>
      ) : held ? (
        <div className="pointer-events-none absolute inset-x-0 top-16 flex justify-center">
          <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-2 rounded-full bg-amber-500/95 py-1.5 pl-4 pr-2 text-xs font-bold text-white shadow-lg">
            ✋ {held.label} —
            {onEatItem && heldItem && isEdible(heldItem) && (
              <button
                type="button"
                onClick={() => void eatItem(held.id)}
                className="rounded-full bg-emerald-600 px-2.5 py-0.5 text-white"
              >
                🍽️ Eat
              </button>
            )}
            stash in a container, or
            {onPlaceItem && (
              <button
                type="button"
                onClick={dropHeld}
                className="rounded-full bg-white px-2.5 py-0.5 text-amber-600"
              >
                ⬇ Put down here
              </button>
            )}
            <button
              type="button"
              onClick={() => setHeld(null)}
              className="rounded-full bg-white/20 px-2 py-0.5"
            >
              ✕
            </button>
          </div>
        </div>
      ) : eatMsg ? (
        <div className="pointer-events-none absolute inset-x-0 top-16 flex justify-center">
          <p className="rounded-full bg-emerald-600/95 px-4 py-2 text-xs font-bold text-white shadow-lg">
            {eatMsg}
          </p>
        </div>
      ) : grabbed ? (
        <div className="pointer-events-none absolute inset-x-0 top-16 flex justify-center">
          <div className="pointer-events-auto flex items-center gap-2 rounded-full bg-brand-500/95 py-1.5 pl-4 pr-2 text-xs font-bold text-white shadow-lg">
            ✋ Moving {grabbed.label} — look where it should go
            <button
              type="button"
              onClick={placeGrabbed}
              className="rounded-full bg-white px-2.5 py-0.5 text-brand-600"
            >
              ⬇ Place
            </button>
            <button
              type="button"
              onClick={cancelGrab}
              className="rounded-full bg-white/20 px-2 py-0.5"
            >
              ✕
            </button>
          </div>
        </div>
      ) : (
        <p className="pointer-events-none absolute inset-x-0 top-16 text-center text-[11px] font-medium text-white/70">
          {mode === 'orbit'
            ? 'Drag to orbit · scroll/pinch to zoom · tap to select'
            : isDesktopWeb()
              ? fpsLocked
                ? 'WASD move · mouse look · Esc to release · tap to interact'
                : 'Click world to capture mouse · WASD move · tap to interact'
              : 'Stick to move · drag to look · tap items & furniture'}
        </p>
      )}

      {/* Locate HUD: live distance + direction to the beacon. */}
      {findTarget && (
        <div className="pointer-events-none absolute inset-x-0 top-24 flex justify-center px-4">
          <div className="pointer-events-auto flex items-center gap-2 rounded-full bg-emerald-600/95 py-1.5 pl-4 pr-2 text-xs font-bold text-white shadow-lg">
            <span ref={findHudRef} className="max-w-[62vw] truncate">
              🔎 {findTarget.label}…
            </span>
            <button
              type="button"
              onClick={stopFind}
              className="rounded-full bg-white/20 px-2 py-0.5"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {/* Item finder overlay */}
      {findOpen && (
        <div className="absolute inset-0 z-10 flex flex-col bg-slate-950/85 backdrop-blur-sm">
          <div className="flex items-center gap-2 p-4 pt-[max(1rem,env(safe-area-inset-top))]">
            <input
              autoFocus
              type="search"
              value={findQuery}
              onChange={(e) => setFindQuery(e.target.value)}
              placeholder="Find an item in this room…"
              className="flex-1 rounded-2xl border border-white/20 bg-white/10 px-4 py-3 text-sm text-white placeholder-white/40 outline-none"
            />
            <button
              type="button"
              onClick={() => setFindOpen(false)}
              className="rounded-full bg-white/10 px-3 py-2 text-sm font-bold text-white"
            >
              ✕
            </button>
          </div>
          <div className="no-scrollbar flex-1 overflow-y-auto px-4 pb-8">
            {findables.length === 0 ? (
              <p className="pt-10 text-center text-sm text-white/50">
                Nothing here matches. Items must be in this room's containers
                or placed loose in it.
              </p>
            ) : (
              <div className="flex flex-col gap-1.5">
                {findables.map((it) => {
                  const box = it.boxId ? boxes.find((b) => b.id === it.boxId) : undefined
                  const where = it.roomId
                    ? it.surface === 'under'
                      ? '⬇️ under furniture'
                      : it.surface === 'on'
                        ? '🔝 on furniture'
                        : '🟢 on the floor'
                    : box
                      ? `📦 in ${box.label}`
                      : 'somewhere here'
                  return (
                    <button
                      key={it.id}
                      type="button"
                      onClick={() => startFind(it)}
                      className="flex items-center justify-between rounded-xl bg-white/10 px-4 py-3 text-left active:bg-white/20"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold text-white">
                          {it.name}
                        </span>
                        <span className="block text-xs text-white/50">{where}</span>
                      </span>
                      <span className="text-lg">🎯</span>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* In-world container drawer — browse & grab without leaving. */}
      {browseBox && (
        <div className="absolute inset-0 z-10 flex flex-col bg-slate-950/85 backdrop-blur-sm">
          <div className="flex items-center justify-between gap-2 p-4 pt-[max(1rem,env(safe-area-inset-top))]">
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-white">📦 {browseBox.label}</p>
              <p className="text-xs text-white/50">
                {browseItems.length} item{browseItems.length === 1 ? '' : 's'} inside
              </p>
            </div>
            <button
              type="button"
              onClick={() => setBrowseBox(null)}
              className="rounded-full bg-white/10 px-3 py-2 text-sm font-bold text-white"
            >
              ✕
            </button>
          </div>
          <div className="no-scrollbar flex-1 overflow-y-auto px-4 pb-8">
            {browseItems.length === 0 ? (
              <p className="pt-10 text-center text-sm text-white/50">This container is empty.</p>
            ) : (
              <div className="flex flex-col gap-1.5">
                {browseItems.map((it) => (
                  <div
                    key={it.id}
                    className="flex items-center justify-between gap-2 rounded-xl bg-white/10 px-4 py-3"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-white">
                        {it.name}
                        {(it.quantity ?? 1) > 1 ? ` ×${it.quantity}` : ''}
                      </span>
                      {it.model3d && (
                        <span className="text-[10px] font-bold text-violet-300">🧊 3D model</span>
                      )}
                    </span>
                    {onMoveItem && !held && (
                      <button
                        type="button"
                        onClick={() => {
                          setHeld({ id: it.id, label: it.name })
                          setBrowseBox(null)
                          setSelected(null)
                        }}
                        className="shrink-0 rounded-full bg-amber-500 px-3 py-1.5 text-xs font-bold text-white"
                      >
                        ✋ Grab
                      </button>
                    )}
                    {held && (
                      <button
                        type="button"
                        onClick={() => void placeHeldInto(browseBox.id)}
                        className="shrink-0 rounded-full bg-emerald-500 px-3 py-1.5 text-xs font-bold text-white"
                      >
                        📥 Stash
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
          {held && (
            <p className="border-t border-white/10 px-4 py-3 text-center text-xs font-semibold text-amber-200">
              ✋ Holding {held.label} — close and tap another container to stash, or put down
              here.
            </p>
          )}
        </div>
      )}

      {/* Joystick — touch; keyboard (WASD) on desktop */}
      {mode === 'walk' && (
        <>
          <p className="absolute bottom-8 left-6 hidden rounded-full bg-slate-900/70 px-3 py-2 text-xs font-semibold text-white/80 backdrop-blur lg:block">
            WASD move · {isDesktopWeb() ? 'click + mouse look' : 'drag to look'}
          </p>
          <div
            ref={joyRef}
            className="absolute bottom-8 left-6 h-28 w-28 touch-none rounded-full border-2 border-white/25 bg-white/10 backdrop-blur lg:hidden"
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
        </>
      )}
      {selected && (
        <div className="absolute inset-x-0 bottom-8 flex justify-center">
          <div className="flex items-center gap-2 rounded-full bg-slate-900/85 py-2 pl-4 pr-2 text-white shadow-xl backdrop-blur">
            <span className="max-w-[40vw] truncate text-sm font-semibold">
              {selected.kind === 'box' && `📦 ${selected.label}`}
              {selected.kind === 'item' && `🧺 ${selected.label}`}
              {selected.kind === 'fixture' && `🛋️ ${selected.label}`}
              {selected.kind === 'portal' &&
                `${selected.portalKind === 'stairs' ? '🪜' : '🚪'} ${selected.label}`}
              {selected.kind === 'exit' && `🚪 ${selected.label}`}
            </span>

            {selected.kind === 'item' && !held && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setHeld({ id: selected.id, label: selected.label })
                    setSelected(null)
                  }}
                  className="rounded-full bg-amber-500 px-3 py-1 text-xs font-bold"
                >
                  ✋ Pick up
                </button>
                {onEatItem && selectedItem && isEdible(selectedItem) && (
                  <button
                    type="button"
                    onClick={() => void eatItem(selected.id)}
                    className="rounded-full bg-emerald-600 px-3 py-1 text-xs font-bold"
                  >
                    🍽️ Eat
                  </button>
                )}
              </>
            )}

            {selected.kind === 'box' && held && (
              <button
                type="button"
                onClick={() => placeHeldInto(selected.id)}
                className="rounded-full bg-amber-500 px-3 py-1 text-xs font-bold"
              >
                📥 Stash here
              </button>
            )}
            {selected.kind === 'box' && (items || onMoveItem) && (
              <button
                type="button"
                onClick={() => {
                  setBrowseBox({ id: selected.id, label: selected.label })
                  setSelected(null)
                }}
                className="rounded-full bg-brand-500 px-3 py-1 text-xs font-bold"
              >
                📂 Open
              </button>
            )}
            {selected.kind === 'box' && onOpenBox && !items && (
              <button
                type="button"
                onClick={() => onOpenBox(selected.id)}
                className="rounded-full bg-brand-500 px-3 py-1 text-xs font-bold"
              >
                Open
              </button>
            )}
            {selected.kind === 'box' && onMoveBox && !held && (
              <button
                type="button"
                onClick={() => startGrab('box', selected.id, selected.label)}
                className="rounded-full bg-white/15 px-3 py-1 text-xs font-bold"
              >
                ✋ Grab
              </button>
            )}
            {selected.kind === 'box' && onResizeBox && !held && (
              <>
                <button
                  type="button"
                  onClick={() => void onResizeBox(selected.id, 1 / 1.15)}
                  className="rounded-full bg-white/15 px-2.5 py-1 text-xs font-bold"
                >
                  ➖
                </button>
                <button
                  type="button"
                  onClick={() => void onResizeBox(selected.id, 1.15)}
                  className="rounded-full bg-white/15 px-2.5 py-1 text-xs font-bold"
                >
                  ➕
                </button>
              </>
            )}

            {selected.kind === 'fixture' && onResizeFixture && (
              <>
                <button
                  type="button"
                  onClick={() => void onResizeFixture(selected.id, 1 / 1.15)}
                  className="rounded-full bg-white/15 px-2.5 py-1 text-xs font-bold"
                >
                  ➖
                </button>
                <button
                  type="button"
                  onClick={() => void onResizeFixture(selected.id, 1.15)}
                  className="rounded-full bg-white/15 px-2.5 py-1 text-xs font-bold"
                >
                  ➕
                </button>
              </>
            )}
            {selected.kind === 'fixture' && onMoveFixture && (
              <button
                type="button"
                onClick={() => startGrab('fixture', selected.id, selected.label)}
                className="rounded-full bg-brand-500 px-3 py-1 text-xs font-bold"
              >
                ✋ Grab
              </button>
            )}

            {selected.kind === 'portal' && onTravel && selected.portalKind !== 'door' && (
              <button
                type="button"
                onClick={() => onTravel(selected.roomId)}
                className="rounded-full bg-brand-500 px-3 py-1 text-xs font-bold"
              >
                Travel →
              </button>
            )}
            {selected.kind === 'portal' && selected.portalKind === 'door' && room.buildingId && (
              <span className="rounded-full bg-white/10 px-3 py-1 text-xs text-white/80">
                Walk through in building world
              </span>
            )}
            {selected.kind === 'exit' && onExitOutside && (
              <button
                type="button"
                onClick={() => exitToWorld()}
                className="rounded-full bg-emerald-500 px-3 py-1 text-xs font-bold"
              >
                🏝️ Go outside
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
  const [searchParams] = useSearchParams()
  const { isPro, openPaywall } = usePro()
  const findId = searchParams.get('find') ?? undefined

  const room = useLiveQuery(() => (roomId ? roomsRepo.get(roomId) : undefined), [roomId])
  const building = useLiveQuery(
    () => (room?.buildingId ? buildingsRepo.get(room.buildingId) : undefined),
    [room?.buildingId],
  )
  const allRooms = useLiveQuery(() => db.rooms.toArray(), [])
  const roomNames = useMemo(
    () => new Map((allRooms ?? []).map((r) => [r.id, r.name])),
    [allRooms],
  )
  const boxes = useLiveQuery(
    () => (roomId ? containersRepo.listByRoom(roomId) : []),
    [roomId],
  )
  const fixtures = useLiveQuery(
    () => (roomId ? fixturesRepo.listByRoom(roomId) : []),
    [roomId],
  )
  // Items inside this room's containers — live, so a stash updates the scene.
  const items = useLiveQuery(async () => {
    if (!roomId) return []
    const roomBoxes = await containersRepo.listByRoom(roomId)
    const ids = roomBoxes.map((b) => b.id)
    return ids.length > 0 ? db.items.where('boxId').anyOf(ids).toArray() : []
  }, [roomId])
  // Items placed loose in this room (floor / on furniture / underneath).
  const looseItems = useLiveQuery(
    () => (roomId ? db.items.where('roomId').equals(roomId).toArray() : []),
    [roomId],
  )
  // Ready decor models (fixture skins).
  const decorModels = useLiveQuery(async () => {
    const ready = await db.decor.where('stage').equals('ready').toArray()
    const map = new Map<string, Blob>()
    for (const d of ready) if (d.model3d) map.set(d.id, d.model3d)
    return map
  }, [])

  useEffect(() => {
    if (!isPro) {
      openPaywall('ar-scan')
      navigate(-1)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPro])

  // Building rooms live on the island world — one continuous scene, not a separate walk page.
  useEffect(() => {
    if (!room?.buildingId || !building) return
    const idx = (allRooms ?? []).findIndex((r) => r.id === room.id)
    const at = spawnAtRoomCenter(room, Math.max(0, idx), building, allRooms ?? [])
    navigate(buildingWorldWalkPath(room.buildingId), {
      replace: true,
      state: {
        spawn: { ...at, find: findId, yaw: undefined },
      },
    })
  }, [room, building, allRooms, findId, navigate])

  if (room?.buildingId) {
    return <PageLoader />
  }

  if (!room || !boxes || !fixtures || !items || !looseItems || !isPro) {
    return <PageLoader />
  }

  return (
    <WalkScene
      room={room}
      fixtures={fixtures}
      boxes={boxes}
      items={items}
      looseItems={looseItems}
      decorModels={decorModels}
      initialFindId={findId}
      onBack={() => goBack(navigate, `/rooms/${room.id}/walk`, `/rooms/${room.id}`)}
      onTravel={(id) => {
        const target = allRooms?.find((r) => r.id === id)
        if (target?.buildingId) {
          navigate(`/buildings/${target.buildingId}/world`)
          return
        }
        navigate(`/rooms/${id}/walk`, { replace: true })
      }}
      onMoveItem={async (itemId, toBoxId) => {
        // The provenance hook logs the 'moved' event automatically; stashing
        // also clears any loose placement.
        await itemsRepo.update(itemId, {
          boxId: toBoxId,
          roomId: undefined,
          posX: undefined,
          posY: undefined,
          surface: undefined,
          surfaceFixtureId: undefined,
        })
      }}
      onPlaceItem={async (itemId, p) => {
        if (!roomId) return
        await itemsRepo.update(itemId, {
          boxId: '',
          roomId,
          posX: p.x,
          posY: p.y,
          surface: p.surface,
          surfaceFixtureId: p.fixtureId,
        })
      }}
      onMoveFixture={async (fixtureId, x, y) => {
        await fixturesRepo.update(fixtureId, { x, y })
      }}
      onResizeFixture={async (fixtureId, factor) => {
        const f = fixtures?.find((fx) => fx.id === fixtureId)
        if (!f) return
        const clampDim = (v: number) => Math.min(0.95, Math.max(0.03, v * factor))
        await fixturesRepo.update(fixtureId, { w: clampDim(f.w), h: clampDim(f.h) })
      }}
      onMoveBox={async (boxId, x, y) => {
        await containersRepo.update(boxId, { x, y })
      }}
      onResizeBox={async (boxId, factor) => {
        const box = boxes?.find((b) => b.id === boxId)
        if (!box) return
        await containersRepo.update(boxId, scaleContainerFootprint(box, factor))
      }}
      onEatItem={async (itemId) => {
        await itemsRepo.consumeServing(itemId, 'Ate in 3D walkthrough')
      }}
      onSetWallTexture={async (blob) => {
        if (!roomId) return
        await roomsRepo.update(roomId, { wallTexturePhoto: blob })
      }}
      roomNames={roomNames}
    />
  )
}

/** Dim + see-through while an object is being carried. */
function setGhost(root: THREE.Object3D, on: boolean) {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh) return
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    for (const m of mats) {
      const mat = m as THREE.MeshLambertMaterial
      mat.transparent = on ? true : mat.userData?.wasTransparent ?? false
      if (on && mat.userData) mat.userData.wasTransparent = mat.transparent
      mat.opacity = on ? 0.55 : 1
      mat.needsUpdate = true
    }
  })
}

/** Push a point out of every collider it overlaps (oriented 2D boxes). */
function loadLabelImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = src
  })
}

/** Mini printed-label texture (QR + code) for box sides in the walkthrough. */
async function createMiniLabelTexture(code: string, label: string): Promise<THREE.CanvasTexture> {
  const W = 320
  const H = 200
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, W, H)
  ctx.strokeStyle = '#111111'
  ctx.lineWidth = 4
  ctx.strokeRect(6, 6, W - 12, H - 12)

  const qrUrl = await QRCode.toDataURL(encodeBoxPayload(code), {
    errorCorrectionLevel: 'M',
    margin: 1,
    width: 128,
    color: { dark: '#000000', light: '#ffffff' },
  })
  const qrImg = await loadLabelImage(qrUrl)
  const qrSize = H - 28
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(qrImg, 12, 14, qrSize, qrSize)

  const textX = qrSize + 28
  const textW = W - textX - 16
  ctx.fillStyle = '#000000'
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.font = 'bold 22px system-ui, sans-serif'
  wrapLabelText(ctx, label, textX, 52, textW, 26, 2)
  ctx.font = 'bold 20px ui-monospace, monospace'
  ctx.fillText(code, textX, 108)
  ctx.font = '600 11px system-ui, sans-serif'
  ctx.fillStyle = '#333333'
  ctx.fillText('MANTICORE ASSET ENGINE', textX, H - 22)

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function wrapLabelText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxW: number,
  lineH: number,
  maxLines: number,
) {
  const words = text.trim().split(/\s+/)
  let line = ''
  let ly = y
  let lines = 0
  for (const word of words) {
    const test = line ? `${line} ${word}` : word
    if (ctx.measureText(test).width > maxW && line) {
      ctx.fillText(line, x, ly)
      line = word
      ly += lineH
      lines++
      if (lines >= maxLines) return
    } else {
      line = test
    }
  }
  if (line && lines < maxLines) ctx.fillText(line, x, ly)
}

/** Stick realistic mini QR labels on the four vertical faces (not top/bottom). */
async function attachBoxQrLabels(
  box: Box,
  parent: THREE.Object3D,
  size: number,
  halfH: number,
  userData: Record<string, unknown>,
  tappables: THREE.Object3D[],
  track: (obj: THREE.Object3D) => void,
) {
  const tex = await createMiniLabelTexture(box.code, box.label)
  const labelW = size * 0.62
  const labelH = size * 0.38
  const geo = new THREE.PlaneGeometry(labelW, labelH)
  const half = size / 2
  const y = halfH * 0.52
  const eps = size * 0.004
  const sides = [
    { x: 0, z: half + eps, ry: 0 },
    { x: 0, z: -(half + eps), ry: Math.PI },
    { x: half + eps, z: 0, ry: Math.PI / 2 },
    { x: -(half + eps), z: 0, ry: -Math.PI / 2 },
  ]
  for (const s of sides) {
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
    const plane = new THREE.Mesh(geo, mat)
    plane.position.set(s.x, y, s.z)
    plane.rotation.y = s.ry
    plane.userData = userData
    parent.add(plane)
    tappables.push(plane)
    track(plane)
  }
}

/** Mount an item's scanned GLB at a world spot (matches walk-scene sizing). */
function mountItemGlb(
  loader: GLTFLoader,
  blob: Blob,
  px: number,
  baseY: number,
  pz: number,
  iSize: number,
  userData: Record<string, unknown>,
  scene: THREE.Scene,
  tappables: THREE.Object3D[],
  objectUrls: string[],
  onMount?: (holder: THREE.Group) => void,
): void {
  const url = URL.createObjectURL(blob)
  objectUrls.push(url)
  const holder = new THREE.Group()
  holder.userData = userData
  holder.position.set(px, 0, pz)
  scene.add(holder)
  tappables.push(holder)
  onMount?.(holder)
  loader.load(url, (gltf) => {
    const obj = gltf.scene
    const bbox = new THREE.Box3().setFromObject(obj)
    const dims = bbox.getSize(new THREE.Vector3())
    const scale = (iSize * 2.4) / Math.max(dims.x, dims.y, dims.z, 1e-6)
    obj.scale.setScalar(scale)
    const center = bbox.getCenter(new THREE.Vector3())
    obj.position.set(-center.x * scale, baseY - bbox.min.y * scale, -center.z * scale)
    holder.add(obj)
  })
}

function applyMode(
  s: SceneRefs,
  mode: WalkMode,
  yawRef: { current: number },
  pitchRef: { current: number },
) {
  for (const m of s.wallMats) {
    m.opacity = 1
    m.transparent = false
    m.depthWrite = true
    m.needsUpdate = true
  }
  if (mode === 'orbit') {
    s.orbit.enabled = true
    const dist = Math.max(s.bounds.maxX - s.bounds.minX, s.bounds.maxZ - s.bounds.minZ)
    s.camera.position.set(s.center.x + dist * 0.8, dist * 0.9, s.center.z + dist * 0.8)
    s.orbit.target.copy(s.center)
    s.orbit.update()
  } else {
    s.orbit.enabled = false
    const spawn = findSafeSpawn2D(s.outline, s.bounds, s.colliders, s.playerR)
    s.camera.position.set(spawn.x, s.eyeH, spawn.z)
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
  items: Item[],
  looseItems: Item[],
  decorModels: Map<string, Blob> | undefined,
  objectUrls: string[],
  roomNames: Map<string, string>,
): SceneRefs {
  const W = room.mapWidth
  const H = room.mapHeight
  const S = Math.max(W, H)
  const wallH = S * 0.25
  const eyeH = wallH * 0.62
  const floor = floorStyle(room.floorStyle as FloorStyleId | undefined)
  const emojiCache = new Map<string, THREE.Texture>()

  const scene = new THREE.Scene()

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

  // Manticore World dressing: sky dome, sun, clouds, floating grass island.
  const dressing = dressWorld(scene, {
    S,
    minX: Math.min(...outline.map((p) => p.x)),
    maxX: Math.max(...outline.map((p) => p.x)),
    minZ: Math.min(...outline.map((p) => p.y)),
    maxZ: Math.max(...outline.map((p) => p.y)),
  })

  // Walls: solid boxes with door cutouts; optional photo texture.
  const wallMats: THREE.MeshLambertMaterial[] = []
  const colliders: Collider[] = []
  const walkDoors: WalkDoor[] = []
  const portals: SceneRefs['portals'] = []
  const texLoader = new THREE.TextureLoader()
  let wallTex: THREE.Texture | null = null
  if (room.wallTexturePhoto) {
    const url = URL.createObjectURL(room.wallTexturePhoto)
    objectUrls.push(url)
    wallTex = texLoader.load(url)
    wallTex.wrapS = wallTex.wrapT = THREE.RepeatWrapping
    wallTex.colorSpace = THREE.SRGBColorSpace
  }

  const doorFixtures = fixtures.filter((f) => f.kind === 'door')
  const windowFixtures = fixtures.filter((f) => f.kind === 'window')
  const fixtureObjs = new Map<string, THREE.Object3D[]>()
  const tappables: THREE.Object3D[] = []
  const loader = new GLTFLoader()
  buildRoomWalls(
    scene,
    outline,
    wallH,
    S,
    W,
    H,
    wallTex,
    doorFixtures,
    windowFixtures,
    roomNames,
    colliders,
    wallMats,
    tappables,
    walkDoors,
    portals,
    {
      fixtureObjs,
      decorSkins: decorModels,
      gltfLoader: loader,
      objectUrls,
      traverseForPortal: (portal, doorX, doorZ) => {
        if (portal.kind !== 'exit') return null
        const cx = outline.reduce((s, p) => s + p.x, 0) / outline.length
        const cz = outline.reduce((s, p) => s + p.y, 0) / outline.length
        const dx = doorX - cx
        const dz = doorZ - cz
        const len = Math.hypot(dx, dz) || 1
        return { x: doorX + (dx / len) * S * 0.06, z: doorZ + (dz / len) * S * 0.06 }
      },
    },
  )

  const boxObjs = new Map<string, THREE.Object3D[]>()
  const boxPos = new Map<string, { x: number; z: number }>()
  const loosePos = new Map<string, { x: number; z: number }>()
  const track = (map: Map<string, THREE.Object3D[]>, id: string, obj: THREE.Object3D) => {
    ;(map.get(id) ?? map.set(id, []).get(id)!).push(obj)
  }

  // Fixtures: scanned GLB meshes when available, else extruded boxes with
  // emoji billboards. Linked stairs/doors become tappable portals; everything
  // is tappable for grab-and-move.

  /**
   * Bake brightness/contrast into a loaded model's textures (one-time canvas
   * pass per texture). AI reconstructions often come out dark — this lets the
   * user fix the look without re-scanning.
   */
  const bakeModelLook = (root: THREE.Object3D, bright: number, contrast: number) => {
    if (bright === 1 && contrast === 1) return
    const baked = new Map<THREE.Texture, THREE.Texture>()
    root.traverse((node) => {
      const mesh = node as THREE.Mesh
      if (!mesh.isMesh) return
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      for (const mat of mats as THREE.MeshStandardMaterial[]) {
        if (mat.map?.image) {
          if (!baked.has(mat.map)) {
            const img = mat.map.image as CanvasImageSource & { width: number; height: number }
            if (!img.width || !img.height) continue
            const canvas = document.createElement('canvas')
            canvas.width = img.width
            canvas.height = img.height
            const ctx = canvas.getContext('2d')!
            ctx.filter = `brightness(${bright}) contrast(${contrast})`
            ctx.drawImage(img, 0, 0)
            const tex = new THREE.CanvasTexture(canvas)
            tex.colorSpace = mat.map.colorSpace
            tex.flipY = mat.map.flipY
            tex.wrapS = mat.map.wrapS
            tex.wrapT = mat.map.wrapT
            baked.set(mat.map, tex)
          }
          const tex = baked.get(mat.map)
          if (tex) {
            mat.map = tex
            mat.needsUpdate = true
          }
        } else if (mat.color) {
          mat.color.multiplyScalar(bright)
        }
      }
    })
  }
  for (const f of fixtures) {
    if (f.kind === 'door' || f.kind === 'window') continue // built into walls

    const spec = fixtureSpec(f.kind)
    const fw = f.w * W
    const fh = f.h * H
    const fH3 = wallH * (KIND_HEIGHT[f.kind] ?? 0.35)
    // Doors & stairs are ALWAYS portals: linked ones travel to their room,
    // unlinked ones lead outside (back to the world island).
    const isPortalKind = f.kind === 'stairs'
    const portal = isPortalKind && f.linkRoomId
    const userData: Record<string, unknown> = portal
      ? { linkRoomId: f.linkRoomId, label: f.name, portalKind: f.kind }
      : isPortalKind
        ? { exitOutside: true, label: f.name || 'Door', portalKind: f.kind }
        : { fixtureId: f.id, label: f.name }
    const rotY = (-f.rotation * Math.PI) / 180

    if (isPortalKind) {
      portals.push({
        key: f.id,
        x: f.x * W,
        z: f.y * H,
        sel: portal
          ? { kind: 'portal', roomId: f.linkRoomId!, label: f.name, portalKind: f.kind }
          : { kind: 'exit', label: f.name || 'Door', portalKind: f.kind },
      })
    }

    if (!NO_COLLIDE.has(f.kind)) {
      colliders.push({ id: f.id, cx: f.x * W, cz: f.y * H, hw: fw / 2, hd: fh / 2, rotY })
    }

    // Equipped decor skin beats the scan model beats the plain box.
    const skinBlob = f.skinDecorId ? decorModels?.get(f.skinDecorId) : undefined
    if (skinBlob) {
      const url = URL.createObjectURL(skinBlob)
      objectUrls.push(url)
      const holder = new THREE.Group()
      holder.userData = userData
      holder.position.set(f.x * W, 0, f.y * H)
      holder.rotation.y = rotY
      scene.add(holder)
      tappables.push(holder)
      track(fixtureObjs, f.id, holder)
      loader.load(url, (gltf) => {
        const obj = gltf.scene
        const bbox = new THREE.Box3().setFromObject(obj)
        const dims = bbox.getSize(new THREE.Vector3())
        const target = Math.max(fw, fh, fH3)
        const scale =
          (target / Math.max(dims.x, dims.y, dims.z, 1e-6)) * (f.model3dScale ?? 1)
        obj.scale.setScalar(scale)
        const center = bbox.getCenter(new THREE.Vector3())
        obj.position.set(-center.x * scale, -bbox.min.y * scale, -center.z * scale)
        holder.add(obj)
      })
      continue
    }

    if (f.model3d) {
      const url = URL.createObjectURL(f.model3d)
      objectUrls.push(url)
      const holder = new THREE.Group()
      holder.userData = userData
      holder.position.set(f.x * W, 0, f.y * H)
      holder.rotation.y = rotY
      scene.add(holder)
      tappables.push(holder)
      track(fixtureObjs, f.id, holder)
      loader.load(url, (gltf) => {
        const obj = gltf.scene
        bakeModelLook(obj, f.model3dBright ?? 1, f.model3dContrast ?? 1)
        const bbox = new THREE.Box3().setFromObject(obj)
        const dims = bbox.getSize(new THREE.Vector3())
        const target = Math.max(fw, fh, fH3)
        const scale =
          (target / Math.max(dims.x, dims.y, dims.z, 1e-6)) * (f.model3dScale ?? 1)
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
    mesh.rotation.y = rotY
    mesh.userData = userData
    scene.add(mesh)
    tappables.push(mesh)
    track(fixtureObjs, f.id, mesh)

    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: emojiSprite(spec.emoji, emojiCache), transparent: true }),
    )
    const sSize = Math.min(fw, fh) * 0.9 + S * 0.02
    sprite.scale.set(sSize, sSize, 1)
    sprite.position.set(f.x * W, fH3 + sSize * 0.55, f.y * H)
    sprite.userData = userData
    scene.add(sprite)
    tappables.push(sprite)
    track(fixtureObjs, f.id, sprite)
  }

  // Items per container (rendered on/above their container below).
  const itemsByBox = new Map<string, Item[]>()
  for (const it of items) {
    if (it.status != null && it.status !== 'owned') continue
    ;(itemsByBox.get(it.boxId) ?? itemsByBox.set(it.boxId, []).get(it.boxId)!).push(it)
  }
  // Containers: real GLB if scanned, else colored cube with side QR labels.
  for (const b of boxes) {
    if (b.x == null || b.y == null) continue
    const fp = containerFootprint(b)
    const sizeW = fp.w * W
    const sizeD = fp.h * H
    const size = containerWorldSpan(b, W, H, S)
    const px = b.x * W
    const pz = b.y * H
    const halfH = size * 0.45
    let topY = size * 0.9 // where items stack; raised for GLB models
    const boxUserData = { boxId: b.id, label: b.label }

    boxPos.set(b.id, { x: px, z: pz })
    colliders.push({
      id: b.id,
      cx: px,
      cz: pz,
      hw: sizeW * 0.55,
      hd: sizeD * 0.55,
      rotY: 0,
    })

    const holder = new THREE.Group()
    holder.userData = boxUserData
    holder.position.set(px, 0, pz)
    scene.add(holder)
    tappables.push(holder)
    track(boxObjs, b.id, holder)

    if (b.model3d) {
      const url = URL.createObjectURL(b.model3d)
      objectUrls.push(url)
      topY = size * 1.85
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
    } else {
      const cube = new THREE.Mesh(
        new THREE.BoxGeometry(sizeW, size * 0.9, sizeD),
        new THREE.MeshLambertMaterial({ color: b.color || '#6366f1' }),
      )
      cube.position.set(0, halfH, 0)
      cube.userData = boxUserData
      holder.add(cube)
    }

    void attachBoxQrLabels(
      b,
      holder,
      Math.max(sizeW, sizeD),
      b.model3d ? size * 0.65 : halfH,
      boxUserData,
      tappables,
      (obj) => track(boxObjs, b.id, obj),
    )

    // Items: little pickable tokens arranged in a ring on the container.
    // Photo billboard when the item has one, else a color-hashed cube.
    const boxItems = (itemsByBox.get(b.id) ?? []).slice(0, 6)
    boxItems.forEach((it, i) => {
      const angle = (i / Math.max(boxItems.length, 1)) * Math.PI * 2
      const ringR = boxItems.length > 1 ? size * 0.45 : 0
      const ix = px + Math.cos(angle) * ringR
      const iz = pz + Math.sin(angle) * ringR
      const iSize = size * 0.34
      const userData = { itemId: it.id, label: it.name, boxId: b.id }
      const itemY = topY + iSize * 0.55

      if (it.model3d) {
        mountItemGlb(
          loader,
          it.model3d,
          ix,
          itemY,
          iz,
          iSize,
          userData,
          scene,
          tappables,
          objectUrls,
          (holder) => track(boxObjs, b.id, holder),
        )
        return
      }

      if (it.photo) {
        const url = URL.createObjectURL(it.photo)
        objectUrls.push(url)
        const sprite = new THREE.Sprite(
          new THREE.SpriteMaterial({ map: texLoader.load(url), transparent: true }),
        )
        sprite.scale.set(iSize * 1.5, iSize * 1.5, 1)
        sprite.position.set(ix, topY + iSize * 0.9, iz)
        sprite.userData = userData
        scene.add(sprite)
        tappables.push(sprite)
        track(boxObjs, b.id, sprite)
      } else {
        const mini = new THREE.Mesh(
          new THREE.BoxGeometry(iSize, iSize, iSize),
          new THREE.MeshLambertMaterial({ color: hashColor(it.name) }),
        )
        mini.position.set(ix, topY + iSize * 0.55, iz)
        mini.rotation.y = angle
        mini.userData = userData
        scene.add(mini)
        tappables.push(mini)
        track(boxObjs, b.id, mini)
      }
    })
    if ((itemsByBox.get(b.id)?.length ?? 0) > 6) {
      const more = emojiSprite('➕', emojiCache)
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: more, transparent: true }))
      sprite.scale.set(size * 0.4, size * 0.4, 1)
      sprite.position.set(px, topY + size * 0.85, pz)
      sprite.userData = { boxId: b.id, label: b.label }
      scene.add(sprite)
      track(boxObjs, b.id, sprite)
    }
  }

  // Loose items: placed directly in the world — on the floor, on top of
  // furniture, or tucked underneath it. Photo/cutout billboard or color cube.
  const fixtureById = new Map(fixtures.map((f) => [f.id, f]))
  for (const it of looseItems) {
    if (it.posX == null || it.posY == null) continue
    if (it.status != null && it.status !== 'owned') continue
    const px = it.posX * W
    const pz = it.posY * H
    loosePos.set(it.id, { x: px, z: pz })
    const iSize = S * 0.028
    const fx = it.surfaceFixtureId ? fixtureById.get(it.surfaceFixtureId) : undefined
    let baseY = iSize * 0.55 // floor
    if (it.surface === 'on' && fx) {
      baseY = wallH * (KIND_HEIGHT[fx.kind] ?? 0.35) + iSize * 0.55
    } else if (it.surface === 'under') {
      baseY = iSize * 0.4
    }
    const userData = { itemId: it.id, label: it.name, boxId: '' }

    if (it.model3d) {
      mountItemGlb(
        loader,
        it.model3d,
        px,
        baseY,
        pz,
        iSize,
        userData,
        scene,
        tappables,
        objectUrls,
      )
      continue
    }

    const photoBlob = it.modelIcon ?? it.photo
    if (photoBlob) {
      const url = URL.createObjectURL(photoBlob)
      objectUrls.push(url)
      const mat = new THREE.SpriteMaterial({ map: texLoader.load(url), transparent: true })
      if (it.surface === 'under') mat.color = new THREE.Color(0x9aa3b2) // shaded
      const sprite = new THREE.Sprite(mat)
      sprite.scale.set(iSize * 1.7, iSize * 1.7, 1)
      sprite.position.set(px, baseY + iSize * 0.4, pz)
      sprite.userData = userData
      scene.add(sprite)
      tappables.push(sprite)
    } else {
      const mini = new THREE.Mesh(
        new THREE.BoxGeometry(iSize, iSize, iSize),
        new THREE.MeshLambertMaterial({
          color: hashColor(it.name),
          ...(it.surface === 'under' ? { transparent: true, opacity: 0.8 } : {}),
        }),
      )
      mini.position.set(px, baseY, pz)
      mini.userData = userData
      scene.add(mini)
      tappables.push(mini)
    }
  }

  // Locate beacon: a glowing pillar + floor ring, hidden until needed.
  const beacon = new THREE.Group()
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xfbbf24,
    transparent: true,
    opacity: 0.4,
    depthWrite: false,
  })
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(S * 0.014, S * 0.02, wallH * 1.5, 16, 1, true),
    beamMat,
  )
  beam.position.y = wallH * 0.75
  beacon.add(beam)
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xfbbf24,
    transparent: true,
    opacity: 0.65,
    side: THREE.DoubleSide,
    depthWrite: false,
  })
  const ring = new THREE.Mesh(new THREE.RingGeometry(S * 0.03, S * 0.045, 32), ringMat)
  ring.rotation.x = -Math.PI / 2
  ring.position.y = 0.004 * S
  beacon.add(ring)
  const pinSprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: emojiSprite('📍', emojiCache), transparent: true }),
  )
  pinSprite.scale.set(S * 0.07, S * 0.07, 1)
  pinSprite.position.y = wallH * 1.55
  beacon.add(pinSprite)
  beacon.visible = false
  scene.add(beacon)
  const beaconUpdate = (t: number) => {
    if (!beacon.visible) return
    const pulse = 1 + Math.sin(t * 4) * 0.18
    ring.scale.setScalar(pulse)
    beamMat.opacity = 0.3 + (Math.sin(t * 4) + 1) * 0.12
    pinSprite.position.y = wallH * (1.5 + Math.sin(t * 2.4) * 0.06)
  }

  // Renderer + camera.
  const renderer = new THREE.WebGLRenderer({ antialias: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.setSize(host.clientWidth, host.clientHeight)
  // Cinematic tone mapping — the single biggest "looks like a game now" win.
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.12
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
  orbit.minDistance = S * 0.12
  orbit.maxDistance = S * 6.5
  orbit.panSpeed = 0.45
  orbit.target.copy(center)

  const pad = S * 0.004
  return {
    renderer,
    scene,
    camera,
    orbit,
    wallMats,
    tappables,
    colliders,
    fixtureObjs,
    boxObjs,
    bounds: {
      minX: Math.min(...outline.map((p) => p.x)) + pad,
      maxX: Math.max(...outline.map((p) => p.x)) - pad,
      minZ: Math.min(...outline.map((p) => p.y)) + pad,
      maxZ: Math.max(...outline.map((p) => p.y)) - pad,
    },
    outline,
    eyeH,
    playerR: S * 0.025,
    speed: S * 0.45,
    center,
    W,
    H,
    dressing,
    portals,
    doors: walkDoors,
    boxPos,
    loosePos,
    floorMesh,
    beacon,
    beaconUpdate,
  }
}
