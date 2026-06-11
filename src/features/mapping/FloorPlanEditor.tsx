import { useCallback, useEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import type { Box, Fixture, Room } from '@/types'
import { cn } from '@/lib/cn'
import { pointsToSvg } from './shapeTemplates'
import { fixtureSpec } from './fixtureCatalog'

interface Transform {
  scale: number
  tx: number
  ty: number
}

const MIN_SCALE = 1
const MAX_SCALE = 5
const TAP_THRESHOLD = 6 // px of movement still treated as a tap
const MIN_FIXTURE_SIZE = 0.025 // normalized minimum footprint per axis

interface FloorPlanEditorProps {
  room: Room
  boxes: Box[]
  fixtures: Fixture[]
  /** Box currently awaiting placement; a tap on the map sets its position. */
  placingBoxId: string | null
  /** Box to emphasise with a pulse and auto-focus (locate flow). */
  highlightBoxId?: string | null
  /** Sandbox build mode: fixtures editable, container markers frozen. */
  decorating?: boolean
  selectedFixtureId?: string | null
  onPlace: (boxId: string, x: number, y: number) => void
  onMove: (boxId: string, x: number, y: number) => void
  onMarkerTap: (boxId: string) => void
  onFixtureSelect?: (id: string | null) => void
  onFixtureChange?: (
    id: string,
    changes: Partial<Pick<Fixture, 'x' | 'y' | 'w' | 'h'>>,
  ) => void
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

export function FloorPlanEditor({
  room,
  boxes,
  fixtures,
  placingBoxId,
  highlightBoxId,
  decorating = false,
  selectedFixtureId,
  onPlace,
  onMove,
  onMarkerTap,
  onFixtureSelect,
  onFixtureChange,
}: FloorPlanEditorProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const [transform, setTransform] = useState<Transform>({ scale: 1, tx: 0, ty: 0 })

  // Gesture bookkeeping kept in refs so handlers stay stable across renders.
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const gesture = useRef<{ dist: number; mid: { x: number; y: number } } | null>(
    null,
  )
  const panStart = useRef<{ x: number; y: number; moved: boolean } | null>(null)

  // Live drag state for a single marker (normalised coordinates).
  const [dragging, setDragging] = useState<{
    id: string
    x: number
    y: number
  } | null>(null)
  const dragMoved = useRef(false)

  // Live fixture drag / resize previews (normalised coordinates).
  const [fixtureDrag, setFixtureDrag] = useState<{
    id: string
    x: number
    y: number
  } | null>(null)
  const fixtureDragStart = useRef<{
    pointer: { x: number; y: number }
    origin: { x: number; y: number }
    moved: boolean
  } | null>(null)
  const [fixtureResize, setFixtureResize] = useState<{
    id: string
    w: number
    h: number
  } | null>(null)

  const placed = boxes.filter((b) => b.x != null && b.y != null)

  const W = room.mapWidth
  const H = room.mapHeight

  // Auto-focus on the highlighted box (locate flow): centre it and zoom in.
  useEffect(() => {
    if (!highlightBoxId) return
    const target = boxes.find((b) => b.id === highlightBoxId)
    if (!target || target.x == null || target.y == null) return
    const rect = containerRef.current?.getBoundingClientRect()
    if (!rect) return
    const scale = 2.2
    setTransform({
      scale,
      tx: rect.width / 2 - scale * target.x * rect.width,
      ty: rect.height / 2 - scale * target.y * rect.height,
    })
  }, [highlightBoxId, boxes])

  const toNormalised = useCallback((clientX: number, clientY: number) => {
    const rect = svgRef.current?.getBoundingClientRect()
    if (!rect) return { x: 0.5, y: 0.5 }
    return {
      x: clamp((clientX - rect.left) / rect.width, 0, 1),
      y: clamp((clientY - rect.top) / rect.height, 0, 1),
    }
  }, [])

  // --- Viewport pan / pinch-zoom -------------------------------------------
  const onViewportPointerDown = (e: ReactPointerEvent) => {
    ;(e.target as Element).setPointerCapture?.(e.pointerId)
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pointers.current.size === 1) {
      panStart.current = { x: e.clientX, y: e.clientY, moved: false }
    } else if (pointers.current.size === 2) {
      gesture.current = computeGesture()
    }
  }

  const computeGesture = () => {
    const pts = [...pointers.current.values()]
    const [a, b] = pts
    return {
      dist: Math.hypot(a.x - b.x, a.y - b.y),
      mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    }
  }

  const onViewportPointerMove = (e: ReactPointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return
    const prev = pointers.current.get(e.pointerId)!
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })

    const prev2 = gesture.current
    if (pointers.current.size >= 2 && prev2) {
      const next = computeGesture()
      // Capture `prev2` in the closure rather than reading `gesture.current`
      // inside the updater: the ref may be nulled by a pointerup before React
      // runs this updater, which would otherwise throw on `.dist`.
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

    if (pointers.current.size === 1 && panStart.current) {
      const dx = e.clientX - prev.x
      const dy = e.clientY - prev.y
      if (Math.abs(e.clientX - panStart.current.x) > TAP_THRESHOLD ||
        Math.abs(e.clientY - panStart.current.y) > TAP_THRESHOLD) {
        panStart.current.moved = true
      }
      setTransform((t) => ({ ...t, tx: t.tx + dx, ty: t.ty + dy }))
    }
  }

  const onViewportPointerUp = (e: ReactPointerEvent) => {
    const wasTap = panStart.current && !panStart.current.moved
    pointers.current.delete(e.pointerId)
    if (pointers.current.size < 2) gesture.current = null
    if (pointers.current.size === 0) {
      if (wasTap) {
        if (placingBoxId) {
          // A clean tap on empty canvas places the pending box.
          const { x, y } = toNormalised(e.clientX, e.clientY)
          onPlace(placingBoxId, x, y)
        } else if (decorating) {
          // Tap on empty canvas clears the fixture selection.
          onFixtureSelect?.(null)
        }
      }
      panStart.current = null
    }
  }

  // --- Marker dragging ------------------------------------------------------
  const onMarkerPointerDown = (e: ReactPointerEvent, box: Box) => {
    e.stopPropagation()
    ;(e.target as Element).setPointerCapture?.(e.pointerId)
    dragMoved.current = false
    setDragging({ id: box.id, x: box.x!, y: box.y! })
  }

  const onMarkerPointerMove = (e: ReactPointerEvent) => {
    if (!dragging) return
    e.stopPropagation()
    dragMoved.current = true
    const { x, y } = toNormalised(e.clientX, e.clientY)
    setDragging({ id: dragging.id, x, y })
  }

  const onMarkerPointerUp = (e: ReactPointerEvent, box: Box) => {
    if (!dragging) return
    e.stopPropagation()
    if (dragMoved.current) {
      onMove(box.id, dragging.x, dragging.y)
    } else {
      onMarkerTap(box.id)
    }
    setDragging(null)
  }

  // --- Fixture dragging (sandbox mode) --------------------------------------
  const onFixturePointerDown = (e: ReactPointerEvent, fixture: Fixture) => {
    if (!decorating) return
    e.stopPropagation()
    ;(e.target as Element).setPointerCapture?.(e.pointerId)
    fixtureDragStart.current = {
      pointer: toNormalised(e.clientX, e.clientY),
      origin: { x: fixture.x, y: fixture.y },
      moved: false,
    }
    setFixtureDrag({ id: fixture.id, x: fixture.x, y: fixture.y })
  }

  const onFixturePointerMove = (e: ReactPointerEvent) => {
    const start = fixtureDragStart.current
    if (!fixtureDrag || !start) return
    e.stopPropagation()
    const p = toNormalised(e.clientX, e.clientY)
    const dx = p.x - start.pointer.x
    const dy = p.y - start.pointer.y
    if (Math.abs(dx) > 0.004 || Math.abs(dy) > 0.004) start.moved = true
    setFixtureDrag({
      id: fixtureDrag.id,
      x: clamp(start.origin.x + dx, 0, 1),
      y: clamp(start.origin.y + dy, 0, 1),
    })
  }

  const onFixturePointerUp = (e: ReactPointerEvent, fixture: Fixture) => {
    const start = fixtureDragStart.current
    if (!fixtureDrag || !start) return
    e.stopPropagation()
    if (start.moved) {
      onFixtureChange?.(fixture.id, { x: fixtureDrag.x, y: fixtureDrag.y })
      // Keep it selected after a move — feels like picking it up and dropping it.
      onFixtureSelect?.(fixture.id)
    } else {
      onFixtureSelect?.(
        selectedFixtureId === fixture.id ? null : fixture.id,
      )
    }
    fixtureDragStart.current = null
    setFixtureDrag(null)
  }

  // --- Fixture resizing (corner handle) --------------------------------------
  const onResizePointerDown = (e: ReactPointerEvent, fixture: Fixture) => {
    e.stopPropagation()
    ;(e.target as Element).setPointerCapture?.(e.pointerId)
    setFixtureResize({ id: fixture.id, w: fixture.w, h: fixture.h })
  }

  const onResizePointerMove = (e: ReactPointerEvent, fixture: Fixture) => {
    if (!fixtureResize) return
    e.stopPropagation()
    const p = toNormalised(e.clientX, e.clientY)
    // Pointer position in the fixture's rotated local frame (canvas units).
    const px = (p.x - fixture.x) * W
    const py = (p.y - fixture.y) * H
    const rad = (-fixture.rotation * Math.PI) / 180
    const lx = px * Math.cos(rad) - py * Math.sin(rad)
    const ly = px * Math.sin(rad) + py * Math.cos(rad)
    setFixtureResize({
      id: fixture.id,
      w: clamp((Math.abs(lx) * 2) / W, MIN_FIXTURE_SIZE, 1),
      h: clamp((Math.abs(ly) * 2) / H, MIN_FIXTURE_SIZE, 1),
    })
  }

  const onResizePointerUp = (e: ReactPointerEvent, fixture: Fixture) => {
    if (!fixtureResize) return
    e.stopPropagation()
    onFixtureChange?.(fixture.id, { w: fixtureResize.w, h: fixtureResize.h })
    setFixtureResize(null)
  }

  const resetView = () => setTransform({ scale: 1, tx: 0, ty: 0 })
  const zoomBy = (factor: number) =>
    setTransform((t) => {
      const newScale = clamp(t.scale * factor, MIN_SCALE, MAX_SCALE)
      const rect = svgRef.current?.getBoundingClientRect()
      const cx = rect ? rect.width / 2 + rect.left : 0
      const cy = rect ? rect.height / 2 + rect.top : 0
      const ratio = newScale / t.scale
      return {
        scale: newScale,
        tx: cx - ratio * (cx - t.tx),
        ty: cy - ratio * (cy - t.ty),
      }
    })

  // Grid lines every ~10% of the map.
  const gridLines = Array.from({ length: 9 }, (_, i) => (i + 1) / 10)

  // Room outline: polygon when a custom/template shape is set, else rectangle.
  const polyPoints =
    room.shape?.kind === 'poly' && room.shape.points.length >= 3
      ? room.shape.points
      : null
  const polySvg = polyPoints ? pointsToSvg(polyPoints, W, H) : ''
  const clipId = `room-clip-${room.id}`

  const renderFixture = (fixture: Fixture) => {
    const spec = fixtureSpec(fixture.kind)
    const liveDrag = fixtureDrag?.id === fixture.id ? fixtureDrag : null
    const liveResize = fixtureResize?.id === fixture.id ? fixtureResize : null
    const cx = (liveDrag?.x ?? fixture.x) * W
    const cy = (liveDrag?.y ?? fixture.y) * H
    const fw = (liveResize?.w ?? fixture.w) * W
    const fh = (liveResize?.h ?? fixture.h) * H
    const selected = decorating && selectedFixtureId === fixture.id
    const emojiSize = clamp(Math.min(fw, fh) * 0.62, 18, 120)
    const handleR = clamp(Math.min(W, H) * 0.028, 14, 40)

    return (
      <g key={fixture.id} transform={`translate(${cx}, ${cy})`}>
        <g
          transform={`rotate(${fixture.rotation})`}
          style={{
            cursor: decorating ? 'move' : 'default',
            pointerEvents: decorating ? 'auto' : 'none',
          }}
          onPointerDown={(e) => onFixturePointerDown(e, fixture)}
          onPointerMove={onFixturePointerMove}
          onPointerUp={(e) => onFixturePointerUp(e, fixture)}
        >
          <rect
            x={-fw / 2}
            y={-fh / 2}
            width={fw}
            height={fh}
            rx={Math.min(fw, fh) * 0.18}
            fill={spec.color}
            fillOpacity={selected ? 0.45 : 0.28}
            stroke={selected ? '#4f46e5' : spec.color}
            strokeWidth={selected ? 5 : 2.5}
            strokeDasharray={selected ? '14 8' : undefined}
          />
          {/* Counter-rotate so the emoji stays upright. */}
          <g transform={`rotate(${-fixture.rotation})`}>
            <text
              textAnchor="middle"
              dominantBaseline="central"
              fontSize={emojiSize}
              style={{ userSelect: 'none' }}
            >
              {spec.emoji}
            </text>
          </g>
        </g>

        {selected && (
          <g transform={`rotate(${fixture.rotation})`}>
            <circle
              cx={fw / 2}
              cy={fh / 2}
              r={handleR}
              fill="#ffffff"
              stroke="#4f46e5"
              strokeWidth={3.5}
              style={{ cursor: 'nwse-resize' }}
              onPointerDown={(e) => onResizePointerDown(e, fixture)}
              onPointerMove={(e) => onResizePointerMove(e, fixture)}
              onPointerUp={(e) => onResizePointerUp(e, fixture)}
            />
            <path
              d={`M ${fw / 2 - handleR * 0.4} ${fh / 2 + handleR * 0.4} L ${fw / 2 + handleR * 0.4} ${fh / 2 - handleR * 0.4}`}
              stroke="#4f46e5"
              strokeWidth={3}
              strokeLinecap="round"
              style={{ pointerEvents: 'none' }}
            />
          </g>
        )}
      </g>
    )
  }

  return (
    <div className="relative">
      <div
        ref={containerRef}
        className={cn(
          'relative overflow-hidden rounded-2xl border border-border bg-canvas',
          placingBoxId && 'ring-2 ring-brand-400',
          decorating && 'ring-2 ring-amber-400',
        )}
        style={{ touchAction: 'none', aspectRatio: W / H }}
        onPointerDown={onViewportPointerDown}
        onPointerMove={onViewportPointerMove}
        onPointerUp={onViewportPointerUp}
        onPointerCancel={onViewportPointerUp}
      >
        <div
          className="absolute inset-0 origin-top-left"
          style={{
            transform: `translate(${transform.tx}px, ${transform.ty}px) scale(${transform.scale})`,
          }}
        >
          <svg
            ref={svgRef}
            viewBox={`0 0 ${W} ${H}`}
            className="h-full w-full"
            preserveAspectRatio="none"
          >
            {polyPoints ? (
              <>
                <defs>
                  <clipPath id={clipId}>
                    <polygon points={polySvg} />
                  </clipPath>
                </defs>
                <rect x={0} y={0} width={W} height={H} fill="#eef1f5" />
                <polygon points={polySvg} fill="#ffffff" />
                <g clipPath={`url(#${clipId})`}>
                  {gridLines.map((g) => (
                    <line
                      key={`v${g}`}
                      x1={g * W}
                      y1={0}
                      x2={g * W}
                      y2={H}
                      stroke="#e2e8f0"
                      strokeWidth={1.5}
                    />
                  ))}
                  {gridLines.map((g) => (
                    <line
                      key={`h${g}`}
                      x1={0}
                      y1={g * H}
                      x2={W}
                      y2={g * H}
                      stroke="#e2e8f0"
                      strokeWidth={1.5}
                    />
                  ))}
                </g>
                <polygon
                  points={polySvg}
                  fill="none"
                  stroke={room.color}
                  strokeWidth={4}
                  strokeLinejoin="round"
                />
              </>
            ) : (
              <>
                <rect x={0} y={0} width={W} height={H} fill="#ffffff" />
                {gridLines.map((g) => (
                  <line
                    key={`v${g}`}
                    x1={g * W}
                    y1={0}
                    x2={g * W}
                    y2={H}
                    stroke="#e2e8f0"
                    strokeWidth={1.5}
                  />
                ))}
                {gridLines.map((g) => (
                  <line
                    key={`h${g}`}
                    x1={0}
                    y1={g * H}
                    x2={W}
                    y2={g * H}
                    stroke="#e2e8f0"
                    strokeWidth={1.5}
                  />
                ))}
                <rect
                  x={1}
                  y={1}
                  width={W - 2}
                  height={H - 2}
                  fill="none"
                  stroke={room.color}
                  strokeWidth={4}
                  rx={12}
                />
              </>
            )}

            {/* Stationary fixtures (furniture layer) */}
            {fixtures.map(renderFixture)}

            {/* Container markers */}
            <g
              style={
                decorating
                  ? { opacity: 0.35, pointerEvents: 'none' }
                  : undefined
              }
            >
              {placed.map((box) => {
                const live = dragging?.id === box.id ? dragging : null
                const nx = (live?.x ?? box.x!) * W
                const ny = (live?.y ?? box.y!) * H
                const r = Math.min(W, H) * 0.045
                const highlighted = box.id === highlightBoxId
                return (
                  <g
                    key={box.id}
                    transform={`translate(${nx}, ${ny})`}
                    style={{ cursor: 'pointer' }}
                    onPointerDown={(e) => onMarkerPointerDown(e, box)}
                    onPointerMove={onMarkerPointerMove}
                    onPointerUp={(e) => onMarkerPointerUp(e, box)}
                  >
                    {highlighted && (
                      <circle r={r} fill="none" stroke={box.color} strokeWidth={r * 0.3}>
                        <animate
                          attributeName="r"
                          values={`${r};${r * 2.6}`}
                          dur="1.4s"
                          repeatCount="indefinite"
                        />
                        <animate
                          attributeName="opacity"
                          values="0.85;0"
                          dur="1.4s"
                          repeatCount="indefinite"
                        />
                      </circle>
                    )}
                    <circle
                      r={r}
                      fill={box.color}
                      stroke="#ffffff"
                      strokeWidth={highlighted ? r * 0.3 : r * 0.18}
                    />
                    <text
                      textAnchor="middle"
                      dominantBaseline="central"
                      fontSize={r * 0.8}
                      fontWeight={700}
                      fill="#ffffff"
                    >
                      {box.label.charAt(0).toUpperCase()}
                    </text>
                  </g>
                )
              })}
            </g>
          </svg>
        </div>

        {/* Zoom controls */}
        <div className="absolute bottom-3 right-3 flex flex-col gap-1.5">
          <ZoomButton label="Zoom in" onClick={() => zoomBy(1.3)}>
            +
          </ZoomButton>
          <ZoomButton label="Zoom out" onClick={() => zoomBy(1 / 1.3)}>
            −
          </ZoomButton>
          <ZoomButton label="Reset view" onClick={resetView}>
            <span className="text-xs">⤢</span>
          </ZoomButton>
        </div>
      </div>
    </div>
  )
}

function ZoomButton({
  label,
  onClick,
  children,
}: {
  label: string
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-white/90 text-lg font-semibold text-slate-700 shadow-sm backdrop-blur active:bg-slate-100"
    >
      {children}
    </button>
  )
}
