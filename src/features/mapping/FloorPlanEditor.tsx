import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import type { Box, Fixture, Item, Room, RoomAnchor } from '@/types'
import { cn } from '@/lib/cn'
import { containerEmoji } from '@/features/containers/containerTypes'
import { useWallet } from '@/features/game/wallet'
import { pointsToSvg } from './shapeTemplates'
import { fixtureSpec } from './fixtureCatalog'
import { floorStyle, type FloorStyleId } from './floorStyles'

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
  /** Items placed loose in the room — shown as small read-only markers. */
  looseItems?: Item[]
  /** Box currently awaiting placement; a tap on the map sets its position. */
  placingBoxId: string | null
  /** Box to emphasise with a pulse and auto-focus (locate flow). */
  highlightBoxId?: string | null
  /** Sandbox build mode: fixtures editable, container markers frozen. */
  decorating?: boolean
  selectedFixtureId?: string | null
  /** Object URL of the room's reference photo, shown as a build underlay. */
  referencePhotoUrl?: string | null
  showReference?: boolean
  /** Origin points (guided find) rendered as ⚓ pins. */
  anchors?: RoomAnchor[]
  /** When true, the next clean map tap places an origin point. */
  placingAnchor?: boolean
  onPlaceAnchor?: (x: number, y: number) => void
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
  looseItems = [],
  placingBoxId,
  highlightBoxId,
  decorating = false,
  selectedFixtureId,
  referencePhotoUrl,
  showReference = false,
  anchors = [],
  placingAnchor = false,
  onPlaceAnchor,
  onPlace,
  onMove,
  onMarkerTap,
  onFixtureSelect,
  onFixtureChange,
}: FloorPlanEditorProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const [transform, setTransform] = useState<Transform>({ scale: 1, tx: 0, ty: 0 })
  // Cosmetic: equipped marker style from the coin store.
  const markerStyle = useWallet().equipped.marker ?? 'marker-classic'

  // 3D-scan cutouts (Pro): rendered inside the marker tile instead of emoji.
  const modelIconUrls = useMemo(() => {
    const map = new Map<string, string>()
    for (const b of boxes) {
      if (b.modelIcon) map.set(b.id, URL.createObjectURL(b.modelIcon))
    }
    return map
  }, [boxes])
  useEffect(
    () => () => {
      for (const url of modelIconUrls.values()) URL.revokeObjectURL(url)
    },
    [modelIconUrls],
  )

  // Scanned-furniture cutouts: the real photo replaces the kind emoji.
  const fixtureIconUrls = useMemo(() => {
    const map = new Map<string, string>()
    for (const f of fixtures) {
      if (f.icon) map.set(f.id, URL.createObjectURL(f.icon))
    }
    return map
  }, [fixtures])
  useEffect(
    () => () => {
      for (const url of fixtureIconUrls.values()) URL.revokeObjectURL(url)
    },
    [fixtureIconUrls],
  )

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
  const floor = floorStyle(room.floorStyle as FloorStyleId | undefined)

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
        if (placingAnchor && onPlaceAnchor) {
          // A clean tap drops the pending origin point.
          const { x, y } = toNormalised(e.clientX, e.clientY)
          onPlaceAnchor(x, y)
        } else if (placingBoxId) {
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

  // Room outline: polygon when a custom/template shape is set, else rectangle.
  const polyPoints =
    room.shape?.kind === 'poly' && room.shape.points.length >= 3
      ? room.shape.points
      : null
  const polySvg = polyPoints ? pointsToSvg(polyPoints, W, H) : ''
  const clipId = `fp-clip-${room.id}`
  const floorPatternId = `fp-floor-${room.id}`
  const shadowId = `fp-shadow-${room.id}`
  const roomShadowId = `fp-room-shadow-${room.id}`
  const lawnPatternId = `fp-lawn-${room.id}`
  const lawnGlowId = `fp-lawn-glow-${room.id}`

  const unit = Math.min(W, H)
  const wallWidth = unit * 0.018
  const showUnderlay = Boolean(referencePhotoUrl && showReference && decorating)

  /** Floor texture tile, sized in canvas units. */
  const renderFloorPattern = () => {
    const t = unit / 9 // pattern tile size
    switch (floor.id) {
      case 'wood':
        return (
          <pattern id={floorPatternId} width={t * 2.4} height={t * 0.6} patternUnits="userSpaceOnUse">
            <rect width={t * 2.4} height={t * 0.6} fill={floor.base} />
            <line x1={0} y1={t * 0.6} x2={t * 2.4} y2={t * 0.6} stroke={floor.detail} strokeWidth={2.5} />
            <line x1={t * 1.2} y1={0} x2={t * 1.2} y2={t * 0.3} stroke={floor.detail} strokeWidth={2} />
          </pattern>
        )
      case 'tile':
        return (
          <pattern id={floorPatternId} width={t} height={t} patternUnits="userSpaceOnUse">
            <rect width={t} height={t} fill={floor.base} />
            <path d={`M ${t} 0 L 0 0 0 ${t}`} fill="none" stroke={floor.detail} strokeWidth={3} />
          </pattern>
        )
      case 'concrete':
        return (
          <pattern id={floorPatternId} width={t * 1.4} height={t * 1.4} patternUnits="userSpaceOnUse">
            <rect width={t * 1.4} height={t * 1.4} fill={floor.base} />
            <circle cx={t * 0.3} cy={t * 0.45} r={2.2} fill={floor.detail} />
            <circle cx={t * 0.95} cy={t * 1.05} r={1.8} fill={floor.detail} />
            <circle cx={t * 1.15} cy={t * 0.25} r={1.5} fill={floor.detail} />
          </pattern>
        )
      case 'carpet':
        return (
          <pattern id={floorPatternId} width={t * 0.5} height={t * 0.5} patternUnits="userSpaceOnUse">
            <rect width={t * 0.5} height={t * 0.5} fill={floor.base} />
            <circle cx={t * 0.125} cy={t * 0.125} r={1.6} fill={floor.detail} />
            <circle cx={t * 0.375} cy={t * 0.375} r={1.6} fill={floor.detail} />
          </pattern>
        )
      case 'grass':
        return (
          <pattern id={floorPatternId} width={t * 0.8} height={t * 0.8} patternUnits="userSpaceOnUse">
            <rect width={t * 0.8} height={t * 0.8} fill={floor.base} />
            <path d={`M ${t * 0.2} ${t * 0.6} q 3 -10 0 -16`} stroke={floor.detail} strokeWidth={2.2} fill="none" strokeLinecap="round" />
            <path d={`M ${t * 0.55} ${t * 0.35} q 3 -9 0 -14`} stroke={floor.detail} strokeWidth={2.2} fill="none" strokeLinecap="round" />
          </pattern>
        )
      default:
        // Plain: subtle grid like graph paper.
        return (
          <pattern id={floorPatternId} width={t} height={t} patternUnits="userSpaceOnUse">
            <rect width={t} height={t} fill={floor.base} />
            <path d={`M ${t} 0 L 0 0 0 ${t}`} fill="none" stroke={floor.detail} strokeWidth={1.5} />
          </pattern>
        )
    }
  }

  /** Floor + walls with depth: dark outer wall stroke, accent inner stroke. */
  const renderRoomShell = () => {
    if (polyPoints) {
      return (
        <>
          <rect x={-W} y={-H} width={W * 3} height={H * 3} fill={`url(#${lawnPatternId})`} />
          <rect x={-W} y={-H} width={W * 3} height={H * 3} fill={`url(#${lawnGlowId})`} />
          <g filter={`url(#${roomShadowId})`}>
            <polygon points={polySvg} fill={`url(#${floorPatternId})`} />
          </g>
          {showUnderlay && (
            <g clipPath={`url(#${clipId})`}>
              <image
                href={referencePhotoUrl!}
                x={0}
                y={0}
                width={W}
                height={H}
                preserveAspectRatio="xMidYMid slice"
                opacity={0.5}
              />
            </g>
          )}
          <polygon
            points={polySvg}
            fill="none"
            stroke="#334155"
            strokeWidth={wallWidth}
            strokeLinejoin="round"
          />
          <polygon
            points={polySvg}
            fill="none"
            stroke="#f8fafc"
            strokeWidth={wallWidth * 0.62}
            strokeLinejoin="round"
          />
          <polygon
            points={polySvg}
            fill="none"
            stroke={room.color}
            strokeWidth={wallWidth * 0.34}
            strokeLinejoin="round"
          />
        </>
      )
    }
    return (
      <>
        <rect x={-W} y={-H} width={W * 3} height={H * 3} fill={`url(#${lawnPatternId})`} />
        <rect x={-W} y={-H} width={W * 3} height={H * 3} fill={`url(#${lawnGlowId})`} />
        <g filter={`url(#${roomShadowId})`}>
          <rect x={0} y={0} width={W} height={H} fill={`url(#${floorPatternId})`} />
        </g>
        {showUnderlay && (
          <image
            href={referencePhotoUrl!}
            x={0}
            y={0}
            width={W}
            height={H}
            preserveAspectRatio="xMidYMid slice"
            opacity={0.5}
          />
        )}
        <rect
          x={wallWidth / 2}
          y={wallWidth / 2}
          width={W - wallWidth}
          height={H - wallWidth}
          fill="none"
          stroke="#334155"
          strokeWidth={wallWidth}
          rx={unit * 0.015}
        />
        <rect
          x={wallWidth / 2}
          y={wallWidth / 2}
          width={W - wallWidth}
          height={H - wallWidth}
          fill="none"
          stroke="#f8fafc"
          strokeWidth={wallWidth * 0.62}
          rx={unit * 0.015}
        />
        <rect
          x={wallWidth / 2}
          y={wallWidth / 2}
          width={W - wallWidth}
          height={H - wallWidth}
          fill="none"
          stroke={room.color}
          strokeWidth={wallWidth * 0.34}
          rx={unit * 0.015}
        />
      </>
    )
  }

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
    const handleR = clamp(unit * 0.028, 14, 40)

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
            fillOpacity={selected ? 0.55 : 0.4}
            stroke={selected ? '#4f46e5' : spec.color}
            strokeWidth={selected ? 5 : 2.5}
            strokeDasharray={selected ? '14 8' : undefined}
            filter={`url(#${shadowId})`}
          />
          {/* Counter-rotate so the emoji/cutout stays upright. */}
          <g transform={`rotate(${-fixture.rotation})`}>
            {fixtureIconUrls.has(fixture.id) ? (
              <image
                href={fixtureIconUrls.get(fixture.id)}
                x={-Math.min(fw, fh) * 0.46}
                y={-Math.min(fw, fh) * 0.46}
                width={Math.min(fw, fh) * 0.92}
                height={Math.min(fw, fh) * 0.92}
                preserveAspectRatio="xMidYMid meet"
                style={{
                  filter: `brightness(${fixture.model3dBright ?? 1}) contrast(${fixture.model3dContrast ?? 1})`,
                  pointerEvents: 'none',
                }}
              />
            ) : (
              <text
                textAnchor="middle"
                dominantBaseline="central"
                fontSize={emojiSize}
                style={{ userSelect: 'none' }}
              >
                {spec.emoji}
              </text>
            )}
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

  const renderMarker = (box: Box) => {
    const live = dragging?.id === box.id ? dragging : null
    const nx = (live?.x ?? box.x!) * W
    const ny = (live?.y ?? box.y!) * H
    const r = unit * 0.05
    const half = r * 1.1
    const highlighted = box.id === highlightBoxId
    const label =
      box.label.length > 12 ? `${box.label.slice(0, 11)}…` : box.label
    // Coin-store marker cosmetics restyle the tile ring.
    const ringStroke =
      markerStyle === 'marker-gold'
        ? '#fbbf24'
        : markerStyle === 'marker-neon'
          ? '#22d3ee'
          : markerStyle === 'marker-holo'
            ? `url(#fp-holo-${room.id})`
            : '#ffffff'
    const ringFilter =
      markerStyle === 'marker-neon'
        ? `url(#fp-neon-${room.id})`
        : `url(#${shadowId})`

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
        <rect
          x={-half}
          y={-half}
          width={half * 2}
          height={half * 2}
          rx={half * 0.34}
          fill={box.color}
          stroke={ringStroke}
          strokeWidth={highlighted ? r * 0.22 : r * (markerStyle === 'marker-classic' ? 0.14 : 0.18)}
          filter={ringFilter}
        />
        {modelIconUrls.has(box.id) ? (
          <image
            href={modelIconUrls.get(box.id)}
            x={-half * 0.86}
            y={-half * 0.86}
            width={half * 1.72}
            height={half * 1.72}
            preserveAspectRatio="xMidYMid meet"
            style={{ pointerEvents: 'none' }}
          />
        ) : (
          <text
            textAnchor="middle"
            dominantBaseline="central"
            fontSize={r * 1.18}
            style={{ userSelect: 'none' }}
          >
            {containerEmoji(box.containerType)}
          </text>
        )}
        <text
          y={half + r * 0.62}
          textAnchor="middle"
          fontSize={r * 0.56}
          fontWeight={700}
          fill="#334155"
          stroke="#ffffff"
          strokeWidth={r * 0.16}
          paintOrder="stroke"
          style={{ userSelect: 'none', pointerEvents: 'none' }}
        >
          {label}
        </text>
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
          placingAnchor && 'ring-2 ring-sky-400',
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
            <defs>
              {renderFloorPattern()}
              {/* Manticore World lawn around the room (matches the 3D island). */}
              <pattern
                id={lawnPatternId}
                width={unit / 7}
                height={unit / 7}
                patternUnits="userSpaceOnUse"
              >
                <rect width={unit / 7} height={unit / 7} fill="#85ca6b" />
                <path
                  d={`M ${unit / 28} ${unit / 9} q ${unit / 90} -${unit / 26} 0 -${unit / 20}`}
                  stroke="#6db657"
                  strokeWidth={unit * 0.004}
                  fill="none"
                  strokeLinecap="round"
                />
                <path
                  d={`M ${unit / 9.5} ${unit / 14} q ${unit / 90} -${unit / 30} 0 -${unit / 22}`}
                  stroke="#74bf5e"
                  strokeWidth={unit * 0.004}
                  fill="none"
                  strokeLinecap="round"
                />
                <circle cx={unit / 8.4} cy={unit / 7.6} r={unit * 0.0035} fill="#a3dd8b" />
              </pattern>
              <radialGradient id={lawnGlowId} cx="50%" cy="46%" r="75%">
                <stop offset="0%" stopColor="#ffffff" stopOpacity="0.22" />
                <stop offset="55%" stopColor="#ffffff" stopOpacity="0" />
                <stop offset="100%" stopColor="#14532d" stopOpacity="0.28" />
              </radialGradient>
              {polyPoints && (
                <clipPath id={clipId}>
                  <polygon points={polySvg} />
                </clipPath>
              )}
              <filter id={shadowId} x="-40%" y="-40%" width="180%" height="180%">
                <feDropShadow
                  dx="0"
                  dy={unit * 0.006}
                  stdDeviation={unit * 0.007}
                  floodColor="#0f172a"
                  floodOpacity="0.3"
                />
              </filter>
              <filter id={roomShadowId} x="-10%" y="-10%" width="120%" height="120%">
                <feDropShadow
                  dx="0"
                  dy={unit * 0.004}
                  stdDeviation={unit * 0.006}
                  floodColor="#0f172a"
                  floodOpacity="0.12"
                />
              </filter>
              {/* Coin-store marker cosmetics */}
              {markerStyle === 'marker-neon' && (
                <filter id={`fp-neon-${room.id}`} x="-60%" y="-60%" width="220%" height="220%">
                  <feDropShadow
                    dx="0"
                    dy="0"
                    stdDeviation={unit * 0.012}
                    floodColor="#22d3ee"
                    floodOpacity="0.85"
                  />
                </filter>
              )}
              {markerStyle === 'marker-holo' && (
                <linearGradient id={`fp-holo-${room.id}`} x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#f0abfc" />
                  <stop offset="50%" stopColor="#22d3ee" />
                  <stop offset="100%" stopColor="#a78bfa" />
                </linearGradient>
              )}
            </defs>

            {renderRoomShell()}

            {/* Stationary fixtures (furniture layer) */}
            {fixtures.map(renderFixture)}

            {/* Loose items placed out in the room (read-only markers) */}
            {looseItems.map((it) => {
              if (it.posX == null || it.posY == null) return null
              const r = unit * 0.022
              return (
                <g
                  key={it.id}
                  transform={`translate(${it.posX * W}, ${it.posY * H})`}
                  style={{ pointerEvents: 'none' }}
                  opacity={it.surface === 'under' ? 0.55 : 1}
                >
                  <circle r={r} fill="#ffffff" stroke="#f59e0b" strokeWidth={r * 0.22} />
                  <text
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize={r * 1.15}
                    style={{ userSelect: 'none' }}
                  >
                    🧺
                  </text>
                  <text
                    y={r * 1.85}
                    textAnchor="middle"
                    fontSize={r * 0.8}
                    fontWeight={700}
                    fill="#92400e"
                    stroke="#ffffff"
                    strokeWidth={r * 0.2}
                    paintOrder="stroke"
                    style={{ userSelect: 'none' }}
                  >
                    {it.name.slice(0, 12)}
                  </text>
                </g>
              )
            })}

            {/* Origin points (guided-find anchors) */}
            {anchors.map((a) => {
              const r = unit * 0.032
              return (
                <g
                  key={a.id}
                  transform={`translate(${a.x * W}, ${a.y * H})`}
                  style={{ pointerEvents: 'none' }}
                >
                  <circle r={r} fill="#0ea5e9" stroke="#ffffff" strokeWidth={r * 0.25} filter={`url(#${shadowId})`} />
                  <text
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize={r * 1.2}
                    style={{ userSelect: 'none' }}
                  >
                    ⚓
                  </text>
                  <text
                    y={r * 1.9}
                    textAnchor="middle"
                    fontSize={r * 0.85}
                    fontWeight={700}
                    fill="#0369a1"
                    stroke="#ffffff"
                    strokeWidth={r * 0.22}
                    paintOrder="stroke"
                    style={{ userSelect: 'none' }}
                  >
                    {a.label}
                  </text>
                </g>
              )
            })}

            {/* Container markers */}
            <g
              style={
                decorating
                  ? { opacity: 0.35, pointerEvents: 'none' }
                  : undefined
              }
            >
              {placed.map(renderMarker)}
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
