import * as THREE from 'three'
import type { MutableRefObject } from 'react'
import { resolveCollisions2D } from '@/features/mapping/collision2d'
import { updateWalkDoors } from '@/features/rooms/roomWalkWalls'
import { animatePlaceholderMesh } from '@/features/world/placeholderMesh'
import type { WorldMode, WorldRefs } from '@/features/world/worldTypes'

export interface WorldMoveRefs {
  x: number
  y: number
}

export interface WorldTickContext {
  w: WorldRefs
  mode: WorldMode
  dt: number
  now: number
  move: WorldMoveRefs
  yaw: number
  pitch: number
  grabbed: { kind: 'fixture' | 'box'; id: string } | null
  traveledDoorRef: MutableRefObject<string | null>
  updateGrabbed?: (w: WorldRefs) => void
  findActive: boolean
  findQuestRefs?: {
    distEl: HTMLSpanElement | null
    barEl: HTMLDivElement | null
    statusEl: HTMLParagraphElement | null
  }
}

export function clampOrbitTarget(w: WorldRefs): void {
  const panR = w.layout.refRoomS * 0.32
  w.orbit.target.x = THREE.MathUtils.clamp(
    w.orbit.target.x,
    w.center.x - panR,
    w.center.x + panR,
  )
  w.orbit.target.z = THREE.MathUtils.clamp(
    w.orbit.target.z,
    w.center.z - panR,
    w.center.z + panR,
  )
  w.orbit.target.y = THREE.MathUtils.clamp(
    w.orbit.target.y,
    w.eyeH * 0.15,
    w.eyeH * 3.5,
  )
}

export function tickWalkMovement(
  w: WorldRefs,
  move: WorldMoveRefs,
  yaw: number,
  pitch: number,
  dt: number,
): void {
  const { x, y } = move
  if (x !== 0 || y !== 0) {
    const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw))
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x)
    const delta = fwd
      .multiplyScalar(y * w.speed * dt)
      .add(right.multiplyScalar(x * w.speed * dt))
    const p = w.camera.position.add(delta)
    p.x = Math.min(w.bounds.maxX, Math.max(w.bounds.minX, p.x))
    p.z = Math.min(w.bounds.maxZ, Math.max(w.bounds.minZ, p.z))
    const slot = w.layout.slots.find(
      (s) =>
        s.floorLevel === 0 &&
        p.x >= s.rx &&
        p.x <= s.rx + s.rw &&
        p.z >= s.rz &&
        p.z <= s.rz + s.rd,
    )
    p.y = slot ? slot.floorY + w.eyeH : w.defaultSpawn.y
    resolveCollisions2D(p, w.colliders, w.playerRadius)
  }
  w.camera.rotation.set(pitch, yaw, 0, 'YXZ')
}

export function tickFlyMovement(
  w: WorldRefs,
  move: WorldMoveRefs,
  yaw: number,
  pitch: number,
  dt: number,
): void {
  const { x, y } = move
  const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw))
  const right = new THREE.Vector3(-fwd.z, 0, fwd.x)
  const up = new THREE.Vector3(0, 1, 0)
  const vert = pitch < -0.3 ? 1 : pitch > 0.35 ? -1 : 0
  const delta = fwd
    .multiplyScalar(y * w.flySpeed * dt)
    .add(right.multiplyScalar(x * w.flySpeed * dt))
    .add(up.multiplyScalar(vert * w.flySpeed * dt * 0.6))
  w.camera.position.add(delta)
  w.camera.rotation.set(pitch, yaw, 0, 'YXZ')
}

export function tickWorldFrame(ctx: WorldTickContext): void {
  const { w, mode, dt, now, move, yaw, pitch, traveledDoorRef, findActive, findQuestRefs } = ctx

  if (mode === 'orbit') {
    w.orbit.update()
    clampOrbitTarget(w)
  } else if (mode === 'walk') {
    tickWalkMovement(w, move, yaw, pitch, dt)
    updateWalkDoors(
      w.doors,
      w.colliders,
      w.camera.position.x,
      w.camera.position.z,
      w.layout.refRoomS,
      dt,
      (door) => {
        if (door.traverseX != null && door.traverseZ != null) {
          w.camera.position.x = door.traverseX
          w.camera.position.z = door.traverseZ
        }
      },
      undefined,
      traveledDoorRef,
    )
    ctx.updateGrabbed?.(w)
  } else {
    tickFlyMovement(w, move, yaw, pitch, dt)
  }

  for (const obj of w.placeholderObjs.values()) animatePlaceholderMesh(obj, dt)

  if (findActive) {
    const stats = w.questGuide.update({
      playerX: w.camera.position.x,
      playerZ: w.camera.position.z,
      eyeH: w.eyeH,
      refS: w.layout.refRoomS,
      t: now / 1000,
      colliders: w.colliders,
    })
    if (findQuestRefs?.distEl) {
      findQuestRefs.distEl.textContent = stats.arrived
        ? 'ARRIVED'
        : `${stats.distanceM.toFixed(1)} m`
    }
    if (findQuestRefs?.barEl) {
      findQuestRefs.barEl.style.width = `${Math.round(stats.progress * 100)}%`
    }
    if (findQuestRefs?.statusEl) {
      findQuestRefs.statusEl.textContent = stats.arrived
        ? 'Objective in reach — look for the golden beacon'
        : 'Follow the blue trail'
    }
  }

  w.dressing.update(dt, w.camera.position)
  w.renderer.render(w.scene, w.camera)
}

export function applyModeSwitch(
  w: WorldRefs,
  next: WorldMode,
  yawRef: { current: number },
  pitchRef: { current: number },
): void {
  if (next === 'orbit') {
    w.orbit.enabled = true
    w.orbit.maxPolarAngle = Math.PI / 2 - 0.04
    const rs = w.layout.refRoomS
    w.camera.position.set(w.center.x + rs * 0.12, w.eyeH * 2.2, w.center.z + rs * 0.5)
    w.orbit.target.copy(w.center)
    w.orbit.update()
    return
  }

  w.orbit.enabled = false
  if (next === 'fly' || next === 'god') {
    w.orbit.maxPolarAngle = Math.PI
    if (w.camera.position.y < w.eyeH * 0.5) {
      w.camera.position.y = w.eyeH * 2
    }
    w.camera.rotation.set(pitchRef.current, yawRef.current, 0, 'YXZ')
    return
  }

  w.camera.position.y = w.defaultSpawn.y
  pitchRef.current = -0.05
  w.camera.rotation.set(pitchRef.current, yawRef.current, 0, 'YXZ')
}
