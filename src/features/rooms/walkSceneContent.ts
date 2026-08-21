import QRCode from 'qrcode'
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { encodeBoxPayload } from '@/lib/qr'
import { fixtureSpec } from '@/features/mapping/fixtureCatalog'
import {
  containerFootprint,
  containerWorldSpan,
} from '@/features/containers/containerFootprint'
import type { Collider2D } from '@/features/mapping/collision2d'
import { fitRoomMapInSlot, mapNormToWorld, ROOM_WALL_HEIGHT_RATIO } from '@/features/mapping/roomMapScale'
import type { Box, Fixture, Item, Point, Room } from '@/types'
import { KIND_HEIGHT } from './RoomWalkPage'

/** Kinds you can walk over / through — no collision box. */
export const WALK_NO_COLLIDE = new Set(['rug', 'carpet', 'door', 'window', 'discoball'])

/** Stable pleasant color from a string (item cubes). */
export function hashColor(s: string): string {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0
  return `hsl(${Math.abs(h) % 360}, 62%, 58%)`
}

/** Dim + see-through while an object is being carried. */
export function setGhost(root: THREE.Object3D, on: boolean): void {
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

export function emojiSpriteTex(emoji: string, cache: Map<string, THREE.Texture>): THREE.Texture {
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
    tex.colorSpace = THREE.SRGBColorSpace
    cache.set(emoji, tex)
  }
  return tex
}

function loadLabelImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = src
  })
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

