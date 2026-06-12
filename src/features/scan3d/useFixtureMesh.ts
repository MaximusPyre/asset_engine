import { useEffect, useRef } from 'react'
import { fixturesRepo } from '@/db/repositories'
import type { Fixture } from '@/types'
import { downloadGlb, pollMesh3DTask } from './mesh3d'

const POLL_MS = 7000

/**
 * Drives pending furniture mesh-generation tasks for a room: while any
 * fixture has a `model3dTaskId`, poll the provider; store the GLB when done.
 * Mount once on the room page — resumes automatically across restarts.
 */
export function useFixtureMeshTasks(fixtures: Fixture[] | undefined) {
  const busyRef = useRef(false)
  const pendingIds = (fixtures ?? [])
    .filter((f) => f.model3dTaskId)
    .map((f) => f.id)
    .join(',')

  useEffect(() => {
    if (!pendingIds) return
    let stopped = false

    const tick = async () => {
      if (busyRef.current || stopped) return
      busyRef.current = true
      try {
        const pending = (fixtures ?? []).filter((f) => f.model3dTaskId)
        for (const f of pending) {
          if (stopped) break
          try {
            const state = await pollMesh3DTask(f.model3dTaskId!)
            if (state.status === 'SUCCEEDED' && state.glbUrl) {
              const glb = await downloadGlb(state.glbUrl)
              await fixturesRepo.update(f.id, {
                model3d: glb,
                model3dTaskId: undefined,
              })
            } else if (state.status === 'FAILED') {
              await fixturesRepo.update(f.id, { model3dTaskId: undefined })
            }
          } catch {
            // transient network/key issue — retry next tick
          }
        }
      } finally {
        busyRef.current = false
      }
    }

    void tick()
    const interval = setInterval(() => void tick(), POLL_MS)
    return () => {
      stopped = true
      clearInterval(interval)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingIds])
}
