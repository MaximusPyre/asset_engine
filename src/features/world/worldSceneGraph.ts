import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type {
  Building,
  Box,
  Fixture,
  Item,
  Room,
  Structure,
  WorldAsset,
  WorldPlaceholder,
} from '@/types'
import type { Collider2D } from '@/features/mapping/collision2d'
import { floorStyle, type FloorStyleId } from '@/features/mapping/floorStyles'
import {
  computeRoomWallPassages,
  filterWorldDoorFixtures,
  gardenNormToWorld,
  layoutBuildingWorld,
  snapLinkedPortalDoors,
  spawnPastLinkedDoor,
  safeSpawnInSlot,
  pointInsideSlot,
  type WorldRoomSlot,
} from '@/features/buildings/worldLayout'
import { populateRoomWalkContent, slotRoomBounds } from '@/features/rooms/walkSceneContent'
import { buildRoomWalls, type WalkDoor } from '@/features/rooms/roomWalkWalls'
import {
  makePlantMesh,
  plantGrowth,
  PLANT_DEFS,
} from '@/features/rooms/worldDressing'
import {
  dressWorldScene,
  worldClearColor,
  worldToneExposure,
} from '@/features/world/worldDressingTheme'
import {
  assetBlobForPlaceholder,
  loadPlaceholderAsset,
  makePlaceholderMesh,
} from '@/features/world/placeholderMesh'
import { createQuestGuide3D } from '@/features/locate/questTrail3d'
import type { RoomSlotMeta, WorldRefs } from '@/features/world/worldTypes'