/** Stick realistic mini QR labels on the four vertical faces (not top/bottom). */
export async function attachBoxQrLabels(
  box: Box,
  parent: THREE.Object3D,
  size: number,
  halfH: number,
  userData: Record<string, unknown>,
  tappables: THREE.Object3D[],
  track: (obj: THREE.Object3D) => void,
): Promise<void> {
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

export function bakeModelLook(root: THREE.Object3D, bright: number, contrast: number): void {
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

export function mountItemGlb(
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

export interface RoomWalkContentCtx {
  scene: THREE.Scene
  room: Room
  /** World-space origin of this room's floor corner. */
  rx: number
  rz: number
  rw: number
  rd: number
  floorY: number
  slabT: number
  fixtures: Fixture[]
  boxes: Box[]
  roomItems: Item[]
  roomLooseItems: Item[]
  decorModels: Map<string, Blob>
  loader: GLTFLoader
  texLoader: THREE.TextureLoader
  emojiCache: Map<string, THREE.Texture>
  objectUrls: string[]
  tappables: THREE.Object3D[]
  colliders: Collider2D[]
  fixtureObjs: Map<string, THREE.Object3D[]>
  boxObjs: Map<string, THREE.Object3D[]>
  boxPos: Map<string, { x: number; z: number }>
  loosePos: Map<string, { x: number; z: number }>
  /** Precomputed layout (building world stretch-fill); omit for letterbox slot fit. */
  layout?: import('@/features/mapping/roomMapScale').RoomMapLayout
}

function track(map: Map<string, THREE.Object3D[]>, id: string, obj: THREE.Object3D) {
  ;(map.get(id) ?? map.set(id, []).get(id)!).push(obj)
}

/** Populate fixtures, containers (with QR labels), and items for one room at a world offset. */
export function populateRoomWalkContent(ctx: RoomWalkContentCtx): void {
  const {
    scene,
    room,
    rx,
    rz,
    rw,
    rd,
    floorY,
    slabT,
    fixtures,
    boxes,
    roomItems,
    roomLooseItems,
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
  } = ctx

  const layout =
    ctx.layout ?? fitRoomMapInSlot(rx, rz, rw, rd, room.mapWidth, room.mapHeight)
  const W = layout.layoutW
  const H = layout.layoutH
  const S = layout.sceneSpan
  const wallH = S * ROOM_WALL_HEIGHT_RATIO
  const baseUser = { roomId: room.id, label: room.name }

  for (const f of fixtures) {
    if (f.kind === 'door' || f.kind === 'window') continue
    const spec = fixtureSpec(f.kind)
    const { x: fx, z: fz } = mapNormToWorld(f.x, f.y, layout)
    const fw = f.w * W
    const fd = f.h * H
    const fH3 = wallH * (KIND_HEIGHT[f.kind] ?? 0.35)
    const rotY = (-f.rotation * Math.PI) / 180
    const userData: Record<string, unknown> = { ...baseUser, fixtureId: f.id, label: f.name }

    if (!WALK_NO_COLLIDE.has(f.kind)) {
      colliders.push({ id: f.id, cx: fx, cz: fz, hw: fw / 2, hd: fd / 2, rotY })
    }

    const skinBlob = f.skinDecorId ? decorModels.get(f.skinDecorId) : undefined
    const mountGlb = (blob: Blob, bake: boolean) => {
      const url = URL.createObjectURL(blob)
      objectUrls.push(url)
      const holder = new THREE.Group()
      holder.userData = userData
      holder.position.set(fx, floorY + slabT, fz)
      holder.rotation.y = rotY
      scene.add(holder)
      tappables.push(holder)
      track(fixtureObjs, f.id, holder)
      loader.load(url, (gltf) => {
        const obj = gltf.scene
        if (bake) bakeModelLook(obj, f.model3dBright ?? 1, f.model3dContrast ?? 1)
        const bbox = new THREE.Box3().setFromObject(obj)
        const dims = bbox.getSize(new THREE.Vector3())
        const target = Math.max(fw, fd, fH3)
        const scale =
          (target / Math.max(dims.x, dims.y, dims.z, 1e-6)) * (f.model3dScale ?? 1)
        obj.scale.setScalar(scale)
        const center = bbox.getCenter(new THREE.Vector3())
        obj.position.set(-center.x * scale, -bbox.min.y * scale, -center.z * scale)
        holder.add(obj)
      })
    }

    if (skinBlob) {
      mountGlb(skinBlob, false)
      continue
    }
    if (f.model3d) {
      mountGlb(f.model3d, true)
      continue
    }

    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(fw, fH3, fd),
      new THREE.MeshLambertMaterial({ color: spec.color }),
    )
    mesh.position.set(fx, floorY + slabT + fH3 / 2, fz)
    mesh.rotation.y = rotY
    mesh.userData = userData
    scene.add(mesh)
    tappables.push(mesh)
    track(fixtureObjs, f.id, mesh)

    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: emojiSpriteTex(spec.emoji, emojiCache), transparent: true }),
    )
    const sSize = Math.min(fw, fd) * 0.9 + S * 0.02
    sprite.scale.set(sSize, sSize, 1)
    sprite.position.set(fx, floorY + slabT + fH3 + sSize * 0.55, fz)
    sprite.userData = userData
    scene.add(sprite)
    tappables.push(sprite)
    track(fixtureObjs, f.id, sprite)
  }

  const itemsByBox = new Map<string, Item[]>()
  for (const it of roomItems) {
    if (it.status != null && it.status !== 'owned') continue
    ;(itemsByBox.get(it.boxId) ?? itemsByBox.set(it.boxId, []).get(it.boxId)!).push(it)
  }

  for (const b of boxes) {
    if (b.x == null || b.y == null) continue
    const fp = containerFootprint(b)
    const sizeW = fp.w * W
    const sizeD = fp.h * H
    const size = containerWorldSpan(b, W, H, S)
    const { x: px, z: pz } = mapNormToWorld(b.x!, b.y!, layout)
    const halfH = size * 0.45
    let topY = size * 0.9
    const boxUserData = { ...baseUser, boxId: b.id, label: b.label }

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
    holder.position.set(px, floorY + slabT, pz)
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

    const boxItems = (itemsByBox.get(b.id) ?? []).slice(0, 6)
    boxItems.forEach((it, i) => {
      const angle = (i / Math.max(boxItems.length, 1)) * Math.PI * 2
      const ringR = boxItems.length > 1 ? size * 0.45 : 0
      const ix = px + Math.cos(angle) * ringR
      const iz = pz + Math.sin(angle) * ringR
      const iSize = size * 0.34
      const userData = { ...baseUser, itemId: it.id, label: it.name, boxId: b.id }
      const itemY = floorY + slabT + topY + iSize * 0.55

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
          (h) => track(boxObjs, b.id, h),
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
        sprite.position.set(ix, floorY + slabT + topY + iSize * 0.9, iz)
        sprite.userData = userData
        scene.add(sprite)
        tappables.push(sprite)
        track(boxObjs, b.id, sprite)
      } else {
        const mini = new THREE.Mesh(
          new THREE.BoxGeometry(iSize, iSize, iSize),
          new THREE.MeshLambertMaterial({ color: hashColor(it.name) }),
        )
        mini.position.set(ix, floorY + slabT + topY + iSize * 0.55, iz)
        mini.rotation.y = angle
        mini.userData = userData
        scene.add(mini)
        tappables.push(mini)
        track(boxObjs, b.id, mini)
      }
    })

    if ((itemsByBox.get(b.id)?.length ?? 0) > 6) {
      const more = emojiSpriteTex('➕', emojiCache)
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: more, transparent: true }))
      sprite.scale.set(size * 0.4, size * 0.4, 1)
      sprite.position.set(px, floorY + slabT + topY + size * 0.85, pz)
      sprite.userData = boxUserData
      scene.add(sprite)
      tappables.push(sprite)
      track(boxObjs, b.id, sprite)
    }
  }

  const fixtureById = new Map(fixtures.map((f) => [f.id, f]))
  for (const it of roomLooseItems) {
    if (it.posX == null || it.posY == null) continue
    if (it.status != null && it.status !== 'owned') continue
    const { x: px, z: pz } = mapNormToWorld(it.posX, it.posY, layout)
    loosePos.set(it.id, { x: px, z: pz })
    const iSize = S * 0.028
    const fx = it.surfaceFixtureId ? fixtureById.get(it.surfaceFixtureId) : undefined
    let baseY = floorY + slabT + iSize * 0.55
    if (it.surface === 'on' && fx) {
      baseY = floorY + slabT + wallH * (KIND_HEIGHT[fx.kind] ?? 0.35) + iSize * 0.55
    } else if (it.surface === 'under') {
      baseY = floorY + slabT + iSize * 0.4
    }
    const userData = { ...baseUser, itemId: it.id, label: it.name, boxId: '' }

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
      if (it.surface === 'under') mat.color = new THREE.Color(0x9aa3b2)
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
}

/** Room outline in world XZ coords (`.y` = Z). */
export function slotWorldOutline(
  localOutline: Point[],
  rx: number,
  rz: number,
): { x: number; y: number }[] {
  return localOutline.map((p) => ({ x: p.x + rx, y: p.y + rz }))
}

export function slotRoomBounds(
  rx: number,
  rz: number,
  rw: number,
  rd: number,
  pad: number,
): { minX: number; maxX: number; minZ: number; maxZ: number } {
  return {
    minX: rx + pad,
    maxX: rx + rw - pad,
    minZ: rz + pad,
    maxZ: rz + rd - pad,
  }
}
