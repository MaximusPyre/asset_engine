import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { dressWorld, type Dressing } from './worldDressing'
import { db } from '@/db/database'
import { containersRepo, fixturesRepo, itemsRepo, roomsRepo } from '@/db/repositories'
import { fixtureSpec } from '@/features/mapping/fixtureCatalog'
import { floorStyle, type FloorStyleId } from '@/features/mapping/floorStyles'
import { containerEmoji } from '@/features/containers/containerTypes'
import { usePro } from '@/features/pro/ProContext'
import { PageLoader } from '@/components/ui/Spinner'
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
}

/** Kinds you can walk over / through — no collision box. */
const NO_COLLIDE = new Set(['rug', 'carpet', 'door', 'window', 'discoball'])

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
  eyeH: number
  playerR: number
  speed: number
  center: THREE.Vector3
  W: number
  H: number
  /** Animated world dressing (clouds, floating rocks). */
  dressing: Dressing
}

type Selection =
  | { kind: 'box'; id: string; label: string }
  | { kind: 'portal'; roomId: string; label: string; portalKind: string }
  | { kind: 'item'; id: string; label: string; boxId: string }
  | { kind: 'fixture'; id: string; label: string }
  | null

export interface WalkSceneProps {
  room: Room
  fixtures: Fixture[]
  boxes: Box[]
  /** Items inside this room's containers; omit (tours) to hide inventory. */
  items?: Item[]
  /** Title pill text; defaults to the room name. */
  title?: string
  onBack: () => void
  /** Open a tapped container; omit (tours) to hide the Open action. */
  onOpenBox?: (boxId: string) => void
  /** Travel through a linked stairs/door portal. */
  onTravel: (roomId: string) => void
  /** Move an item into another container; omit to disable the pickup game. */
  onMoveItem?: (itemId: string, toBoxId: string) => void | Promise<void>
  /** Reposition a fixture (normalized 0-1 coords); omit to disable grabbing. */
  onMoveFixture?: (fixtureId: string, x: number, y: number) => void | Promise<void>
  /** Reposition a container (normalized 0-1 coords). */
  onMoveBox?: (boxId: string, x: number, y: number) => void | Promise<void>
  /** Scale a fixture's footprint by a factor (live resize from inside the walkthrough). */
  onResizeFixture?: (fixtureId: string, factor: number) => void | Promise<void>
}

