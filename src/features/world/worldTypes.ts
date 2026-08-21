import type * as THREE from 'three'
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type { Collider2D } from '@/features/mapping/collision2d'
import type { QuestGuide3D } from '@/features/locate/questTrail3d'
import type { WalkDoor } from '@/features/rooms/roomWalkWalls'
import type { Dressing } from '@/features/rooms/worldDressing'
import type { WorldLayout, WorldRoomSlot } from '@/features/buildings/worldLayout'

/** Camera / interaction modes in Manticore World. */
export type WorldMode = 'orbit' | 'walk' | 'fly' | 'god'

export type WorldSelection =
  | { kind: 'box'; id: string; label: string; roomId?: string }
  | { kind: 'fixture'; id: string; label: string; roomId?: string }
  | { kind: 'item'; id: string; label: string; boxId: string; roomId?: string }
  | { kind: 'room'; id: string; label: string }
  | { kind: 'placeholder'; id: string; label: string }
  | null

export interface RoomSlotMeta {
  outline: { x: number; y: number }[]
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number }
  rx: number
  rz: number
  rw: number
  rd: number
  floorY: number
}

export interface WorldRefs {
  renderer: THREE.WebGLRenderer
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  orbit: OrbitControls
  dressing: Dressing
  tappables: THREE.Object3D[]
  ground: THREE.Object3D[]
  colliders: Collider2D[]
  doors: WalkDoor[]
  roomOutlines: { roomId: string; outline: { x: number; y: number }[]; floorY: number }[]
  fixtureObjs: Map<string, THREE.Object3D[]>
  boxObjs: Map<string, THREE.Object3D[]>
  boxPos: Map<string, { x: number; z: number }>
  loosePos: Map<string, { x: number; z: number }>
  roomFloors: { roomId: string; mesh: THREE.Mesh; slot: WorldRoomSlot }[]
  roomSlotMeta: Map<string, RoomSlotMeta>
  placeholderObjs: Map<string, THREE.Object3D>
  questGuide: QuestGuide3D
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number }
  eyeH: number
  walkS: number
  layout: WorldLayout
  defaultSpawn: { x: number; z: number; y: number }
  playerRadius: number
  speed: number
  flySpeed: number
  center: THREE.Vector3
  W: number
  H: number
  S: number
}

export const UNDERABLE_FIXTURES = new Set([
  'bed',
  'desk',
  'table',
  'sofa',
  'workbench',
  'counter',
  'stairs',
])
