import { useEffect, useMemo, useRef, useState } from 'react'
import { cn } from '@/lib/cn'

/**
 * Drag-to-spin "3D model" viewer: swipes scrub through the orbit frames so
 * the object rotates under your finger. Idles with a slow auto-spin until the
 * first touch.
 */

interface SpinViewerProps {
  frames: Blob[]
  className?: string
}

const PX_PER_FRAME = 24

export function SpinViewer({ frames, className }: SpinViewerProps) {
  const [index, setIndex] = useState(0)
  const [interacted, setInteracted] = useState(false)
  const dragRef = useRef<{ startX: number; startIndex: number } | null>(null)

  const urls = useMemo(() => frames.map((f) => URL.createObjectURL(f)), [frames])
  useEffect(
    () => () => {
      for (const url of urls) URL.revokeObjectURL(url)
    },
    [urls],
  )

  // Idle auto-spin until the user grabs it.
  useEffect(() => {
    if (interacted || urls.length < 2) return
    const t = setInterval(() => setIndex((i) => (i + 1) % urls.length), 180)
    return () => clearInterval(t)
  }, [interacted, urls.length])

  if (urls.length === 0) return null

  const onPointerDown = (e: React.PointerEvent) => {
    setInteracted(true)
    dragRef.current = { startX: e.clientX, startIndex: index }
    ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const drag = dragRef.current
    if (!drag) return
    const delta = Math.round((e.clientX - drag.startX) / PX_PER_FRAME)
    const n = urls.length
    setIndex((((drag.startIndex + delta) % n) + n) % n)
  }
  const onPointerUp = () => {
    dragRef.current = null
  }

  return (
    <div
      className={cn(
        'relative select-none overflow-hidden rounded-2xl bg-gradient-to-b from-slate-100 to-slate-200',
        className,
      )}
      style={{ touchAction: 'pan-y' }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      <img
        src={urls[index]}
        alt="3D model"
        draggable={false}
        className="aspect-[4/3] w-full object-cover"
      />
      <span className="absolute left-2 top-2 rounded-full bg-slate-900/80 px-2 py-0.5 text-[10px] font-bold text-white">
        🧊 3D
      </span>
      <span className="absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full bg-slate-900/70 px-2.5 py-1 text-[10px] font-medium text-white">
        ↔ drag to spin · {index + 1}/{urls.length}
      </span>
    </div>
  )
}