/** The walkthrough engine: renders any room data, local or visited. */
export function WalkScene({
  room,
  fixtures,
  boxes,
  items,
  title,
  onBack,
  onOpenBox,
  onTravel,
  onMoveItem,
  onMoveFixture,
  onMoveBox,
  onResizeFixture,
}: WalkSceneProps) {
  const hostRef = useRef<HTMLDivElement>(null)
  const joyRef = useRef<HTMLDivElement>(null)
  const knobRef = useRef<HTMLDivElement>(null)
  const sceneRef = useRef<SceneRefs | null>(null)
  const modeRef = useRef<WalkMode>('orbit')
  const yawRef = useRef(0)
  const pitchRef = useRef(-0.1)
  const moveRef = useRef({ x: 0, y: 0 })
  /** Camera state preserved across scene rebuilds (item moves re-query data). */
  const camSaveRef = useRef<{ pos: THREE.Vector3; yaw: number; pitch: number; target: THREE.Vector3 } | null>(null)
  const grabbedRef = useRef<{ kind: 'fixture' | 'box'; id: string } | null>(null)
  const [mode, setMode] = useState<WalkMode>('orbit')
  const [selected, setSelected] = useState<Selection>(null)
  const [held, setHeld] = useState<{ id: string; label: string } | null>(null)
  const [grabbed, setGrabbed] = useState<{ kind: 'fixture' | 'box'; id: string; label: string } | null>(null)

  // Traveling through a portal swaps rooms in place — clear stale state.
  useEffect(() => {
    setSelected(null)
    setHeld(null)
    setGrabbed(null)
    grabbedRef.current = null
    camSaveRef.current = null
  }, [room.id])

  // Build the scene once data is in.
  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    const objectUrls: string[] = []
    const refs = buildScene(host, room, fixtures, boxes, items ?? [], objectUrls)
    sceneRef.current = refs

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
            resolveCollisions(p, s.colliders, s.playerR, grabbedRef.current?.id)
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
            const px = Math.min(
              s.bounds.maxX,
              Math.max(s.bounds.minX, s.camera.position.x + fwdRay.x * t),
            )
            const pz = Math.min(
              s.bounds.maxZ,
              Math.max(s.bounds.minZ, s.camera.position.z + fwdRay.z * t),
            )
            for (const o of objs) {
              o.position.x = px
              o.position.z = pz
            }
          }
        }

        s.dressing.update(dt)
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
  }, [room, fixtures, boxes, items])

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
    // Tap: raycast for an item / container / fixture / portal.
    const rect = host.getBoundingClientRect()
    const ndc = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1,
    )
    const ray = new THREE.Raycaster()
    ray.setFromCamera(ndc, s.camera)
    const hits = ray.intersectObjects(s.tappables, true)
    let found: Selection = null
    for (const hit of hits) {
      let obj: THREE.Object3D | null = hit.object
      while (obj) {
        const u = obj.userData
        if (u.itemId && onMoveItem) {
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
      if (g.kind === 'fixture') await onMoveFixture?.(g.id, nx, ny)
      else await onMoveBox?.(g.id, nx, ny)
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

      {/* Hint / holding banner */}
      {held ? (
        <div className="pointer-events-none absolute inset-x-0 top-16 flex justify-center">
          <div className="pointer-events-auto flex items-center gap-2 rounded-full bg-amber-500/95 py-1.5 pl-4 pr-2 text-xs font-bold text-white shadow-lg">
            ✋ Holding {held.label} — tap a container to stash it
            <button
              type="button"
              onClick={() => setHeld(null)}
              className="rounded-full bg-white/20 px-2 py-0.5"
            >
              ✕
            </button>
          </div>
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
        <p className="pointer-events-none absolute inset-x-0 top-16 text-center text-[11px] font-medium text-white/60">
          {mode === 'orbit'
            ? 'Drag to orbit · pinch to zoom · tap things'
            : 'Stick to move · drag to look · tap items & furniture'}
        </p>
      )}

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

      {/* Selection chip */}
      {selected && (
        <div className="absolute inset-x-0 bottom-8 flex justify-center">
          <div className="flex items-center gap-2 rounded-full bg-slate-900/85 py-2 pl-4 pr-2 text-white shadow-xl backdrop-blur">
            <span className="max-w-[40vw] truncate text-sm font-semibold">
              {selected.kind === 'box' && `📦 ${selected.label}`}
              {selected.kind === 'item' && `🧺 ${selected.label}`}
              {selected.kind === 'fixture' && `🛋️ ${selected.label}`}
              {selected.kind === 'portal' &&
                `${selected.portalKind === 'stairs' ? '🪜' : '🚪'} ${selected.label}`}
            </span>

            {selected.kind === 'item' && !held && (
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
            {selected.kind === 'box' && onOpenBox && (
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

            {selected.kind === 'portal' && (
              <button
                type="button"
                onClick={() => onTravel(selected.roomId)}
                className="rounded-full bg-brand-500 px-3 py-1 text-xs font-bold"
              >
                Travel →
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
  // Items inside this room's containers — live, so a stash updates the scene.
  const items = useLiveQuery(async () => {
    if (!roomId) return []
    const roomBoxes = await containersRepo.listByRoom(roomId)
    const ids = roomBoxes.map((b) => b.id)
    return ids.length > 0 ? db.items.where('boxId').anyOf(ids).toArray() : []
  }, [roomId])

  useEffect(() => {
    if (!isPro) {
      openPaywall('ar-scan')
      navigate(-1)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPro])

  if (!room || !boxes || !fixtures || !items || !isPro) return <PageLoader />

  return (
    <WalkScene
      room={room}
      fixtures={fixtures}
      boxes={boxes}
      items={items}
      onBack={() => navigate(-1)}
      onOpenBox={(id) => navigate(`/containers/${id}`)}
      onTravel={(id) => navigate(`/rooms/${id}/walk`, { replace: true })}
      onMoveItem={async (itemId, toBoxId) => {
        // The provenance hook logs the 'moved' event automatically.
        await itemsRepo.update(itemId, { boxId: toBoxId })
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
function resolveCollisions(
  p: THREE.Vector3,
  colliders: Collider[],
  r: number,
  skipId?: string,
) {
  for (const c of colliders) {
    if (skipId && c.id === skipId) continue
    const dx = p.x - c.cx
    const dz = p.z - c.cz
    const cos = Math.cos(c.rotY)
    const sin = Math.sin(c.rotY)
    // World → collider-local.
    let lx = dx * cos + dz * sin
    let lz = -dx * sin + dz * cos
    const px = c.hw + r - Math.abs(lx)
    const pz = c.hd + r - Math.abs(lz)
    if (px <= 0 || pz <= 0) continue
    // Push out along the shallower axis.
    if (px < pz) lx += (lx >= 0 ? 1 : -1) * px
    else lz += (lz >= 0 ? 1 : -1) * pz
    // Local → world.
    p.x = c.cx + lx * cos - lz * sin
    p.z = c.cz + lx * sin + lz * cos
  }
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
  items: Item[],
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

  // Walls: warm plaster with a slate baseboard and a thin top cap so they
  // read as real architecture instead of floating glass panes.
  const wallMats: THREE.MeshLambertMaterial[] = []
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i]!
    const b = outline[(i + 1) % outline.length]!
    const len = Math.hypot(b.x - a.x, b.y - a.y)
    if (len < 1e-6) continue
    const mx = (a.x + b.x) / 2
    const mz = (a.y + b.y) / 2
    const rot = -Math.atan2(b.y - a.y, b.x - a.x)

    const mat = new THREE.MeshLambertMaterial({
      color: 0xf3eee6,
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
    wallMats.push(mat)
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(len, wallH), mat)
    wall.position.set(mx, wallH / 2, mz)
    wall.rotation.y = rot
    scene.add(wall)

    const trimMat = new THREE.MeshLambertMaterial({
      color: 0x8b9bb0,
      transparent: true,
      opacity: 0.5,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
    wallMats.push(trimMat)
    const baseboard = new THREE.Mesh(new THREE.PlaneGeometry(len, wallH * 0.07), trimMat)
    baseboard.position.set(mx, wallH * 0.035, mz)
    baseboard.rotation.y = rot
    scene.add(baseboard)
    const cap = new THREE.Mesh(new THREE.PlaneGeometry(len, wallH * 0.03), trimMat)
    cap.position.set(mx, wallH * 0.985, mz)
    cap.rotation.y = rot
    scene.add(cap)
  }

  const tappables: THREE.Object3D[] = []
  const colliders: Collider[] = []
  const fixtureObjs = new Map<string, THREE.Object3D[]>()
  const boxObjs = new Map<string, THREE.Object3D[]>()
  const track = (map: Map<string, THREE.Object3D[]>, id: string, obj: THREE.Object3D) => {
    ;(map.get(id) ?? map.set(id, []).get(id)!).push(obj)
  }

  // Fixtures: scanned GLB meshes when available, else extruded boxes with
  // emoji billboards. Linked stairs/doors become tappable portals; everything
  // is tappable for grab-and-move.
  const loader = new GLTFLoader()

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
    const spec = fixtureSpec(f.kind)
    const fw = f.w * W
    const fh = f.h * H
    const fH3 = wallH * (KIND_HEIGHT[f.kind] ?? 0.35)
    const portal = (f.kind === 'stairs' || f.kind === 'door') && f.linkRoomId
    const userData: Record<string, unknown> = portal
      ? { linkRoomId: f.linkRoomId, label: f.name, portalKind: f.kind }
      : { fixtureId: f.id, label: f.name }
    const rotY = (-f.rotation * Math.PI) / 180

    if (!NO_COLLIDE.has(f.kind)) {
      colliders.push({ id: f.id, cx: f.x * W, cz: f.y * H, hw: fw / 2, hd: fh / 2, rotY })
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
  const texLoader = new THREE.TextureLoader()

  // Containers: real GLB if scanned, else colored cube + icon/emoji billboard.
  for (const b of boxes) {
    if (b.x == null || b.y == null) continue
    const size = S * 0.055
    const px = b.x * W
    const pz = b.y * H
    let topY = size * 0.9 // where items stack; raised for GLB models

    colliders.push({ id: b.id, cx: px, cz: pz, hw: size * 0.7, hd: size * 0.7, rotY: 0 })

    if (b.model3d) {
      const url = URL.createObjectURL(b.model3d)
      objectUrls.push(url)
      const holder = new THREE.Group()
      holder.userData = { boxId: b.id, label: b.label }
      holder.position.set(px, 0, pz)
      scene.add(holder)
      tappables.push(holder)
      track(boxObjs, b.id, holder)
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
        new THREE.BoxGeometry(size, size * 0.9, size),
        new THREE.MeshLambertMaterial({ color: b.color || '#6366f1' }),
      )
      cube.position.set(px, size * 0.45, pz)
      cube.userData = { boxId: b.id, label: b.label }
      scene.add(cube)
      tappables.push(cube)
      track(boxObjs, b.id, cube)

      let tex: THREE.Texture | null = null
      if (b.modelIcon) {
        const url = URL.createObjectURL(b.modelIcon)
        objectUrls.push(url)
        tex = texLoader.load(url)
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
      track(boxObjs, b.id, sprite)
    }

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
    colliders,
    fixtureObjs,
    boxObjs,
    bounds: {
      minX: Math.min(...outline.map((p) => p.x)) + pad,
      maxX: Math.max(...outline.map((p) => p.x)) - pad,
      minZ: Math.min(...outline.map((p) => p.y)) + pad,
      maxZ: Math.max(...outline.map((p) => p.y)) - pad,
    },
    eyeH,
    playerR: S * 0.025,
    speed: S * 0.45,
    center,
    W,
    H,
    dressing,
  }
}
