import { useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent, MouseEvent } from 'react'
import type { Point } from '@/types'
import { Button } from '@/components/ui/Button'
import { POLY_CANVAS, DEFAULT_CUSTOM, pointsToSvg } from './shapeTemplates'

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

interface RoomShapeEditorProps {
  value: Point[]
  onChange: (points: Point[]) => void
  color: string
}

/** Tap to add corners, drag to move, select a corner to remove it. */
export function RoomShapeEditor({ value, onChange, color }: RoomShapeEditorProps) {
  const svgRef = useRef<SVGSVGElement>(null)
  const dragIndex = useRef<number | null>(null)
  const movedRef = useRef(false)
  const [selected, setSelected] = useState<number | null>(null)

  const { width, height } = POLY_CANVAS

  const toNorm = (clientX: number, clientY: number): Point => {
    const rect = svgRef.current!.getBoundingClientRect()
    return {
      x: clamp((clientX - rect.left) / rect.width, 0, 1),
      y: clamp((clientY - rect.top) / rect.height, 0, 1),
    }
  }

  const addPoint = (e: MouseEvent) => {
    if (movedRef.current) {
      movedRef.current = false
      return
    }
    const p = toNorm(e.clientX, e.clientY)
    onChange(insertNearestEdge(value, p))
  }

  const onVertexDown = (e: ReactPointerEvent, index: number) => {
    e.stopPropagation()
    ;(e.target as Element).setPointerCapture?.(e.pointerId)
    dragIndex.current = index
    movedRef.current = false
    setSelected(index)
  }

  const onVertexMove = (e: ReactPointerEvent) => {
    if (dragIndex.current == null) return
    e.stopPropagation()
    movedRef.current = true
    const p = toNorm(e.clientX, e.clientY)
    const next = value.map((pt, i) => (i === dragIndex.current ? p : pt))
    onChange(next)
  }

  const onVertexUp = (e: ReactPointerEvent) => {
    e.stopPropagation()
    dragIndex.current = null
  }

  const removeSelected = () => {
    if (selected == null || value.length <= 3) return
    onChange(value.filter((_, i) => i !== selected))
    setSelected(null)
  }

  const handleR = Math.min(width, height) * 0.022

  return (
    <div className="flex flex-col gap-2">
      <div
        className="overflow-hidden rounded-2xl border border-border bg-canvas"
        style={{ aspectRatio: width / height, touchAction: 'none' }}
      >
        <svg
          ref={svgRef}
          viewBox={`0 0 ${width} ${height}`}
          className="h-full w-full"
          preserveAspectRatio="none"
        >
          <rect
            x={0}
            y={0}
            width={width}
            height={height}
            fill="#f8fafc"
            onClick={addPoint}
          />
          <polygon
            points={pointsToSvg(value, width, height)}
            fill={`${color}22`}
            stroke={color}
            strokeWidth={4}
            strokeLinejoin="round"
            onClick={addPoint}
          />
          {value.map((p, i) => (
            <circle
              key={i}
              cx={p.x * width}
              cy={p.y * height}
              r={handleR}
              fill={selected === i ? color : '#ffffff'}
              stroke={color}
              strokeWidth={handleR * 0.4}
              style={{ cursor: 'grab' }}
              onPointerDown={(e) => onVertexDown(e, i)}
              onPointerMove={onVertexMove}
              onPointerUp={onVertexUp}
            />
          ))}
        </svg>
      </div>
      <div className="flex items-center justify-between">
        <p className="text-xs text-slate-400">
          Tap to add a corner · drag to move · {value.length} corners
        </p>
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="ghost"
            disabled={selected == null || value.length <= 3}
            onClick={removeSelected}
          >
            Remove corner
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              onChange(DEFAULT_CUSTOM)
              setSelected(null)
            }}
          >
            Reset
          </Button>
        </div>
      </div>
    </div>
  )
}

/** Insert a new point on the polygon edge closest to p. */
function insertNearestEdge(points: Point[], p: Point): Point[] {
  if (points.length < 2) return [...points, p]
  let bestIndex = 0
  let bestDist = Infinity
  for (let i = 0; i < points.length; i++) {
    const a = points[i]
    const b = points[(i + 1) % points.length]
    const d = distToSegment(p, a, b)
    if (d < bestDist) {
      bestDist = d
      bestIndex = i
    }
  }
  const next = [...points]
  next.splice(bestIndex + 1, 0, p)
  return next
}

function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const lenSq = dx * dx + dy * dy
  if (lenSq === 0) return Math.hypot(p.x - a.x, p.y - a.y)
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq
  t = clamp(t, 0, 1)
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
}
