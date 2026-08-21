import * as THREE from 'three'
import type { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { Fixture, Point } from '@/types'
import { pushWallSegmentCollider, type Collider2D } from '@/features/mapping/collision2d'

export type DoorPortalSel =
  | { kind: 'portal'; roomId: string; label: string; portalKind: string }
  | { kind: 'exit'; label: string; portalKind: string }

export interface WalkDoor {
  fixtureId: string
  x: number
  z: number
  destLabel: string
  portal: DoorPortalSel
  root: THREE.Group
  panel: THREE.Group
  label: THREE.Sprite
  openProgress: number
  targetOpen: number
  closedAngle: number
  swingRad: number
  traverseX?: number
  traverseZ?: number
  openingColliderId: string
}

interface SegmentDoorCut {
  fixture: Fixture
  t0: number
  t1: number
  tCenter: number
  destLabel: string
  portalSel: DoorPortalSel
}

interface SegmentWindowCut {
  fixture: Fixture
  t0: number
  t1: number
}

type SegmentWallCut =
  | { kind: 'door'; t0: number; t1: number; door: SegmentDoorCut }
  | { kind: 'window'; t0: number; t1: number; window: SegmentWindowCut }

function projectOnSegment(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): { t: number; dist: number } {
  const dx = bx - ax
  const dz = bz - az
  const len2 = dx * dx + dz * dz
  if (len2 < 1e-8) return { t: 0, dist: Math.hypot(px - ax, pz - az) }
  const t = ((px - ax) * dx + (pz - az) * dz) / len2
  const qx = ax + dx * t
  const qz = az + dz * t
  return { t, dist: Math.hypot(px - qx, pz - qz) }
}

function doorPortalSel(f: Fixture, walkableGroupIds?: Set<string>): DoorPortalSel {
  if (f.linkRoomId && walkableGroupIds?.has(f.linkRoomId)) {
    return {
      kind: 'portal',
      roomId: f.linkRoomId,
      label: f.name,
      portalKind: f.kind,
    }
  }
  return {
    kind: 'exit',
    label: f.name || 'Door',
    portalKind: f.kind,
  }
}

function doorDestLabel(f: Fixture, roomNames: Map<string, string>): string {
  if (f.linkRoomId) return roomNames.get(f.linkRoomId) ?? f.name ?? 'Another room'
  return f.name?.trim() ? f.name : 'Outside'
}

function doorsOnSegment(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  doors: Fixture[],
  W: number,
  H: number,
  roomNames: Map<string, string>,
  walkableGroupIds?: Set<string>,
): SegmentDoorCut[] {
  const segLen = Math.hypot(bx - ax, bz - az)
  if (segLen < 1e-6) return []

  const cuts: SegmentDoorCut[] = []
  for (const f of doors) {
    if (f.kind !== 'door') continue
    const cx = f.x * W
    const cz = f.y * H
    const fw = f.w * W
    const fh = f.h * H
    const { t, dist } = projectOnSegment(cx, cz, ax, az, bx, bz)
    if (t < -0.08 || t > 1.08) continue
    const maxDist = Math.max(fw, fh) * (f.linkRoomId ? 1.15 : 0.75)
    if (dist > maxDist) continue

    const openHalf = Math.max(Math.max(fw, fh) * 0.5, segLen * 0.06)
    const t0 = Math.max(0, t - openHalf / segLen)
    const t1 = Math.min(1, t + openHalf / segLen)
    cuts.push({
      fixture: f,
      t0,
      t1,
      tCenter: Math.min(1, Math.max(0, t)),
      destLabel: doorDestLabel(f, roomNames),
      portalSel: doorPortalSel(f, walkableGroupIds),
    })
  }
  return pruneDoorCuts(cuts)
}

function windowsOnSegment(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  windows: Fixture[],
  W: number,
  H: number,
): SegmentWindowCut[] {
  const segLen = Math.hypot(bx - ax, bz - az)
  if (segLen < 1e-6) return []

  const cuts: SegmentWindowCut[] = []
  for (const f of windows) {
    if (f.kind !== 'window') continue
    const cx = f.x * W
    const cz = f.y * H
    const fw = f.w * W
    const fh = f.h * H
    const { t, dist } = projectOnSegment(cx, cz, ax, az, bx, bz)
    if (t < -0.08 || t > 1.08) continue
    if (dist > Math.max(fw, fh) * 0.75) continue

    const openHalf = fw * 0.5
    const t0 = Math.max(0, t - openHalf / segLen)
    const t1 = Math.min(1, t + openHalf / segLen)
    cuts.push({ fixture: f, t0, t1 })
  }
  return cuts.sort((a, b) => a.t0 - b.t0)
}

function mergeWallCuts(
  doors: SegmentDoorCut[],
  windows: SegmentWindowCut[],
): SegmentWallCut[] {
  const merged: SegmentWallCut[] = [
    ...doors.map((door) => ({ kind: 'door' as const, t0: door.t0, t1: door.t1, door })),
    ...windows.map((window) => ({
      kind: 'window' as const,
      t0: window.t0,
      t1: window.t1,
      window,
    })),
  ]
  return merged.sort((a, b) => a.t0 - b.t0)
}

/** Keep at most one doorway per wall segment (prefer linked-room portals). */
function pruneDoorCuts(cuts: SegmentDoorCut[]): SegmentDoorCut[] {
  if (cuts.length <= 1) return cuts
  const score = (c: SegmentDoorCut) => (c.fixture.linkRoomId ? 2 : 0) + (c.fixture.name ? 1 : 0)
  return [cuts.sort((a, b) => score(b) - score(a))[0]!]
}

/** Portal door on a shared segment when placement missed the edge — never solid-fill this span. */
function syntheticPortalDoorCut(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  doors: Fixture[],
  mapW: number,
  mapH: number,
  roomNames: Map<string, string>,
  walkableGroupIds?: Set<string>,
): SegmentDoorCut | null {
  const segLen = Math.hypot(bx - ax, bz - az)
  if (segLen < 1e-6) return null
  const portalDoor = doors.find((d) => d.kind === 'door' && d.linkRoomId)
  if (!portalDoor) return null
  const groupPeers =
    walkableGroupIds ?? (portalDoor.linkRoomId ? new Set([portalDoor.linkRoomId]) : undefined)
  const openHalf = Math.max(
    segLen * 0.16,
    Math.max(portalDoor.w * mapW, portalDoor.h * mapH) * 0.55,
    segLen * 0.06,
  )
  const t0 = Math.max(0, 0.5 - openHalf / segLen)
  const t1 = Math.min(1, 0.5 + openHalf / segLen)
  return {
    fixture: portalDoor,
    t0,
    t1,
    tCenter: 0.5,
    destLabel: doorDestLabel(portalDoor, roomNames),
    portalSel: doorPortalSel(portalDoor, groupPeers),
  }
}

function makeTextSprite(text: string, sub?: string): THREE.Sprite {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = sub ? 128 : 96
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = 'rgba(15, 23, 42, 0.82)'
  const pad = 12
  ctx.beginPath()
  ctx.roundRect(pad, pad, canvas.width - pad * 2, canvas.height - pad * 2, 14)
  ctx.fill()
  ctx.fillStyle = '#ffffff'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = 'bold 34px system-ui, sans-serif'
  ctx.fillText(text.slice(0, 22), canvas.width / 2, sub ? 38 : canvas.height / 2)
  if (sub) {
    ctx.font = '600 24px system-ui, sans-serif'
    ctx.fillStyle = '#cbd5e1'
    ctx.fillText(sub.slice(0, 28), canvas.width / 2, 82)
  }
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true }))
}

