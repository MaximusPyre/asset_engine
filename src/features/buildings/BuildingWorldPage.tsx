import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import * as THREE from 'three'
import { db } from '@/db/database'
import {
  buildingsRepo,
  containersRepo,
  fixturesRepo,
  itemsRepo,
  roomsRepo,
} from '@/db/repositories'
import { worldPlaceholdersRepo } from '@/db/repositories/worldPlaceholders'
import { uuid } from '@/lib/ids'
import type {
  GardenPlant,
  GardenPlantKind,
  Item,
  WorldPlaceholder,
} from '@/types'
import { isEdible } from '@/features/items/provenance'
import { containerFootprint, scaleContainerFootprint } from '@/features/containers/containerFootprint'
import { PageLoader } from '@/components/ui/Spinner'
import { usePro } from '@/features/pro/ProContext'
import { useWalkKeyboard } from '@/hooks/useWalkKeyboard'
import { useFpsPointerLook } from '@/hooks/useFpsPointerLook'
import { isDesktopWeb } from '@/lib/platform'
import { goBack } from '@/lib/navigation'
import { startCosmicAmbience, stopWorldAmbience } from '@/features/rooms/worldAmbience'
import { useGame } from '@/features/game/useGame'
import { spendCoins, addBonusCoins, emitLoot } from '@/features/game/wallet'
import {
  pointInsideSlot,
  worldToGardenNorm,
} from './worldLayout'
import { syncBuildingDoorLinksForBuilding } from './sharedWallDoors'
import { type WorldWalkSpawn } from './worldWalkNav'
import {
  resolveBoxFindTarget,
  resolveItemFindTarget,
  yawToward,
  type FindTargetInfo,
} from '@/features/locate/worldFindTarget'
import { type LoosePlacement } from '@/features/rooms/RoomWalkPage'
import { setGhost } from '@/features/rooms/walkSceneContent'
import { roomShapePoints } from './outline'
import { isWallFixtureKind, slideWallFixtureWorld } from '@/features/rooms/wallFixtureSlide'
import {
  constrainInsideRoom2D,
  constrainPlacedObject2D,
} from '@/features/mapping/collision2d'
import { PLANT_DEFS } from '@/features/rooms/worldDressing'
import { getSavedSceneMode, saveSceneMode } from '@/features/rooms/sceneMode'
import { RARITY_INFO } from '@/features/decor/decorPacks'
import { findSlotAt } from '@/features/world/worldSceneGraph'
import { useWorldScene } from '@/features/world/useWorldScene'
import { applyModeSwitch } from '@/features/world/worldInput'
import { WorldModeBar, modeHint } from '@/features/world/WorldModeBar'
import { ForgeSheet } from '@/features/world/ForgeSheet'
import {
  ensureDefaultWorldPlaceholders,
  syncBuildPlaceholders,
} from '@/features/world/buildWizard'
import { UNDERABLE_FIXTURES, type WorldMode, type WorldRefs, type WorldSelection } from '@/features/world/worldTypes'

const UNDERABLE = UNDERABLE_FIXTURES

/**
 * Manticore World — cosmic habitat: multi-floor rooms, fly/god modes, Meshy forge placeholders.
 */

