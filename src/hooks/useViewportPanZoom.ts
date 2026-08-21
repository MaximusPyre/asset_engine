import { useCallback, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

interface Transform {
  scale: number
  tx: number
  ty: number
}

/** Pinch-zoom + one-finger pan for map previews (building map, locate route, …). */
export function useViewportPanZoom(opts?: {
  minScale?: number
  maxScale?: number
  /** When false, one-finger drag does not pan (pinch zoom still works). */
  panEnabled?: boolean
}) {
  const MIN_SCALE = opts?.minScale ?? 0.45
  const MAX_SCALE = opts?.maxScale ?? 3.5
  const panEnabled = opts?.panEnabled ?? true
  const TAP_THRESHOLD = 8

  const [transform, setTransform] = useState<Transform>({ scale: 1, tx: 0, ty: 0 })
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const gesture = useRef<{ dist: number; mid: { x: number; y: number } } | null>(null)
  const panStart = useRef<{ x: number; y: number; moved: boolean } | null>(null)

  const computeGesture = useCallback(() => {
    const pts = [...pointers.current.values()]
    const [a, b] = pts
    return {
      dist: Math.hypot(a.x - b.x, a.y - b.y),
      mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    }
  }, [])

  const onPointerDown = useCallback((e: ReactPointerEvent) => {
    ;(e.currentTarget as Element).setPointerCapture?.(e.pointerId)
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pointers.current.size === 1) {
      panStart.current = { x: e.clientX, y: e.clientY, moved: false }
    } else if (pointers.current.size === 2) {
      gesture.current = computeGesture()
    }
  }, [computeGesture])

  const onPointerMove = useCallback(
    (e: ReactPointerEvent) => {
      if (!pointers.current.has(e.pointerId)) return
      const prev = pointers.current.get(e.pointerId)!
      pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })

      const prev2 = gesture.current
      if (pointers.current.size >= 2 && prev2) {
        const next = computeGesture()
        setTransform((t) => {
          const factor = next.dist / (prev2.dist || next.dist)
          const newScale = clamp(t.scale * factor, MIN_SCALE, MAX_SCALE)
          const ratio = newScale / t.scale
          return {
            scale: newScale,
            tx: next.mid.x - ratio * (prev2.mid.x - t.tx),
            ty: next.mid.y - ratio * (prev2.mid.y - t.ty),
          }
        })
        gesture.current = next
        return
      }

      if (pointers.current.size === 1 && panStart.current && panEnabled) {
        const dx = e.clientX - prev.x
        const dy = e.clientY - prev.y
        if (
          Math.abs(e.clientX - panStart.current.x) > TAP_THRESHOLD ||
          Math.abs(e.clientY - panStart.current.y) > TAP_THRESHOLD
        ) {
          panStart.current.moved = true
        }
        setTransform((t) => ({ ...t, tx: t.tx + dx, ty: t.ty + dy }))
      }
    },
    [MAX_SCALE, MIN_SCALE, computeGesture, panEnabled],
  )

  const onPointerUp = useCallback((e: ReactPointerEvent) => {
    pointers.current.delete(e.pointerId)
    if (pointers.current.size < 2) gesture.current = null
    if (pointers.current.size === 0) panStart.current = null
    try {
      ;(e.currentTarget as Element).releasePointerCapture?.(e.pointerId)
    } catch {
      // ignore
    }
  }, [])

  const zoomBy = useCallback(
    (factor: number) => {
      setTransform((t) => ({
        ...t,
        scale: clamp(t.scale * factor, MIN_SCALE, MAX_SCALE),
      }))
    },
    [MAX_SCALE, MIN_SCALE],
  )

  const reset = useCallback(() => {
    setTransform({ scale: 1, tx: 0, ty: 0 })
  }, [])

  const innerStyle = {
    transform: `translate(${transform.tx}px, ${transform.ty}px) scale(${transform.scale})`,
  } as const

  return {
    transform,
    innerStyle,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel: onPointerUp,
    },
    zoomIn: () => zoomBy(1.25),
    zoomOut: () => zoomBy(1 / 1.25),
    reset,
  }
}