function pointOnSegment(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  t: number,
): { x: number; z: number } {
  return { x: ax + (bx - ax) * t, z: az + (bz - az) * t }
}

function addSolidWallSpan(
  parent: THREE.Object3D,
  baseY: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  wallH: number,
  wallThick: number,
  mat: THREE.MeshLambertMaterial,
  trimMat: THREE.MeshLambertMaterial,
  colliders: Collider2D[],
  colliderId: string,
  wallMats: THREE.MeshLambertMaterial[],
  minLen: number,
  ox = 0,
  oz = 0,
  overlapStart = 0,
  overlapEnd = 0,
): void {
  const dx = bx - ax
  const dz = bz - az
  const len = Math.hypot(dx, dz)
  if (len < minLen) return
  const cap = (v: number) => (v > 0 ? Math.min(v, len * 0.22) : 0)
  const ux = dx / len
  const uz = dz / len
  const wax = ax - ux * cap(overlapStart)
  const waz = az - uz * cap(overlapStart)
  const wbx = bx + ux * cap(overlapEnd)
  const wbz = bz + uz * cap(overlapEnd)
  const wlen = len + cap(overlapStart) + cap(overlapEnd)
  const mx = (wax + wbx) / 2
  const mz = (waz + wbz) / 2
  const rot = -Math.atan2(wbz - waz, wbx - wax)

  wallMats.push(mat)
  const wall = new THREE.Mesh(new THREE.BoxGeometry(wlen, wallH, wallThick), mat)
  wall.position.set(mx, baseY + wallH / 2, mz)
  wall.rotation.y = rot
  parent.add(wall)

  wallMats.push(trimMat)
  const baseboard = new THREE.Mesh(
    new THREE.BoxGeometry(wlen, wallH * 0.08, wallThick * 1.05),
    trimMat,
  )
  baseboard.position.set(mx, baseY + wallH * 0.04, mz)
  baseboard.rotation.y = rot
  parent.add(baseboard)

  pushWallSegmentCollider(
    colliders,
    wax + ox,
    waz + oz,
    wbx + ox,
    wbz + oz,
    wallThick * 1.15,
    colliderId,
  )
}

