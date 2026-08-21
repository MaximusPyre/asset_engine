import { useEffect, type MutableRefObject } from 'react'
import { isDesktopWeb } from '@/lib/platform'

/** FPS-style mouse look via Pointer Lock (desktop walk mode). */
export function useFpsPointerLook(
  enabled: boolean,
  hostRef: React.RefObject<HTMLElement | null>,
  yawRef: MutableRefObject<number>,
  pitchRef: MutableRefObject<number>,
  onLockChange?: (locked: boolean) => void,
) {
  useEffect(() => {
    if (!enabled || !isDesktopWeb()) return
    const host = hostRef.current
    if (!host) return

    const onMove = (e: MouseEvent) => {
      if (document.pointerLockElement !== host) return
      yawRef.current -= e.movementX * 0.0022
      pitchRef.current = Math.max(
        -1.35,
        Math.min(1.35, pitchRef.current - e.movementY * 0.0022),
      )
    }

    const onLock = () => {
      onLockChange?.(document.pointerLockElement === host)
    }

    const onClick = () => {
      if (document.pointerLockElement === host) return
      void host.requestPointerLock()
    }

    host.addEventListener('click', onClick)
    document.addEventListener('mousemove', onMove)
    document.addEventListener('pointerlockchange', onLock)

    return () => {
      host.removeEventListener('click', onClick)
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('pointerlockchange', onLock)
      if (document.pointerLockElement === host) document.exitPointerLock()
      onLockChange?.(false)
    }
  }, [enabled, hostRef, yawRef, pitchRef, onLockChange])
}
