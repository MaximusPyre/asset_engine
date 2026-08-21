import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { saveSceneMode } from '@/features/rooms/sceneMode'
import { resolveWorldWalkSpawn, type WorldWalkSpawn } from '@/features/buildings/worldWalkNav'
import { safeSpawnInSlot } from '@/features/buildings/worldLayout'
import { buildWorldScene, type BuildWorldSceneInput } from '@/features/world/worldSceneGraph'
import { applyModeSwitch, tickWorldFrame } from '@/features/world/worldInput'
import type { WorldMode, WorldRefs } from '@/features/world/worldTypes'
import type { FindTargetInfo } from '@/features/locate/worldFindTarget'
import type { Building, Room } from '@/types'

export interface UseWorldSceneOptions {
  hostRef: React.RefObject<HTMLDivElement | null>
  buildInput: Omit<BuildWorldSceneInput, 'host' | 'objectUrls'> | null
  modeRef: React.MutableRefObject<WorldMode>
  moveRef: React.MutableRefObject<{ x: number; y: number }>
  yawRef: React.MutableRefObject<number>
  pitchRef: React.MutableRefObject<number>
  worldRef: React.MutableRefObject<WorldRefs | null>
  camSaveRef: React.MutableRefObject<{
    pos: THREE.Vector3
    yaw: number
    pitch: number
    target: THREE.Vector3
  } | null>
  spawnFromNavRef: React.MutableRefObject<WorldWalkSpawn | null>
  findTargetRef: React.MutableRefObject<FindTargetInfo | null>
  traveledDoorRef: React.MutableRefObject<string | null>
  grabbedRef: React.MutableRefObject<{ kind: 'fixture' | 'box'; id: string } | null>
  updateGrabbed?: (w: WorldRefs) => void
  findQuestDistRef: React.RefObject<HTMLSpanElement | null>
  findQuestBarRef: React.RefObject<HTMLDivElement | null>
  findQuestStatusRef: React.RefObject<HTMLParagraphElement | null>
  rooms: Room[] | undefined
  building: Building | undefined
  onBuilt?: () => void
  setMode: (m: WorldMode) => void
}

export function useWorldScene(opts: UseWorldSceneOptions): void {
  const {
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
    onBuilt,
    setMode,
  } = opts

  const onBuiltRef = useRef(onBuilt)
  onBuiltRef.current = onBuilt

  useEffect(() => {
    const host = hostRef.current
    if (!host || !buildInput) return

    const objectUrls: string[] = []
    const refs = buildWorldScene({ ...buildInput, host, objectUrls })
    worldRef.current = refs

    const ft = findTargetRef.current
    if (ft) {
      refs.questGuide.setTarget(ft.x, ft.z)
      refs.questGuide.setActive(true)
    }

    const saved = camSaveRef.current
    const navSpawn = building
      ? resolveWorldWalkSpawn(spawnFromNavRef.current, rooms ?? [], building)
      : null
    if (navSpawn?.x != null && navSpawn?.z != null) {
      spawnFromNavRef.current = null
      let sx = navSpawn.x
      let sz = navSpawn.z
      if (navSpawn.roomId) {
        const slot = refs.layout.slots.find((s) => s.room.id === navSpawn.roomId)
        if (slot) {
          const safe = safeSpawnInSlot(slot, refs.colliders, refs.playerRadius)
          sx = safe.x
          sz = safe.z
        }
      }
      refs.orbit.enabled = false
      refs.camera.position.set(sx, refs.defaultSpawn.y, sz)
      if (navSpawn.yaw != null) yawRef.current = navSpawn.yaw
      pitchRef.current = -0.05
      refs.camera.rotation.set(pitchRef.current, yawRef.current, 0, 'YXZ')
      modeRef.current = 'walk'
      setMode('walk')
      saveSceneMode('walk')
    } else if (saved) {
      refs.camera.position.copy(saved.pos)
      yawRef.current = saved.yaw
      pitchRef.current = saved.pitch
      if (modeRef.current === 'orbit') {
        refs.orbit.target.copy(saved.target)
        refs.orbit.update()
      } else {
        refs.orbit.enabled = false
        refs.camera.rotation.set(saved.pitch, saved.yaw, 0, 'YXZ')
      }
    } else if (modeRef.current === 'orbit') {
      const rs = refs.layout.refRoomS
      refs.camera.position.set(
        refs.center.x + rs * 0.15,
        refs.eyeH * 2.2,
        refs.center.z + rs * 0.55,
      )
      refs.orbit.target.copy(refs.center)
      refs.orbit.update()
    } else {
      refs.orbit.enabled = false
      refs.camera.position.set(refs.defaultSpawn.x, refs.defaultSpawn.y, refs.defaultSpawn.z)
      refs.camera.rotation.set(pitchRef.current, yawRef.current, 0, 'YXZ')
    }

    const activeMode = modeRef.current
    if (activeMode === 'fly' || activeMode === 'god') {
      applyModeSwitch(refs, activeMode, yawRef, pitchRef)
    } else if (activeMode === 'walk' && !navSpawn) {
      refs.orbit.enabled = false
    } else if (activeMode === 'orbit') {
      refs.orbit.enabled = true
    }

    let raf = 0
    let last = performance.now()
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      const w = worldRef.current
      if (w) {
        tickWorldFrame({
          w,
          mode: modeRef.current,
          dt,
          now,
          move: moveRef.current,
          yaw: yawRef.current,
          pitch: pitchRef.current,
          grabbed: grabbedRef.current,
          traveledDoorRef,
          updateGrabbed,
          findActive: !!findTargetRef.current,
          findQuestRefs: {
            distEl: findQuestDistRef.current,
            barEl: findQuestBarRef.current,
            statusEl: findQuestStatusRef.current,
          },
        })
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)

    const onResize = () => {
      const w = worldRef.current
      if (!w) return
      w.camera.aspect = host.clientWidth / host.clientHeight
      w.camera.updateProjectionMatrix()
      w.renderer.setSize(host.clientWidth, host.clientHeight)
    }
    window.addEventListener('resize', onResize)
    onBuiltRef.current?.()

    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', onResize)
      camSaveRef.current = {
        pos: refs.camera.position.clone(),
        yaw: yawRef.current,
        pitch: pitchRef.current,
        target: refs.orbit.target.clone(),
      }
      refs.orbit.dispose()
      refs.renderer.dispose()
      refs.renderer.domElement.remove()
      for (const url of objectUrls) URL.revokeObjectURL(url)
      worldRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buildInput, building?.id])
}