function buildWindowAssembly(
  parent: THREE.Object3D,
  baseY: number,
  cut: SegmentWindowCut,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  wallH: number,
  wallThick: number,
  wallMat: THREE.MeshLambertMaterial,
  colliders: Collider2D[],
  idPrefix: string,
  ox: number,
  oz: number,
  decorSkins?: Map<string, Blob>,
  gltfLoader?: GLTFLoader,
  objectUrls?: string[],
): THREE.Group {
  const f = cut.fixture
  const sillFrac = f.sillHeight ?? 0.42
  const openFrac = f.openingHeight ?? 0.32
  const sillY = wallH * sillFrac
  const openingH = wallH * openFrac
  const headerH = wallH * 0.06

  const p0 = pointOnSegment(ax, az, bx, bz, cut.t0)
  const p1 = pointOnSegment(ax, az, bx, bz, cut.t1)
  const openLen = Math.hypot(p1.x - p0.x, p1.z - p0.z)
  const cx = (p0.x + p1.x) / 2
  const cz = (p0.z + p1.z) / 2
  const rot = -Math.atan2(bz - az, bx - ax)

  // Solid block — windows are not walk-through portals.
  pushWallSegmentCollider(
    colliders,
    p0.x + ox,
    p0.z + oz,
    p1.x + ox,
    p1.z + oz,
    wallThick * 1.15,
    `${idPrefix}window-${f.id}`,
  )

  const frameMat = new THREE.MeshLambertMaterial({ color: 0x64748b })
  const infillMat = wallMat.clone()
  const glassMat = new THREE.MeshLambertMaterial({
    color: 0xbae6fd,
    transparent: true,
    opacity: 0.45,
  })
  const sillMat = new THREE.MeshLambertMaterial({ color: 0xe2e8f0 })

  const root = new THREE.Group()
  root.position.set(cx, baseY, cz)
  root.rotation.y = rot
  parent.add(root)

  const jambW = wallThick * 0.85
  const jambT = wallThick * 1.1
  const jambH = openingH + headerH

  const leftJamb = new THREE.Mesh(new THREE.BoxGeometry(jambW, jambH, jambT), frameMat)
  leftJamb.position.set(-openLen / 2 + jambW / 2, sillY + jambH / 2, 0)
  root.add(leftJamb)

  const rightJamb = new THREE.Mesh(new THREE.BoxGeometry(jambW, jambH, jambT), frameMat)
  rightJamb.position.set(openLen / 2 - jambW / 2, sillY + jambH / 2, 0)
  root.add(rightJamb)

  const header = new THREE.Mesh(new THREE.BoxGeometry(openLen, headerH, jambT), frameMat)
  header.position.set(0, sillY + openingH + headerH / 2, 0)
  root.add(header)

  const sill = new THREE.Mesh(
    new THREE.BoxGeometry(openLen + jambW * 0.4, wallH * 0.04, jambT * 1.05),
    sillMat,
  )
  sill.position.set(0, sillY, 0)
  root.add(sill)

  const glass = new THREE.Mesh(
    new THREE.BoxGeometry(openLen - jambW * 1.4, openingH * 0.92, wallThick * 0.35),
    glassMat,
  )
  glass.position.set(0, sillY + openingH / 2, 0)
  root.add(glass)

  const belowH = sillY
  if (belowH > wallH * 0.04) {
    const below = new THREE.Mesh(
      new THREE.BoxGeometry(openLen, belowH, wallThick * 0.95),
      infillMat,
    )
    below.position.set(0, belowH / 2, 0)
    root.add(below)
  }
  const topBase = sillY + openingH + headerH
  const topH = wallH - topBase
  if (topH > wallH * 0.04) {
    const top = new THREE.Mesh(
      new THREE.BoxGeometry(openLen, topH, wallThick * 0.95),
      infillMat,
    )
    top.position.set(0, topBase + topH / 2, 0)
    root.add(top)
  }

  const skinBlob = f.skinDecorId ? decorSkins?.get(f.skinDecorId) : undefined
  if (skinBlob && gltfLoader && objectUrls) {
    const url = URL.createObjectURL(skinBlob)
    objectUrls.push(url)
    const skinHolder = new THREE.Group()
    skinHolder.position.set(0, sillY + openingH / 2, 0)
    root.add(skinHolder)
    gltfLoader.load(url, (gltf) => {
      const obj = gltf.scene
      const bbox = new THREE.Box3().setFromObject(obj)
      const dims = bbox.getSize(new THREE.Vector3())
      const targetW = openLen * 0.96
      const targetH = (openingH + headerH) * 0.98
      const scale = Math.min(
        targetW / Math.max(dims.x, 1e-6),
        targetH / Math.max(dims.y, 1e-6),
        (wallThick * 2.2) / Math.max(dims.z, 1e-6),
      )
      obj.scale.setScalar(scale)
      const center = bbox.getCenter(new THREE.Vector3())
      obj.position.set(-center.x * scale, -center.y * scale, -center.z * scale)
      skinHolder.add(obj)
      // Keep wall infill above/below the opening; skin replaces frame + glass only.
      for (const part of [leftJamb, rightJamb, header, sill, glass]) {
        part.visible = false
      }
    })
  }

  root.userData = {
    fixtureId: f.id,
    label: f.name,
    portalKind: 'window',
    roomId: f.roomId,
  }
  return root
}