export function BuildingWorldPage() {
  const { buildingId } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const { isPro, openPaywall } = usePro()
  const game = useGame()

  type WorldNavSpawn = WorldWalkSpawn
  const navSpawnState = (location.state as { spawn?: WorldWalkSpawn } | null)?.spawn
  const spawnFromNavRef = useRef<WorldNavSpawn | null>(navSpawnState ?? null)
  const pendingFindRef = useRef<string | undefined>(navSpawnState?.find)
  const pendingFindBoxRef = useRef<string | undefined>(navSpawnState?.findBox)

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
  const structures = useLiveQuery(
    () => (buildingId ? db.structures.where('buildingId').equals(buildingId).toArray() : []),
    [buildingId],
  )
  const boxes = useLiveQuery(async () => {
    if (!rooms) return undefined
    const ids = rooms.map((r) => r.id)
    return ids.length ? db.boxes.where('roomId').anyOf(ids).toArray() : []
  }, [rooms])
  const items = useLiveQuery(async () => {
    if (!boxes) return undefined
    const ids = boxes.map((b) => b.id)
    return ids.length ? db.items.where('boxId').anyOf(ids).toArray() : []
  }, [boxes])
  const looseItems = useLiveQuery(async () => {
    if (!rooms) return undefined
    const ids = rooms.map((r) => r.id)
    return ids.length ? db.items.where('roomId').anyOf(ids).toArray() : []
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
  const readyDecor = useLiveQuery(
    () => db.decor.where('stage').equals('ready').toArray(),
    [],
  )

  const worldPlaceholders = useLiveQuery(
    () => (buildingId ? worldPlaceholdersRepo.listByBuilding(buildingId) : []),
    [buildingId],
  )
  const worldAssets = useLiveQuery(
    () => (buildingId ? db.worldAssets.where('buildingId').equals(buildingId).toArray() : []),
    [buildingId],
  )

  useEffect(() => {
    if (!rooms?.length) return
    void syncBuildingDoorLinksForBuilding(rooms)
  }, [buildingId, rooms])

  useEffect(() => {
    if (!buildingId || !building) return
    void ensureDefaultWorldPlaceholders(buildingId)
  }, [buildingId, building?.id])

  useEffect(() => {
    if (!building || !rooms || !fixtures || !structures) return
    void syncBuildPlaceholders({
      building,
      rooms,
      fixtures,
      structures,
      refRoomS: Math.max(building.mapWidth, building.mapHeight),
    })
  }, [building, rooms, fixtures, structures])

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
  const traveledDoorRef = useRef<string | null>(null)
  const grabbedRef = useRef<{ kind: 'fixture' | 'box'; id: string } | null>(null)
  const findTargetRef = useRef<FindTargetInfo | null>(null)
  const findQuestDistRef = useRef<HTMLSpanElement>(null)
  const findQuestBarRef = useRef<HTMLDivElement>(null)
  const findQuestStatusRef = useRef<HTMLParagraphElement>(null)
  const selectedRef = useRef<WorldSelection>(null)

  const [mode, setMode] = useState<WorldMode>(getSavedSceneMode())
  const [fpsLocked, setFpsLocked] = useState(false)
  const moveModes = mode === 'walk' || mode === 'fly' || mode === 'god'
  useWalkKeyboard(moveModes, moveRef)
  useFpsPointerLook(moveModes, hostRef, yawRef, pitchRef, setFpsLocked)
  const [plantMode, setPlantMode] = useState<GardenPlantKind | `decor:${string}` | null>(null)
  const [selected, setSelected] = useState<WorldSelection>(null)
  const [held, setHeld] = useState<{ id: string; label: string } | null>(null)
  const [grabbed, setGrabbed] = useState<{ kind: 'fixture' | 'box'; id: string; label: string } | null>(null)
  const [browseBox, setBrowseBox] = useState<{ id: string; label: string } | null>(null)
  const [dropChoice, setDropChoice] = useState<{
    x: number
    y: number
    fixtureId: string
    fixtureName: string
    roomId: string
  } | null>(null)
  const [findOpen, setFindOpen] = useState(false)
  const [findQuery, setFindQuery] = useState('')
  const [findTarget, setFindTarget] = useState<FindTargetInfo | null>(null)
  const [eatMsg, setEatMsg] = useState<string | null>(null)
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
  const [forgePlaceholder, setForgePlaceholder] = useState<WorldPlaceholder | null>(null)
  const [sceneEpoch, setSceneEpoch] = useState(0)
  plantModeRef.current = plantMode
  findTargetRef.current = findTarget
  selectedRef.current = selected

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

  useEffect(() => {
    void startCosmicAmbience()
    return () => stopWorldAmbience()
  }, [])

  const decorMap = useMemo(() => {
    const map = new Map<string, Blob>()
    for (const d of readyDecor ?? []) {
      if (d.model3d) map.set(d.id, d.model3d)
    }
    return map
  }, [readyDecor])

  const buildInput = useMemo(() => {
    if (!building || !rooms || !fixtures || !boxes || !structures || !items || !looseItems) {
      return null
    }
    return {
      building,
      structures,
      rooms,
      fixtures,
      boxes,
      items,
      looseItems,
      decorModels: decorMap,
      placeholders: worldPlaceholders ?? [],
      worldAssets: worldAssets ?? [],
    }
  }, [
    building,
    rooms,
    fixtures,
    boxes,
    structures,
    items,
    looseItems,
    decorMap,
    worldPlaceholders,
    worldAssets,
    sceneEpoch,
  ])

  const updateGrabbed = useCallback(
    (w: WorldRefs) => {
      const g = grabbedRef.current
      if (!g || !fixtures || !boxes) return
      const objs = g.kind === 'fixture' ? w.fixtureObjs.get(g.id) : w.boxObjs.get(g.id)
      if (!objs?.length) return
      const fwdRay = new THREE.Vector3()
      w.camera.getWorldDirection(fwdRay)
      let t: number
      if (fwdRay.y < -0.05) t = -w.camera.position.y / fwdRay.y
      else t = w.layout.refRoomS * 0.25
      const px = w.camera.position.x + fwdRay.x * t
      const pz = w.camera.position.z + fwdRay.z * t
      const pos = { x: px, z: pz }
      const slot = findSlotAt(w, px, pz) ?? findSlotAt(w, w.camera.position.x, w.camera.position.z)
      if (!slot) return
      const meta = w.roomSlotMeta.get(slot.room.id)
      if (!meta) return
      if (g.kind === 'box') {
        const box = boxes.find((b) => b.id === g.id)
        const fp = box ? containerFootprint(box) : { w: 0.11, h: 0.11 }
        constrainPlacedObject2D(
          pos,
          meta.outline,
          fp.w * meta.rw * 0.5,
          fp.h * meta.rd * 0.5,
          0,
          w.colliders,
          g.id,
        )
        for (const o of objs) {
          o.position.x = pos.x
          o.position.z = pos.z
        }
      } else {
        const f = fixtures.find((fx) => fx.id === g.id)
        if (f && isWallFixtureKind(f.kind)) {
          const normOutline = roomShapePoints(slot.room.shape)
          const slid = slideWallFixtureWorld(
            normOutline,
            slot.layout.originX,
            slot.layout.originZ,
            slot.layout.layoutW,
            slot.layout.layoutH,
            pos.x,
            pos.z,
          )
          for (const o of objs) {
            o.position.x = slid.x - slot.layout.originX
            o.position.z = slid.z - slot.layout.originZ
          }
        } else {
          const fw = (f?.w ?? 0.1) * meta.rw * 0.5
          const fh = (f?.h ?? 0.1) * meta.rd * 0.5
          const rotY = f ? (-f.rotation * Math.PI) / 180 : 0
          constrainPlacedObject2D(pos, meta.outline, fw, fh, rotY, w.colliders, g.id)
          for (const o of objs) {
            o.position.x = pos.x
            o.position.z = pos.z
          }
        }
      }
    },
    [boxes, fixtures],
  )

  useWorldScene({
    hostRef,
    buildInput,
    modeRef,
    moveRef,
    yawRef,
    pitchRef,
    worldRef,
    camSaveRef,
    spawnFromNavRef,
    findTargetRef,
    traveledDoorRef,
    grabbedRef,
    updateGrabbed,
    findQuestDistRef,
    findQuestBarRef,
    findQuestStatusRef,
    rooms,
    building,
    setMode,
  })

  const findMaps = (w: WorldRefs) => ({
    loosePos: w.loosePos,
    boxPos: w.boxPos,
    roomSlotMeta: w.roomSlotMeta,
  })

  const applyFindTarget = (info: FindTargetInfo) => {
    const w = worldRef.current
    if (!w) return
    setFindTarget(info)
    w.questGuide.setTarget(info.x, info.z)
    w.questGuide.setActive(true)
    setFindOpen(false)
    setFindQuery('')
    if (modeRef.current !== 'walk') {
      modeRef.current = 'walk'
      setMode('walk')
      saveSceneMode('walk')
      w.orbit.enabled = false
      w.camera.position.y = w.defaultSpawn.y
    }
    yawRef.current = yawToward(w.camera.position.x, w.camera.position.z, info.x, info.z)
    w.camera.rotation.set(pitchRef.current, yawRef.current, 0, 'YXZ')
  }

  // Deep link: spawn.find / spawn.findBox from Find or room-walk redirect.
  useEffect(() => {
    const findId = pendingFindRef.current
    const findBoxId = pendingFindBoxRef.current
    if (!findId && !findBoxId) return
    if (!items || !looseItems || !boxes || !fixtures) return
    const w = worldRef.current
    if (!w) return

    let info: FindTargetInfo | null = null
    if (findId) {
      const it =
        (items ?? []).find((i) => i.id === findId) ??
        (looseItems ?? []).find((i) => i.id === findId)
      if (it) info = resolveItemFindTarget(findMaps(w), it, boxes, fixtures)
      pendingFindRef.current = undefined
    } else if (findBoxId) {
      const box = boxes.find((b) => b.id === findBoxId)
      if (box) info = resolveBoxFindTarget(findMaps(w), box)
      pendingFindBoxRef.current = undefined
    }
    if (info) applyFindTarget(info)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, looseItems, boxes, fixtures])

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

  const resolveItem = (id: string): Item | undefined =>
    (items ?? []).find((i) => i.id === id) ?? (looseItems ?? []).find((i) => i.id === id)

  const heldItem = held ? resolveItem(held.id) : undefined
  const selectedItem = selected?.kind === 'item' ? resolveItem(selected.id) : undefined

  const startGrab = (kind: 'fixture' | 'box', id: string, label: string) => {
    setGrabbed({ kind, id, label })
    grabbedRef.current = { kind, id }
    setSelected(null)
    const w = worldRef.current
    const objs = kind === 'fixture' ? w?.fixtureObjs.get(id) : w?.boxObjs.get(id)
    for (const o of objs ?? []) setGhost(o, true)
  }

  const placeGrabbed = async () => {
    const g = grabbed
    const w = worldRef.current
    if (!g || !w) return
    const objs = g.kind === 'fixture' ? w.fixtureObjs.get(g.id) : w.boxObjs.get(g.id)
    const obj = objs?.[0]
    setGrabbed(null)
    grabbedRef.current = null
    if (obj) {
      for (const o of objs ?? []) setGhost(o, false)
      const slot = findSlotAt(w, obj.position.x, obj.position.z)
      if (!slot) return
      const layout = slot.layout
      const nx = Math.min(1, Math.max(0, (obj.position.x - layout.originX) / layout.layoutW))
      const ny = Math.min(1, Math.max(0, (obj.position.z - layout.originZ) / layout.layoutH))
      if (g.kind === 'fixture') {
        const f = (fixtures ?? []).find((fx) => fx.id === g.id)
        if (f && isWallFixtureKind(f.kind)) {
          const normOutline = roomShapePoints(slot.room.shape)
          const wx = layout.originX + nx * layout.layoutW
          const wz = layout.originZ + ny * layout.layoutH
          const slid = slideWallFixtureWorld(
            normOutline,
            layout.originX,
            layout.originZ,
            layout.layoutW,
            layout.layoutH,
            wx,
            wz,
          )
          await fixturesRepo.update(g.id, {
            x: slid.nx,
            y: slid.ny,
            rotation: slid.rotation,
          })
        } else {
          await fixturesRepo.update(g.id, { x: nx, y: ny })
        }
      } else await containersRepo.update(g.id, { x: nx, y: ny })
    }
  }

  const cancelGrab = () => {
    const g = grabbed
    setGrabbed(null)
    grabbedRef.current = null
    const w = worldRef.current
    if (w && g) {
      const objs = g.kind === 'fixture' ? w.fixtureObjs.get(g.id) : w.boxObjs.get(g.id)
      for (const o of objs ?? []) setGhost(o, false)
    }
  }

  const placeHeldInto = async (boxId: string) => {
    if (!held) return
    const h = held
    setHeld(null)
    setSelected(null)
    await itemsRepo.update(h.id, {
      boxId,
      roomId: undefined,
      posX: undefined,
      posY: undefined,
      surface: undefined,
      surfaceFixtureId: undefined,
    })
  }

  const eatItem = async (itemId: string) => {
    const it = resolveItem(itemId)
    if (!it || !isEdible(it)) return
    await itemsRepo.consumeServing(itemId, 'Ate in building world')
    setHeld(null)
    setSelected(null)
    setEatMsg(`🍽️ Ate 1 serving of ${it.name}`)
    window.setTimeout(() => setEatMsg(null), 2500)
  }

  const finishDrop = async (p: LoosePlacement & { roomId: string }) => {
    if (!held) return
    const h = held
    setHeld(null)
    setDropChoice(null)
    setSelected(null)
    await itemsRepo.update(h.id, {
      boxId: '',
      roomId: p.roomId,
      posX: p.x,
      posY: p.y,
      surface: p.surface,
      surfaceFixtureId: p.fixtureId,
    })
  }

  const dropHeld = () => {
    const w = worldRef.current
    if (!held || !w || !fixtures) return
    const ray = new THREE.Raycaster()
    ray.setFromCamera(new THREE.Vector2(0, -0.2), w.camera)
    const floorMeshes = w.roomFloors.map((rf) => rf.mesh)
    const hits = ray.intersectObjects([...w.tappables, ...floorMeshes], true)
    let fixtureId: string | undefined
    let roomId: string | undefined
    let point: THREE.Vector3 | null = null
    for (const h of hits) {
      let o: THREE.Object3D | null = h.object
      let fid: string | undefined
      let rid: string | undefined
      while (o) {
        if (o.userData.fixtureId) {
          fid = o.userData.fixtureId as string
          rid = o.userData.roomId as string
          break
        }
        if (o.userData.roomId && !o.userData.fixtureId && !o.userData.boxId) {
          rid = o.userData.roomId as string
        }
        o = o.parent
      }
      const floorHit = w.roomFloors.find((rf) => rf.mesh === h.object || h.object.parent === rf.mesh)
      if (fid) {
        fixtureId = fid
        roomId = rid
        point = h.point
        break
      }
      if (floorHit) {
        roomId = floorHit.roomId
        point = h.point
        break
      }
      if (rid && point == null) {
        roomId = rid
        point = h.point
      }
    }
    if (!point) point = w.camera.position.clone()
    if (!roomId) {
      const slot = findSlotAt(w, point.x, point.z)
      roomId = slot?.room.id
    }
    const meta = roomId ? w.roomSlotMeta.get(roomId) : undefined
    if (!meta || !roomId) return
    const rid = roomId
    const pos = { x: point.x, z: point.z }
    constrainInsideRoom2D(pos, meta.outline, meta.bounds, w.colliders, w.layout.refRoomS * 0.02)
    const nx = Math.min(0.98, Math.max(0.02, (pos.x - meta.rx) / meta.rw))
    const ny = Math.min(0.98, Math.max(0.02, (pos.z - meta.rz) / meta.rd))
    if (fixtureId) {
      const fx = fixtures.find((f) => f.id === fixtureId)
      if (fx && UNDERABLE.has(fx.kind)) {
        setDropChoice({ x: nx, y: ny, fixtureId, fixtureName: fx.name, roomId: rid })
        return
      }
      void finishDrop({ x: nx, y: ny, surface: 'on', fixtureId, roomId: rid })
      return
    }
    void finishDrop({ x: nx, y: ny, surface: 'floor', roomId: rid })
  }

  const startFind = (it: Item) => {
    const w = worldRef.current
    if (!w || !boxes || !fixtures) return
    const info = resolveItemFindTarget(findMaps(w), it, boxes, fixtures)
    if (!info) return
    applyFindTarget(info)
  }

  const stopFind = () => {
    setFindTarget(null)
    const w = worldRef.current
    if (w) w.questGuide.setActive(false)
  }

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
      const norm = worldToGardenNorm(hit.point.x, hit.point.z, w.layout.bounds)
      const insideRoom = w.layout.slots.some((slot) =>
        pointInsideSlot(hit.point.x, hit.point.z, slot),
      )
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
          x: norm.x,
          y: norm.y,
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
        x: norm.x,
        y: norm.y,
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

    // Normal tap: containers, furniture, lawn decor, or room floor.
    const host = hostRef.current
    if (!host) return
    const rect = host.getBoundingClientRect()
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    )
    const ray = new THREE.Raycaster()
    ray.setFromCamera(ndc, w.camera)
    const hits = ray.intersectObjects(w.tappables, true)

    if (modeRef.current === 'god') {
      for (const hit of hits) {
        let node: THREE.Object3D | null = hit.object
        while (node) {
          if (node.userData.placeholderId) {
            const ph = (worldPlaceholders ?? []).find(
              (p) => p.id === node!.userData.placeholderId,
            )
            if (ph) setForgePlaceholder(ph)
            return
          }
          node = node.parent
        }
      }
    }

    let found: WorldSelection = null
    for (const hit of hits) {
      let node: THREE.Object3D | null = hit.object
      while (node) {
        const u = node.userData
        if (u?.itemId) {
          found = {
            kind: 'item',
            id: u.itemId as string,
            label: (u.label as string) || 'Item',
            boxId: (u.boxId as string) || '',
            roomId: u.roomId as string,
          }
          break
        }
        if (u?.boxId && !u?.itemId) {
          found = {
            kind: 'box',
            id: u.boxId as string,
            label: (u.label as string) || 'Container',
            roomId: u.roomId as string,
          }
          break
        }
        if (u?.fixtureId) {
          found = {
            kind: 'fixture',
            id: u.fixtureId as string,
            label: (u.label as string) || 'Furniture',
            roomId: u.roomId as string,
          }
          break
        }
        node = node.parent
      }
      if (found) break
    }

    if (found) {
      setSelectedPlant(null)
      setSelected(found)
      return
    }

    for (const hit of hits) {
      let node: THREE.Object3D | null = hit.object
      while (node) {
        const u = node.userData
        if (u?.plantId) {
          const def = PLANT_DEFS[u.kind as GardenPlantKind]
          const pct = Math.round((u.growth as number) * 100)
          const ready = (u.growth as number) >= 1
          setSelected(null)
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
          setSelected(null)
          setSelectedPlant({
            id: u.decorPlantId as string,
            label: `🎁 ${piece?.name ?? 'Decor'}`,
            isDecor: true,
          })
          return
        }
        if (u?.roomId && !u?.fixtureId && !u?.boxId) {
          setSelectedPlant(null)
          setSelected({ kind: 'room', id: u.roomId as string, label: u.label as string })
          return
        }
        node = node.parent
      }
    }
    setSelected(null)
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

  const usesTouchLook = (m: WorldMode) => m === 'walk' || m === 'fly' || m === 'god'

  // Tap vs drag-to-look (walk / fly / god — orbit uses OrbitControls on the canvas).
  const downAt = useRef<{ x: number; y: number; moved: boolean } | null>(null)
  const onPointerDown = (e: React.PointerEvent) => {
    downAt.current = { x: e.clientX, y: e.clientY, moved: false }
    if (usesTouchLook(modeRef.current) && lookPointer.current == null) {
      lookPointer.current = { id: e.pointerId, x: e.clientX, y: e.clientY }
    }
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const d = downAt.current
    if (d && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 8) d.moved = true
    const lp = lookPointer.current
    if (usesTouchLook(modeRef.current) && lp && lp.id === e.pointerId && !fpsLocked) {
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
    // Screen Y grows downward — negate so push-up = forward (matches WASD W).
    moveRef.current = { x: dx, y: -dy }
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
    applyModeSwitch(w, next, yawRef, pitchRef)
  }

  if (!building || !rooms || !fixtures || !boxes || !structures || !items || !looseItems || !isPro)
    return <PageLoader />

  return (
    <div className="fixed inset-0 z-50 bg-[#020617]">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(99,102,241,0.12)_0%,transparent_45%,rgba(2,6,23,0.85)_100%)]" />
      <div
        ref={hostRef}
        className="h-full w-full touch-none"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
      />
      {moveModes && fpsLocked && (
        <div className="pointer-events-none absolute left-1/2 top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border border-cyan-400/70 bg-cyan-400/20 shadow-[0_0_12px_rgba(34,211,238,0.5)]" />
      )}

      {/* Top bar */}
      <div className="absolute inset-x-0 top-0 flex items-center justify-between p-3">
        <button
          type="button"
          onClick={() => goBack(navigate, location.pathname, buildingId ? `/buildings/${buildingId}` : '/')}
          className="rounded-full border border-white/10 bg-slate-950/70 px-4 py-2 text-sm font-bold text-white backdrop-blur"
        >
          ← Back
        </button>
        <span className="rounded-full border border-cyan-500/30 bg-slate-950/70 px-4 py-2 text-sm font-bold text-cyan-100 backdrop-blur">
          ✨ {building.name}
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setFindOpen(true)}
            className="rounded-full border border-white/10 bg-slate-950/70 px-3 py-2 text-sm font-bold text-white/80 backdrop-blur"
          >
            🔎
          </button>
        </div>
      </div>

      <div className="pointer-events-auto absolute inset-x-0 bottom-28 flex justify-center px-4">
        <WorldModeBar
          mode={mode}
          isPro={isPro}
          onModeChange={switchMode}
          onProRequired={() => openPaywall('ar-scan')}
        />
      </div>

      <ForgeSheet
        placeholder={forgePlaceholder}
        buildingId={building.id}
        onClose={() => setForgePlaceholder(null)}
        onForged={() => setSceneEpoch((e) => e + 1)}
      />

      {/* Status / hint line */}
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
                  roomId: dropChoice.roomId,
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
                  roomId: dropChoice.roomId,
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
            {heldItem && isEdible(heldItem) && (
              <button
                type="button"
                onClick={() => void eatItem(held.id)}
                className="rounded-full bg-emerald-600 px-2.5 py-0.5 text-white"
              >
                🍽️ Eat
              </button>
            )}
            stash in a container, or
            <button
              type="button"
              onClick={dropHeld}
              className="rounded-full bg-white px-2.5 py-0.5 text-amber-600"
            >
              ⬇ Put down here
            </button>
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
              onClick={() => void placeGrabbed()}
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
      ) : findTarget ? (
        <div className="pointer-events-none absolute inset-x-0 top-14 flex justify-center px-3">
          <div className="pointer-events-auto w-full max-w-sm overflow-hidden rounded-2xl border border-amber-400/40 bg-slate-950/88 shadow-2xl backdrop-blur-md">
            <div className="flex items-start justify-between gap-2 border-b border-white/10 px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-amber-400">
                  Quest · Find
                </p>
                <p className="truncate text-sm font-bold text-white">{findTarget.label}</p>
                <p className="truncate text-[11px] text-slate-400">{findTarget.hint}</p>
              </div>
              <button
                type="button"
                onClick={stopFind}
                className="shrink-0 rounded-lg bg-white/10 px-2 py-1 text-[10px] font-bold text-white"
              >
                Cancel
              </button>
            </div>
            <div className="px-3 py-2.5">
              <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold text-sky-300">
                <p ref={findQuestStatusRef}>Follow the blue trail</p>
                <span ref={findQuestDistRef} className="tabular-nums text-amber-300">
                  —
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-slate-800">
                <div
                  ref={findQuestBarRef}
                  className="h-full rounded-full bg-gradient-to-r from-sky-500 via-cyan-400 to-amber-400 transition-[width] duration-150"
                  style={{ width: '0%' }}
                />
              </div>
            </div>
          </div>
        </div>
      ) : msg ? (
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
        <p className="pointer-events-none absolute inset-x-0 top-16 text-center text-[11px] font-medium text-white/70">
          {modeHint(mode, fpsLocked, isDesktopWeb())}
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

      {/* Joystick — touch; keyboard (WASD) on desktop */}
      {moveModes && (
        <>
          <p className="absolute bottom-24 left-6 hidden rounded-full bg-slate-900/70 px-3 py-2 text-xs font-semibold text-white/80 backdrop-blur lg:block">
            WASD move · {isDesktopWeb() ? 'click + mouse look' : 'drag to look'}
            {mode === 'god' ? ' · tap ✨ placeholders to forge' : ''}
          </p>
          <div
            ref={joyRef}
            className="absolute bottom-24 left-6 h-28 w-28 touch-none rounded-full border-2 border-white/25 bg-white/10 backdrop-blur lg:hidden"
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

      {/* Selection chip — full walk gameplay */}
      {selected && (
        <div className="absolute inset-x-0 bottom-28 flex justify-center">
          <div className="flex items-center gap-2 rounded-full bg-slate-900/85 py-2 pl-4 pr-2 text-white shadow-xl backdrop-blur">
            <span className="max-w-[40vw] truncate text-sm font-semibold">
              {selected.kind === 'box' && `📦 ${selected.label}`}
              {selected.kind === 'item' && `🧺 ${selected.label}`}
              {selected.kind === 'fixture' && `🛋️ ${selected.label}`}
              {selected.kind === 'room' && `🚪 ${selected.label}`}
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
                {selectedItem && isEdible(selectedItem) && (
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
                onClick={() => void placeHeldInto(selected.id)}
                className="rounded-full bg-amber-500 px-3 py-1 text-xs font-bold"
              >
                📥 Stash here
              </button>
            )}
            {selected.kind === 'box' && !held && (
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
            {selected.kind === 'box' && !held && (
              <button
                type="button"
                onClick={() => startGrab('box', selected.id, selected.label)}
                className="rounded-full bg-white/15 px-3 py-1 text-xs font-bold"
              >
                ✋ Grab
              </button>
            )}
            {selected.kind === 'box' && !held && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    const box = boxes.find((b) => b.id === selected.id)
                    if (box) void containersRepo.update(selected.id, scaleContainerFootprint(box, 1 / 1.15))
                  }}
                  className="rounded-full bg-white/15 px-2.5 py-1 text-xs font-bold"
                >
                  ➖
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const box = boxes.find((b) => b.id === selected.id)
                    if (box) void containersRepo.update(selected.id, scaleContainerFootprint(box, 1.15))
                  }}
                  className="rounded-full bg-white/15 px-2.5 py-1 text-xs font-bold"
                >
                  ➕
                </button>
              </>
            )}

            {selected.kind === 'fixture' && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    const f = fixtures.find((fx) => fx.id === selected.id)
                    if (!f) return
                    const clampDim = (v: number) => Math.min(0.95, Math.max(0.03, v * (1 / 1.15)))
                    void fixturesRepo.update(selected.id, { w: clampDim(f.w), h: clampDim(f.h) })
                  }}
                  className="rounded-full bg-white/15 px-2.5 py-1 text-xs font-bold"
                >
                  ➖
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const f = fixtures.find((fx) => fx.id === selected.id)
                    if (!f) return
                    const clampDim = (v: number) => Math.min(0.95, Math.max(0.03, v * 1.15))
                    void fixturesRepo.update(selected.id, { w: clampDim(f.w), h: clampDim(f.h) })
                  }}
                  className="rounded-full bg-white/15 px-2.5 py-1 text-xs font-bold"
                >
                  ➕
                </button>
                <button
                  type="button"
                  onClick={() => startGrab('fixture', selected.id, selected.label)}
                  className="rounded-full bg-brand-500 px-3 py-1 text-xs font-bold"
                >
                  ✋ Grab
                </button>
              </>
            )}

            {selected.kind === 'room' && (
              <button
                type="button"
                onClick={() => {
                  navigate(`/rooms/${selected.id}`)
                  setSelected(null)
                }}
                className="rounded-full bg-brand-500 px-3 py-1 text-xs font-bold"
              >
                Open room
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

      {/* In-world container drawer */}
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
                    </span>
                    {!held && (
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
              placeholder="Find an item in this building…"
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
              <p className="pt-10 text-center text-sm text-white/50">Nothing here matches.</p>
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
    </div>
  )
}
