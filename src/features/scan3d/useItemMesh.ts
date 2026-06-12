import { useEffect, useRef } from 'react'
import { itemsRepo } from '@/db/repositories'
import type { Item } from '@/types'
import { downloadGlb, pollMesh3DTask } from './mesh3d'

const POLL_MS = 7000

/**
 * Drives pending item mesh-generation tasks: while any item in the list has
 * a `model3dTaskId`, poll the provider; store the GLB when done. Mount once
 * wherever items are listed — resumes automatically across restarts.
 */
export function useItemMeshTasks(items: Item[] | undefined) {
  const busyRef = useRef(false)
  const pendingIds = (items ?? [])
    .filter((it) => it.model3dTaskId)
    .map((it) => it.id)
    .join(',')

  useEffect(() => {
    if (!pendingIds) return
    let stopped = false

    const tick = async () => {
      if (busyRef.current || stopped) return
      busyRef.current = true
      try {
        const pending = (items ?? []).filter((it) => it.model3dTaskId)
        for (const it of pending) {
          if (stopped) break
          try {
            const state = await pollMesh3DTask(it.model3dTaskId!)
            if (state.status === 'SUCCEEDED' && state.glbUrl) {
              const glb = await downloadGlb(state.glbUrl)
              await itemsRepo.update(it.id, {
                model3d: glb,
                model3dTaskId: undefined,
              })
            } else if (state.status === 'FAILED') {
              await itemsRepo.update(it.id, { model3dTaskId: undefined })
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