function buildDoorAssembly(
  parent: THREE.Object3D,
  baseY: number,
  tappables: THREE.Object3D[],
  cut: SegmentDoorCut,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  wallH: number,
  wallThick: number,
  wallMat: THREE.MeshLambertMaterial,
  sceneScale: number,
  colliders: Collider2D[],
  doors: WalkDoor[],
  idPrefix: string,
  ox = 0,
  oz = 0,
): void {
  const p0 = pointOnSegment(ax, az, bx, bz, cut.t0)
  const p1 = pointOnSegment(ax, az, bx, bz, cut.t1)
  const isPortal = cut.portalSel.kind === 'portal'
  const openLen = Math.hypot(p1.x - p0.x, p1.z - p0.z)
  const cx = (p0.x + p1.x) / 2
  const cz = (p0.z + p1.z) / 2
  const rot = -Math.atan2(bz - az, bx - ax)

  if (isPortal) {
    const frameMat = new THREE.MeshLambertMaterial({ color: 0x8b6914 })
    const root = new THREE.Group()
    root.position.set(cx, baseY, cz)
    root.rotation.y = rot
    parent.add(root)

    const jambW = wallThick * 0.45
    const jambT = wallThick * 0.35
    const lintelH = wallH * 0.05
    const doorH = wallH * 0.88

    const leftJamb = new THREE.Mesh(new THREE.BoxGeometry(jambW, doorH, jambT), frameMat)
    leftJamb.position.set(-openLen / 2 + jambW / 2, doorH / 2, 0)
    root.add(leftJamb)

    const rightJamb = new THREE.Mesh(new THREE.BoxGeometry(jambW, doorH, jambT), frameMat)
    rightJamb.position.set(openLen / 2 - jambW / 2, doorH / 2, 0)
    root.add(rightJamb)

    const lintel = new THREE.Mesh(new THREE.BoxGeometry(openLen, lintelH, jambT), frameMat)
    lintel.position.set(0, doorH + lintelH / 2, 0)
    root.add(lintel)

    const portalSel = cut.portalSel
    const userData = {
      linkRoomId: portalSel.kind === 'portal' ? portalSel.roomId : undefined,
      label: cut.fixture.name,
      portalKind: 'door',
      fixtureId: cut.fixture.id,
      roomId: cut.fixture.roomId,
    }
    root.userData = userData
    tappables.push(root)

    const label = makeTextSprite(cut.destLabel, '🚪 Enter')
    label.scale.set(sceneScale * 0.11, sceneScale * 0.028, 1)
    label.position.set(cx, baseY + wallH * 1.08, cz)
    label.userData = userData
    parent.add(label)
    tappables.push(label)

    doors.push({
      fixtureId: cut.fixture.id,
      x: cx + ox,
      z: cz + oz,
      destLabel: cut.destLabel,
      portal: cut.portalSel,
      root,
      panel: root,
      label,
      openProgress: 1,
      targetOpen: 1,
      closedAngle: 0,
      swingRad: 0,
      openingColliderId: '',
    })
    return
  }

  const frameMat = new THREE.MeshLambertMaterial({ color: 0x8b6914 })
  const panelMat = new THREE.MeshLambertMaterial({ color: 0xc4a574 })
  const infillMat = wallMat.clone()
  const root = new THREE.Group()
  root.position.set(cx, baseY, cz)
  root.rotation.y = rot
  parent.add(root)

  const jambW = wallThick * 0.9
  const jambT = wallThick * 1.15
  const lintelH = wallH * 0.06
  const doorH = wallH * 0.88

  const leftJamb = new THREE.Mesh(new THREE.BoxGeometry(jambW, doorH, jambT), frameMat)
  leftJamb.position.set(-openLen / 2 + jambW / 2, doorH / 2, 0)
  root.add(leftJamb)

  const rightJamb = new THREE.Mesh(new THREE.BoxGeometry(jambW, doorH, jambT), frameMat)
  rightJamb.position.set(openLen / 2 - jambW / 2, doorH / 2, 0)
  root.add(rightJamb)

  const lintel = new THREE.Mesh(new THREE.BoxGeometry(openLen, lintelH, jambT), frameMat)
  lintel.position.set(0, doorH + lintelH / 2, 0)
  root.add(lintel)

  const topCapH = wallH - doorH - lintelH
  if (topCapH > wallH * 0.02) {
    const topCap = new THREE.Mesh(
      new THREE.BoxGeometry(openLen, topCapH, wallThick * 0.95),
      infillMat,
    )
    topCap.position.set(0, doorH + lintelH + topCapH / 2, 0)
    root.add(topCap)
  }

  const panelGroup = new THREE.Group()
  panelGroup.position.set(-openLen / 2 + jambW * 0.85, 0, 0)
  root.add(panelGroup)

  const panelW = Math.max(openLen - jambW * 1.6, openLen * 0.42, wallThick * 2.5)
  const panel = new THREE.Mesh(
    new THREE.BoxGeometry(panelW, doorH * 0.96, wallThick * 0.55),
    panelMat,
  )
  panel.position.set(panelW / 2, doorH / 2, 0)
  panelGroup.add(panel)

  const userData = {
    exitOutside: true,
    label: cut.fixture.name || 'Door',
    portalKind: 'door',
    fixtureId: cut.fixture.id,
    roomId: cut.fixture.roomId,
  }
  root.userData = userData
  panel.userData = userData
  tappables.push(root, panel)

  const label = makeTextSprite(cut.destLabel, '🏝️ Outside')
  label.scale.set(sceneScale * 0.11, sceneScale * 0.028, 1)
  label.position.set(cx, baseY + wallH * 1.08, cz)
  label.userData = userData
  parent.add(label)
  tappables.push(label)

  const openingColliderId = `${idPrefix}door-open-${cut.fixture.id}`
  pushWallSegmentCollider(
    colliders,
    p0.x + ox,
    p0.z + oz,
    p1.x + ox,
    p1.z + oz,
    wallThick * 0.8,
    openingColliderId,
  )

  doors.push({
    fixtureId: cut.fixture.id,
    x: cx + ox,
    z: cz + oz,
    destLabel: cut.destLabel,
    portal: cut.portalSel,
    root,
    panel: panelGroup,
    label,
    openProgress: 0,
    targetOpen: 0,
    closedAngle: 0,
    swingRad: Math.PI / 2.05,
    openingColliderId,
  })
}

