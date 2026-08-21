import { useEffect, useRef } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useNavigate } from 'react-router-dom'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { db } from '@/db/database'
import { TopBar } from '@/components/layout/TopBar'
import { PageLoader } from '@/components/ui/Spinner'
import { dressCosmicWorld } from '@/features/rooms/cosmicDressing'
import { useWalkKeyboard } from '@/hooks/useWalkKeyboard'
import { useFpsPointerLook } from '@/hooks/useFpsPointerLook'
import { getSavedSceneMode, saveSceneMode } from '@/features/rooms/sceneMode'
import type { WorldMode } from '@/features/world/worldTypes'

/**
 * Universe hub — fly between your building habitats in shared deep space (Phase 3).
 */
export function UniverseHubPage() {
  const navigate = useNavigate()
  const buildings = useLiveQuery(() => db.buildings.orderBy('name').toArray(), [])
  const hostRef = useRef<HTMLDivElement>(null)
  const moveRef = useRef({ x: 0, y: 0 })
  const yawRef = useRef(0)
  const pitchRef = useRef(-0.12)
  const modeRef = useRef<WorldMode>('fly')
  useWalkKeyboard(true, moveRef)
  useFpsPointerLook(true, hostRef, yawRef, pitchRef, () => {})

  useEffect(() => {
    modeRef.current = getSavedSceneMode() === 'walk' ? 'walk' : 'fly'
    saveSceneMode('fly')
  }, [])

  useEffect(() => {
    const host = hostRef.current
    if (!host || !buildings?.length) return

    const scene = new THREE.Scene()
    const refS = 120
    dressCosmicWorld(scene, {
      S: refS,
      minX: -refS,
      maxX: refS,
      minZ: -refS,
      maxZ: refS,
      sparse: true,
    })

    const habitats: THREE.Mesh[] = []
    buildings.forEach((b, i) => {
      const angle = (i / buildings.length) * Math.PI * 2
      const radius = 40 + (i % 3) * 12
      const x = b.universeX ?? Math.cos(angle) * radius
      const y = b.universeY ?? 8 + (i % 4) * 6
      const z = b.universeZ ?? Math.sin(angle) * radius
      const mesh = new THREE.Mesh(
        new THREE.IcosahedronGeometry(4 + (i % 2), 1),
        new THREE.MeshStandardMaterial({
          color: b.color ? parseInt(b.color.replace('#', ''), 16) : 0x22d3ee,
          emissive: 0x0891b2,
          emissiveIntensity: 0.35,
          metalness: 0.6,
          roughness: 0.3,
        }),
      )
      mesh.position.set(x, y, z)
      mesh.userData = { buildingId: b.id, label: b.name }
      scene.add(mesh)
      habitats.push(mesh)

      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(6, 0.15, 8, 32),
        new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.5 }),
      )
      ring.rotation.x = Math.PI / 2
      ring.position.copy(mesh.position)
      scene.add(ring)
    })

    const renderer = new THREE.WebGLRenderer({ antialias: true })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.setSize(host.clientWidth, host.clientHeight)
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    host.appendChild(renderer.domElement)

    const camera = new THREE.PerspectiveCamera(70, host.clientWidth / host.clientHeight, 0.5, 2000)
    camera.position.set(0, 30, 80)

    const orbit = new OrbitControls(camera, renderer.domElement)
    orbit.enableDamping = true
    orbit.maxDistance = 400

    const raycaster = new THREE.Raycaster()
    const pointer = new THREE.Vector2()

    const onTap = (e: PointerEvent) => {
      const rect = host.getBoundingClientRect()
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1
      raycaster.setFromCamera(pointer, camera)
      const hit = raycaster.intersectObjects(habitats)[0]
      if (hit?.object.userData.buildingId) {
        navigate(`/buildings/${hit.object.userData.buildingId as string}/world`)
      }
    }
    host.addEventListener('click', onTap)

    let raf = 0
    let last = performance.now()
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      const { x, y } = moveRef.current
      if (x !== 0 || y !== 0) {
        const yaw = yawRef.current
        const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw))
        const right = new THREE.Vector3(-fwd.z, 0, fwd.x)
        camera.position.add(
          fwd.multiplyScalar(y * 55 * dt).add(right.multiplyScalar(x * 55 * dt)),
        )
        camera.position.y += (pitchRef.current < -0.2 ? 1 : pitchRef.current > 0.2 ? -1 : 0) * 30 * dt
      }
      camera.rotation.set(pitchRef.current, yawRef.current, 0, 'YXZ')
      orbit.update()
      renderer.render(scene, camera)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)

    const onResize = () => {
      camera.aspect = host.clientWidth / host.clientHeight
      camera.updateProjectionMatrix()
      renderer.setSize(host.clientWidth, host.clientHeight)
    }
    window.addEventListener('resize', onResize)

    return () => {
      cancelAnimationFrame(raf)
      host.removeEventListener('click', onTap)
      window.removeEventListener('resize', onResize)
      orbit.dispose()
      renderer.dispose()
      renderer.domElement.remove()
    }
  }, [buildings, navigate])

  if (!buildings) return <PageLoader />

  return (
    <>
      <TopBar title="Universe" subtitle="Fly between your habitats · tap to warp in" />
      <div className="relative h-[calc(100dvh-56px)] bg-[#020617]">
        <div ref={hostRef} className="h-full w-full touch-none" />
        {buildings.length === 0 && (
          <p className="absolute inset-0 flex items-center justify-center text-sm text-slate-400">
            Create a building first — it becomes a habitat in the cosmos.
          </p>
        )}
        <p className="pointer-events-none absolute inset-x-0 bottom-4 text-center text-xs text-cyan-200/70">
          WASD fly · tap a glowing habitat to enter its world
        </p>
      </div>
    </>
  )
}
