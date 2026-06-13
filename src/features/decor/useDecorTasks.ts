import { useEffect, useRef } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '@/db/database'
import { emitLoot } from '@/features/game/wallet'
import { advanceDecorTask } from './decorPacks'

const POLL_MS = 8000

/**
 * Global decor-forge driver: advances pending pack generations
 * (preview → refine → ready) wherever the app is. Mounted once in AppShell
 * so packs keep forging while the user does anything else.
 */
export function useDecorTaskDriver() {
  const pending = useLiveQuery(
    () => db.decor.where('stage').anyOf('preview', 'refine').toArray(),
    [],
  )
  const busyRef = useRef(false)
  const pendingIds = (pending ?? []).map((d) => d.id).join(',')

  useEffect(() => {
    if (!pendingIds) return
    let stopped = false
    const tick = async () => {
      if (busyRef.current || stopped) return
      busyRef.current = true
      try {
        const list = await db.decor.where('stage').anyOf('preview', 'refine').toArray()
        for (const d of list) {
          if (stopped) break
          try {
            const changed = await advanceDecorTask(d)
            if (changed) {
              const fresh = await db.decor.get(d.id)
              if (fresh?.stage === 'ready') emitLoot(`🎁 ${fresh.name} is forged!`)
            }
          } catch {
            // transient network issue — retry next tick
          }
        }
      } finally {
        busyRef.current = false
      }
    }
    void tick()
    const iv = setInterval(() => void tick(), POLL_MS)
    return () => {
      stopped = true
      clearInterval(iv)
    }
  }, [pendingIds])
}