export interface BuildRoomWallsOpts {
  baseY?: number
  idPrefix?: string
  /** Shift room-local geometry into building-world coordinates. */
  offsetX?: number
  offsetZ?: number
  /** Skip wall segments (open passages / neighbor already built a door). */
  skipSegments?: Set<number>
  /** Shared-wall segments that must cut a portal door, never a solid span. */
  portalDoorSegments?: Set<number>
  /** Room ids reachable by walking through doors (same building group). */
  walkableGroupIds?: Set<string>
  /** Register door/window roots for in-world repositioning. */
  fixtureObjs?: Map<string, THREE.Object3D[]>
  /** Decor skins for structure fixtures (windows, doors). */
  decorSkins?: Map<string, Blob>
  gltfLoader?: GLTFLoader
  objectUrls?: string[]
  /** After stepping through, walk the player to this spot (building world). */
  traverseForPortal?: (
    portal: DoorPortalSel,
    doorX: number,
    doorZ: number,
  ) => { x: number; z: number } | null
}

export function buildRoomWalls(
  scene: THREE.Scene,
  outline: Point[],
  wallH: number,
  sceneScale: number,
  mapW: number,
  mapH: number,
  wallTex: THREE.Texture | null,
  doors: Fixture[],
  windows: Fixture[],
  roomNames: Map<string, string>,
  colliders: Collider2D[],
  wallMats: THREE.MeshLambertMaterial[],
  tappables: THREE.Object3D[],
  walkDoors: WalkDoor[],
  portals: { key: string; x: number; z: number; sel: DoorPortalSel }[],
  opts?: BuildRoomWallsOpts,
): void {
  const baseY = opts?.baseY ?? 0
  const idPrefix = opts?.idPrefix ?? ''
  const ox = opts?.offsetX ?? 0
  const oz = opts?.offsetZ ?? 0
  const skipSegments = opts?.skipSegments
  const fixtureObjs = opts?.fixtureObjs
  const trackFixture = (id: string, obj: THREE.Object3D) => {
    if (!fixtureObjs) return
    ;(fixtureObjs.get(id) ?? fixtureObjs.set(id, []).get(id)!).push(obj)
  }
  const wallThick = sceneScale * 0.022
  const minLen = sceneScale * 0.008
  const cornerOverlap = wallThick * 0.65
  const parent = new THREE.Group()
  parent.position.set(ox, 0, oz)
  scene.add(parent)

  const wallMat = new THREE.MeshLambertMaterial({
    map: wallTex ?? undefined,
    color: wallTex ? 0xffffff : 0xf3eee6,
  })
  const trimMat = new THREE.MeshLambertMaterial({ color: 0x8b9bb0 })

  for (let i = 0; i < outline.length; i++) {
    const a = outline[i]!
    const b = outline[(i + 1) % outline.length]!
    const segLen = Math.hypot(b.x - a.x, b.y - a.y)
    if (segLen < 1e-6) continue

    const doorCuts = doorsOnSegment(
      a.x,
      a.y,
      b.x,
      b.y,
      doors,
      mapW,
      mapH,
      roomNames,
      opts?.walkableGroupIds,
    )
    const windowCuts = windowsOnSegment(a.x, a.y, b.x, b.y, windows, mapW, mapH)
    let cuts = mergeWallCuts(doorCuts, windowCuts)
    if (cuts.length === 0 && opts?.portalDoorSegments?.has(i)) {
      const forced = syntheticPortalDoorCut(
        a.x,
        a.y,
        b.x,
        b.y,
        doors,
        mapW,
        mapH,
        roomNames,
        opts.walkableGroupIds,
      )
      if (forced) {
        cuts = [{ kind: 'door', t0: forced.t0, t1: forced.t1, door: forced }]
      }
    }
    // Neighbor owns this shared wall — skip entirely (one side builds wall + door).
    if (skipSegments?.has(i)) continue
    if (cuts.length === 0) {
      addSolidWallSpan(
        parent,
        baseY,
        a.x,
        a.y,
        b.x,
        b.y,
        wallH,
        wallThick,
        wallMat.clone(),
        trimMat.clone(),
        colliders,
        `${idPrefix}wall-${i}`,
        wallMats,
        minLen,
        ox,
        oz,
        cornerOverlap,
        cornerOverlap,
      )
      continue
    }

    let cursor = 0
    for (let d = 0; d < cuts.length; d++) {
      const cut = cuts[d]!
      if (cut.t0 > cursor + 0.01) {
        const p0 = pointOnSegment(a.x, a.y, b.x, b.y, cursor)
        const p1 = pointOnSegment(a.x, a.y, b.x, b.y, cut.t0)
        addSolidWallSpan(
          parent,
          baseY,
          p0.x,
          p0.z,
          p1.x,
          p1.z,
          wallH,
          wallThick,
          wallMat.clone(),
          trimMat.clone(),
          colliders,
          `${idPrefix}wall-${i}-${d}-pre`,
          wallMats,
          minLen,
          ox,
          oz,
          d === 0 && cursor < 0.01 ? cornerOverlap : 0,
          0,
        )
      }

      if (cut.kind === 'door') {
        buildDoorAssembly(
          parent,
          baseY,
          tappables,
          cut.door,
          a.x,
          a.y,
          b.x,
          b.y,
          wallH,
          wallThick,
          wallMat.clone(),
          sceneScale,
          colliders,
          walkDoors,
          idPrefix,
          ox,
          oz,
        )
        trackFixture(cut.door.fixture.id, walkDoors[walkDoors.length - 1]!.root)

        const center = pointOnSegment(a.x, a.y, b.x, b.y, cut.door.tCenter)
        const door = walkDoors[walkDoors.length - 1]
        if (door && opts?.traverseForPortal) {
          const target = opts.traverseForPortal(cut.door.portalSel, center.x + ox, center.z + oz)
          if (target) {
            door.traverseX = target.x
            door.traverseZ = target.z
          }
        }
        portals.push({
          key: cut.door.fixture.id,
          x: center.x + ox,
          z: center.z + oz,
          sel: cut.door.portalSel,
        })
      } else {
        const winRoot = buildWindowAssembly(
          parent,
          baseY,
          cut.window,
          a.x,
          a.y,
          b.x,
          b.y,
          wallH,
          wallThick,
          wallMat.clone(),
          colliders,
          idPrefix,
          ox,
          oz,
          opts?.decorSkins,
          opts?.gltfLoader,
          opts?.objectUrls,
        )
        trackFixture(cut.window.fixture.id, winRoot)
      }

      cursor = cut.t1
    }

    if (cursor < 0.99) {
      const p0 = pointOnSegment(a.x, a.y, b.x, b.y, cursor)
      addSolidWallSpan(
        parent,
        baseY,
        p0.x,
        p0.z,
        b.x,
        b.y,
        wallH,
        wallThick,
        wallMat.clone(),
        trimMat.clone(),
        colliders,
        `${idPrefix}wall-${i}-post`,
        wallMats,
        minLen,
        ox,
        oz,
        0,
        cursor > 0.99 ? 0 : cornerOverlap,
      )
    }
  }
}

