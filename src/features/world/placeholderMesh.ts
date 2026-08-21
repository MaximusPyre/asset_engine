import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { WorldAsset, WorldPlaceholder } from '@/types'

const KIND_COLORS: Record<string, number> = {
  'habitat-shell': 0x22d3ee,
  'floor-slab': 0x94a3b8,
  'wall-segment': 0xe2e8f0,
  'wall-corner': 0xcbd5e1,
  'door-frame': 0xfbbf24,
  'window-frame': 0x60a5fa,
  'ceiling-panel': 0xa78bfa,
  stairs: 0xf97316,
  'fixture-skin': 0x34d399,
  'exterior-prop': 0x818cf8,
  'garden-prop': 0x4ade80,
  'structure-footprint': 0x78716c,
}

function labelSprite(text: string, color: string): THREE.Sprite {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 128
  const ctx = canvas.getContext('2d')!
  ctx.font = 'bold 40px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = 'rgba(15,23,42,0.85)'
  ctx.beginPath()
  ctx.roundRect(40, 20, 432, 88, 20)
  ctx.fill()
  ctx.strokeStyle = color
  ctx.lineWidth = 4
  ctx.stroke()
  ctx.fillStyle = '#e2e8f0'
  ctx.fillText(text.slice(0, 28), 256, 64)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return new THREE.Sprite(
    new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }),
  )
}

/** Pulsing hologram wireframe for an un-forged placeholder. */
export function makePlaceholderMesh(ph: WorldPlaceholder, refS: number): THREE.Group {
  const g = new THREE.Group()
  g.userData = { placeholderId: ph.id, label: ph.kind }
  g.position.set(ph.x, ph.y, ph.z)
  g.rotation.y = ph.rotation
  const s = (ph.scale ?? 1) * refS * 0.12
  g.scale.setScalar(s)

  const color = KIND_COLORS[ph.kind] ?? 0x22d3ee
  const hex = `#${color.toString(16).padStart(6, '0')}`

  const box = new THREE.Mesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshBasicMaterial({
      color,
      wireframe: true,
      transparent: true,
      opacity: 0.75,
    }),
  )
  g.add(box)

  const inner = new THREE.Mesh(
    new THREE.BoxGeometry(0.85, 0.85, 0.85),
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.12,
    }),
  )
  g.add(inner)

  const sprite = labelSprite(
    ph.status === 'generating' ? '⏳ Forging…' : `✨ ${ph.kind}`,
    hex,
  )
  sprite.scale.set(refS * 0.35, refS * 0.09, 1)
  sprite.position.y = refS * 0.14
  g.add(sprite)

  g.userData._pulse = { box, t: 0 }
  return g
}

export function animatePlaceholderMesh(obj: THREE.Object3D, dt: number): void {
  const pulse = obj.userData._pulse as { box: THREE.Mesh; t: number } | undefined
  if (!pulse) return
  pulse.t += dt
  const mat = pulse.box.material as THREE.MeshBasicMaterial
  mat.opacity = 0.45 + Math.sin(pulse.t * 4) * 0.25
}

export function loadPlaceholderAsset(
  parent: THREE.Object3D,
  blob: Blob,
  refS: number,
  loader: GLTFLoader,
  objectUrls: string[],
): void {
  const url = URL.createObjectURL(blob)
  objectUrls.push(url)
  loader.load(url, (gltf) => {
    while (parent.children.length) parent.remove(parent.children[0]!)
    const obj = gltf.scene
    const bbox = new THREE.Box3().setFromObject(obj)
    const dims = bbox.getSize(new THREE.Vector3())
    const target = refS * 0.12
    const scale = target / Math.max(dims.x, dims.y, dims.z, 1e-6)
    obj.scale.setScalar(scale)
    const center = bbox.getCenter(new THREE.Vector3())
    obj.position.set(-center.x * scale, -bbox.min.y * scale, -center.z * scale)
    parent.add(obj)
  })
}

export function assetBlobForPlaceholder(
  ph: WorldPlaceholder,
  assets: WorldAsset[],
): Blob | undefined {
  if (!ph.worldAssetId) return undefined
  return assets.find((a) => a.id === ph.worldAssetId)?.model3d
}