function labelTexture(text: string): THREE.Texture {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 128
  const ctx = canvas.getContext('2d')!
  ctx.font = 'bold 52px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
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

function groupPeerIds(room: Room, slots: WorldRoomSlot[]): Set<string> | undefined {
  if (!room.buildingGroupId) return undefined
  const ids = new Set<string>()
  for (const s of slots) {
    if (s.room.id !== room.id && s.room.buildingGroupId === room.buildingGroupId) {
      ids.add(s.room.id)
    }
  }
  return ids.size ? ids : undefined
}

export interface BuildWorldSceneInput {
  host: HTMLDivElement
  building: Building
  structures: Structure[]
  rooms: Room[]
  fixtures: Fixture[]
  boxes: Box[]
  items: Item[]
  looseItems: Item[]
  decorModels: Map<string, Blob>
  placeholders: WorldPlaceholder[]
  worldAssets: WorldAsset[]
  objectUrls: string[]
}

/** Assemble the full Manticore World WebGL scene graph. */
export function buildWorldScene(input: BuildWorldSceneInput): WorldRefs {
  const {
    host,
    building,
    structures,
    rooms,
    fixtures,
    boxes,
    items,
    looseItems,
    decorModels,
    placeholders,
    worldAssets,
    objectUrls,
  } = input

  const W = building.mapWidth
  const H = building.mapHeight
  const S = Math.max(W, H)

  const layout = layoutBuildingWorld(rooms, W, H, fixtures)
  const { bounds, refRoomS, walkCx, walkCz, walkS } = layout
  const wallH = refRoomS * 0.25
  const eyeH = wallH * 0.62
  const playerRadius = eyeH * 0.11

  const groundSlots = layout.slots.filter((s) => s.floorLevel === 0)
  const firstSlot = groundSlots[0] ?? layout.slots[0]

  const emojiCache = new Map<string, THREE.Texture>()
  const loader = new GLTFLoader()

  const scene = new THREE.Scene()
  const dressing = dressWorldScene(scene, {
    S: refRoomS,
    minX: bounds.minX,
    maxX: bounds.maxX,
    minZ: bounds.minZ,
    maxZ: bounds.maxZ,
    sparse: false,
  })

  const tappables: THREE.Object3D[] = []
  const ground: THREE.Object3D[] = []
  const colliders: Collider2D[] = []
  const texLoader = new THREE.TextureLoader()
  const walkDoors: WalkDoor[] = []
  const roomOutlines: WorldRefs['roomOutlines'] = []
  const roomNames = new Map(rooms.map((r) => [r.id, r.name]))
  const wallMats: THREE.MeshLambertMaterial[] = []
  const fixtureObjs = new Map<string, THREE.Object3D[]>()
  const boxObjs = new Map<string, THREE.Object3D[]>()
  const boxPos = new Map<string, { x: number; z: number }>()
  const loosePos = new Map<string, { x: number; z: number }>()
  const roomFloors: WorldRefs['roomFloors'] = []
  const roomSlotMeta = new Map<string, RoomSlotMeta>()
  const placeholderObjs = new Map<string, THREE.Object3D>()

  const itemsByRoom = new Map<string, Item[]>()
  for (const it of items) {
    if (it.status != null && it.status !== 'owned') continue
    const box = boxes.find((b) => b.id === it.boxId)
    if (!box?.roomId) continue
    ;(itemsByRoom.get(box.roomId) ?? itemsByRoom.set(box.roomId, []).get(box.roomId)!).push(it)
  }
  const looseByRoom = new Map<string, Item[]>()
  for (const it of looseItems) {
    if (!it.roomId) continue
    if (it.status != null && it.status !== 'owned') continue
    ;(looseByRoom.get(it.roomId) ?? looseByRoom.set(it.roomId, []).get(it.roomId)!).push(it)
  }

  const islandMargin = refRoomS * 0.55
  const walkBounds = {
    minX: bounds.minX - islandMargin,
    maxX: bounds.maxX + islandMargin,
    minZ: bounds.minZ - islandMargin,
    maxZ: bounds.maxZ + islandMargin,
  }

  const m = islandMargin
  const plate = new THREE.Mesh(
    new THREE.PlaneGeometry(bounds.maxX - bounds.minX + m, bounds.maxZ - bounds.minZ + m).rotateX(
      -Math.PI / 2,
    ),
    new THREE.MeshBasicMaterial({ visible: false }),
  )
  plate.position.set(walkCx, 0.001 * refRoomS, walkCz)
  scene.add(plate)
  ground.push(plate)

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

  const worldDoorsByRoom = filterWorldDoorFixtures(layout.slots, fixturesByRoom)
  const wallPassages = computeRoomWallPassages(layout.slots, fixturesByRoom)
  const sharedWallSkips = wallPassages.skip
  const portalDoorSegments = wallPassages.portalSegments

  for (const slot of layout.slots) {
    const { room, rx, rz, rw, rd, localOutline, layout: roomLayout, floorY } = slot
    const style = floorStyle(room.floorStyle as FloorStyleId | undefined)
    const slabT = refRoomS * 0.006
    const userData = { roomId: room.id, label: room.name }
    const roomOutline = localOutline.map((p) => ({
      x: p.x + roomLayout.originX,
      y: p.y + roomLayout.originZ,
    }))
    const roomWallH = wallH
    const roomS = roomLayout.sceneSpan

    roomOutlines.push({
      roomId: room.id,
      outline: roomOutline.map((p) => ({ x: p.x, y: p.y })),
      floorY,
    })

    const slab = new THREE.Mesh(
      new THREE.BoxGeometry(rw, slabT, rd),
      new THREE.MeshLambertMaterial({ color: style.base }),
    )
    slab.position.set(rx + rw / 2, floorY + slabT / 2, rz + rd / 2)
    slab.userData = userData
    scene.add(slab)
    tappables.push(slab)

    let wallTex: THREE.Texture | null = null
    if (room.wallTexturePhoto) {
      const url = URL.createObjectURL(room.wallTexturePhoto)
      objectUrls.push(url)
      wallTex = texLoader.load(url)
      wallTex.wrapS = wallTex.wrapT = THREE.RepeatWrapping
      wallTex.colorSpace = THREE.SRGBColorSpace
    }

    const roomShape = new THREE.Shape(roomOutline.map((p) => new THREE.Vector2(p.x, p.y)))
    const roomFloorGeo = new THREE.ShapeGeometry(roomShape)
    roomFloorGeo.rotateX(Math.PI / 2)
    const roomFloor = new THREE.Mesh(
      roomFloorGeo,
      new THREE.MeshLambertMaterial({ color: style.base, side: THREE.DoubleSide }),
    )
    roomFloor.position.y = floorY + slabT
    roomFloor.userData = userData
    scene.add(roomFloor)
    roomFloors.push({ roomId: room.id, mesh: roomFloor, slot })
    roomSlotMeta.set(room.id, {
      outline: roomOutline,
      bounds: slotRoomBounds(
        roomLayout.originX,
        roomLayout.originZ,
        roomLayout.layoutW,
        roomLayout.layoutH,
        refRoomS * 0.004,
      ),
      rx: roomLayout.originX,
      rz: roomLayout.originZ,
      rw: roomLayout.layoutW,
      rd: roomLayout.layoutH,
      floorY,
    })

    const doorFixtures = snapLinkedPortalDoors(
      slot,
      layout.slots,
      worldDoorsByRoom.get(room.id) ?? [],
    )
    const windowFixtures = (fixturesByRoom.get(room.id) ?? []).filter((f) => f.kind === 'window')

    buildRoomWalls(
      scene,
      localOutline,
      roomWallH,
      roomS,
      roomLayout.layoutW,
      roomLayout.layoutH,
      wallTex,
      doorFixtures,
      windowFixtures,
      roomNames,
      colliders,
      wallMats,
      tappables,
      walkDoors,
      [],
      {
        baseY: floorY + slabT,
        idPrefix: `${room.id}-`,
        offsetX: roomLayout.originX,
        offsetZ: roomLayout.originZ,
        skipSegments: sharedWallSkips.get(room.id),
        portalDoorSegments: portalDoorSegments.get(room.id),
        walkableGroupIds: groupPeerIds(room, layout.slots),
        fixtureObjs,
        decorSkins: decorModels,
        gltfLoader: loader,
        objectUrls,
        traverseForPortal: (portal, doorX, doorZ) => {
          if (portal.kind !== 'portal') return null
          const targetSlot = layout.slots.find((s) => s.room.id === portal.roomId)
          if (!targetSlot) return null
          return spawnPastLinkedDoor(targetSlot, doorX, doorZ)
        },
      },
    )

    populateRoomWalkContent({
      scene,
      room,
      rx,
      rz,
      rw,
      rd,
      layout: roomLayout,
      floorY,
      slabT,
      fixtures: fixturesByRoom.get(room.id) ?? [],
      boxes: boxesByRoom.get(room.id) ?? [],
      roomItems: itemsByRoom.get(room.id) ?? [],
      roomLooseItems: looseByRoom.get(room.id) ?? [],
      decorModels,
      loader,
      texLoader,
      emojiCache,
      objectUrls,
      tappables,
      colliders,
      fixtureObjs,
      boxObjs,
      boxPos,
      loosePos,
    })

    const banner = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: labelTexture(room.name), transparent: true, depthWrite: false }),
    )
    const bw = Math.max(rw * 0.8, refRoomS * 0.16)
    banner.scale.set(bw, bw * 0.25, 1)
    banner.position.set(rx + rw / 2, floorY + wallH * 1.35, rz + rd / 2)
    banner.userData = userData
    scene.add(banner)
    tappables.push(banner)
  }

  for (const plant of building.garden ?? []) {
    const userScale = plant.scale ?? 1
    const pw = gardenNormToWorld(plant.x, plant.y, bounds)
    const decorBlob = plant.decorId ? decorModels.get(plant.decorId) : undefined
    if (decorBlob) {
      const url = URL.createObjectURL(decorBlob)
      objectUrls.push(url)
      const holder = new THREE.Group()
      holder.position.set(pw.x, 0, pw.z)
      holder.userData = { decorPlantId: plant.id, decorId: plant.decorId }
      scene.add(holder)
      tappables.push(holder)
      const target = refRoomS * 0.16 * userScale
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
        cx: pw.x,
        cz: pw.z,
        hw: refRoomS * 0.02 * userScale,
        hd: refRoomS * 0.02 * userScale,
        rotY: 0,
      })
      continue
    }

    const def = PLANT_DEFS[plant.kind]
    const growth = plantGrowth(plant)
    const mesh = makePlantMesh(
      plant.kind,
      growth,
      plant.color ?? def.colors[0]!,
      refRoomS * (plant.kind === 'tree' ? 0.28 : plant.kind === 'bush' ? 0.16 : 0.1) * userScale,
    )
    mesh.position.set(pw.x, 0, pw.z)
    mesh.userData = { plantId: plant.id, kind: plant.kind, growth }
    scene.add(mesh)
    tappables.push(mesh)
    if (plant.kind === 'tree' && growth > 0.5) {
      colliders.push({
        cx: pw.x,
        cz: pw.z,
        hw: refRoomS * 0.018,
        hd: refRoomS * 0.018,
        rotY: 0,
      })
    }
  }

  for (const ph of placeholders) {
    const mesh = makePlaceholderMesh(ph, refRoomS)
    scene.add(mesh)
    tappables.push(mesh)
    placeholderObjs.set(ph.id, mesh)
    const blob = assetBlobForPlaceholder(ph, worldAssets)
    if (blob && ph.status === 'ready') {
      loadPlaceholderAsset(mesh, blob, refRoomS, loader, objectUrls)
    }
  }

  const mainStructure = structures.find((s) => s.isMain) ?? structures[0]
  if (mainStructure) {
    const sr = mainStructure.rect
    const worldPerNorm = refRoomS / 1400
    const sx = sr.x * refRoomS
    const sz = sr.y * refRoomS
    const sw = sr.w * refRoomS
    const sd = sr.h * refRoomS
    void worldPerNorm
    const footprint = new THREE.Mesh(
      new THREE.PlaneGeometry(sw, sd).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        color: 0x22d3ee,
        transparent: true,
        opacity: 0.08,
        side: THREE.DoubleSide,
      }),
    )
    footprint.position.set(sx + sw / 2, 0.002 * refRoomS, sz + sd / 2)
    scene.add(footprint)
  }

  const questGuide = createQuestGuide3D(scene, refRoomS, wallH)

  const renderer = new THREE.WebGLRenderer({ antialias: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.setSize(host.clientWidth, host.clientHeight)
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = worldToneExposure()
  renderer.setClearColor(worldClearColor())
  host.appendChild(renderer.domElement)

  const camera = new THREE.PerspectiveCamera(
    62,
    host.clientWidth / host.clientHeight,
    refRoomS * 0.002,
    refRoomS * 24,
  )
  const center = new THREE.Vector3(walkCx, eyeH * 0.4, walkCz)

  const orbit = new OrbitControls(camera, renderer.domElement)
  orbit.enableDamping = true
  orbit.dampingFactor = 0.08
  orbit.maxPolarAngle = Math.PI / 2 - 0.04
  orbit.minDistance = refRoomS * 0.1
  orbit.maxDistance = refRoomS * 7.5
  orbit.enablePan = true
  orbit.panSpeed = 0.45
  orbit.target.copy(center)

  const pad = refRoomS * 0.08
  const spawn2d = firstSlot
    ? safeSpawnInSlot(firstSlot, colliders, playerRadius)
    : { x: walkCx, z: walkCz }
  const defaultSpawn = {
    x: spawn2d.x,
    z: spawn2d.z,
    y: firstSlot ? firstSlot.floorY + eyeH : eyeH,
  }

  return {
    renderer,
    scene,
    camera,
    orbit,
    dressing,
    tappables,
    ground,
    colliders,
    doors: walkDoors,
    roomOutlines,
    fixtureObjs,
    boxObjs,
    boxPos,
    loosePos,
    roomFloors,
    roomSlotMeta,
    placeholderObjs,
    questGuide,
    bounds: {
      minX: walkBounds.minX - pad,
      maxX: walkBounds.maxX + pad,
      minZ: walkBounds.minZ - pad,
      maxZ: walkBounds.maxZ + pad,
    },
    eyeH,
    walkS,
    layout,
    defaultSpawn,
    playerRadius,
    speed: refRoomS * 0.28,
    flySpeed: refRoomS * 0.55,
    center,
    W,
    H,
    S,
  }
}

export function findSlotAt(w: WorldRefs, x: number, z: number): WorldRoomSlot | undefined {
  return w.layout.slots.find((slot) => pointInsideSlot(x, z, slot))
}