/** Animate doors and walk through when the player steps into an open doorway. */
export function updateWalkDoors(
  doors: WalkDoor[],
  colliders: Collider2D[],
  camX: number,
  camZ: number,
  sceneW: number,
  dt: number,
  onTraverseDoor?: (door: WalkDoor) => void,
  onExitOutside?: (door: WalkDoor) => void,
  traveledRef?: { current: string | null },
  /** Tours / stairs without in-scene traverse coords. */
  onTravel?: (roomId: string, door: WalkDoor) => void,
): void {
  const nearR = sceneW * 0.14
  const throughR = sceneW * 0.08

  for (const door of doors) {
    const dist = Math.hypot(camX - door.x, camZ - door.z)
    door.targetOpen = dist < nearR ? 1 : 0
    door.openProgress += (door.targetOpen - door.openProgress) * Math.min(1, dt * 7)
    door.panel.rotation.y = door.closedAngle + door.openProgress * door.swingRad

    const openingCol = door.openingColliderId
      ? colliders.find((c) => c.id === door.openingColliderId)
      : undefined
    if (openingCol) {
      if (door.openProgress > 0.2) {
        openingCol.hw = 0.001
        openingCol.hd = 0.001
      } else {
        // Thin block — must not fill the whole doorway or the player can't walk up to open it.
        openingCol.hw = Math.max(sceneW * 0.012, 0.001)
        openingCol.hd = Math.max(sceneW * 0.004, 0.001)
      }
    }

    if (door.openProgress > 0.45 && dist < throughR) {
      if (traveledRef && traveledRef.current !== door.fixtureId) {
        traveledRef.current = door.fixtureId
        if (door.portal.kind === 'portal') {
          if (door.traverseX != null && door.traverseZ != null) {
            onTraverseDoor?.(door)
          } else {
            onTravel?.(door.portal.roomId, door)
          }
        } else onExitOutside?.(door)
      }
    }
    if (dist > nearR * 1.5 && traveledRef?.current === door.fixtureId) {
      traveledRef.current = null
    }
  }
}
