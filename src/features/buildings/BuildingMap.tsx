import { useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import type { Box, Building, Fixture, Rect, Room, Structure } from '@/types'
import { fixtureSpec } from '@/features/mapping/fixtureCatalog'
import { useViewportPanZoom } from '@/hooks/useViewportPanZoom'
import { buildingShapePoints, structureOutlineCanvas } from './outline'

export type BuildingMapMode = 'move' | 'pan' | 'link'

interface BuildingMapProps {
  building: Building
  /** AR-scanned footprints at this location (falls back to legacy building shape). */
  structures?: Structure[]
  rooms: Room[]
  boxes: Box[]
  /** Room fixtures rendered as mini furniture inside each placed room. */
  fixtures?: Fixture[]
  mode?: BuildingMapMode
  linkSelection?: string[]
  onMoveRoom: (roomId: string, rect: Rect) => void
  onMoveRooms?: (updates: { roomId: string; rect: Rect }[]) => void
  onTapRoom: (roomId: string) => void
  onTapRoomLink?: (roomId: string) => void
  onTapBox: (boxId: string) => void
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const MIN_W = 0.1
const MIN_H = 0.09

interface DragState {
  roomId: string
  mode: 'move' | 'resize'
  startX: number
  startY: number
  /** Snapshot of every room rect in the dragged set at pointer-down. */
  startRects: Map<string, Rect>
  moved: boolean
}

/**
 * Building-wide floor plan: rooms are draggable/resizable zones and every
 * placed box is overlaid as a dot at its real position within its room.
 */
export function BuildingMap({
  building,
  structures = [],
  rooms,
  boxes,
  fixtures = [],
  mode = 'move',
  linkSelection = [],
  onMoveRoom,
  onMoveRooms,
  onTapRoom,
  onTapRoomLink,
  onTapBox,
}: BuildingMapProps) {
  const svgRef = useRef<SVGSVGElement>(null)
  const drag = useRef<DragState | null>(null)
  const [liveRects, setLiveRects] = useState<Map<string, Rect> | null>(null)
  const panMode = mode === 'pan'
  const linkMode = mode === 'link'
  const roomsInteractive = !panMode && !linkMode
  const { transform, innerStyle, handlers, zoomIn, zoomOut, reset } = useViewportPanZoom({
    panEnabled: panMode,
  })

  const W = building.mapWidth
  const H = building.mapHeight

  const placed = rooms.filter((r) => r.buildingRect)
  const rectFor = (room: Room): Rect =>
    liveRects?.get(room.id) ?? room.buildingRect!

  const groupPeers = (room: Room): Room[] => {
    if (!room.buildingGroupId) return [room]
    return placed.filter((r) => r.buildingGroupId === room.buildingGroupId)
  }

  /** Normalised (0-1) outline of the room within its own placement rect. */
  const outlineOf = (room: Room): { x: number; y: number }[] =>
    room.shape?.kind === 'poly'
      ? room.shape.points
      : [
          { x: 0, y: 0 },
          { x: 1, y: 0 },
          { x: 1, y: 1 },
          { x: 0, y: 1 },
        ]

  /** Project a room's outline into building-canvas pixel coordinates. */
  const outlineSvg = (room: Room, rect: Rect): string =>
    outlineOf(room)
      .map(
        (p) =>
          `${(rect.x + p.x * rect.w) * W},${(rect.y + p.y * rect.h) * H}`,
      )
      .join(' ')

  const toNorm = (clientX: number, clientY: number) => {
    const r = svgRef.current!.getBoundingClientRect()
    const sx = (clientX - r.left) / r.width
    const sy = (clientY - r.top) / r.height
    const { scale, tx, ty } = transform
    return {
      x: (sx * r.width - tx) / (scale * r.width),
      y: (sy * r.height - ty) / (scale * r.height),
    }
  }

  const begin = (
    e: ReactPointerEvent,
    room: Room,
    dragMode: 'move' | 'resize',
  ) => {
    if (!roomsInteractive) return
    e.stopPropagation()
    ;(e.target as Element).setPointerCapture?.(e.pointerId)
    const p = toNorm(e.clientX, e.clientY)
    const peers = dragMode === 'move' ? groupPeers(room) : [room]
    const startRects = new Map<string, Rect>()
    for (const peer of peers) {
      startRects.set(peer.id, peer.buildingRect!)
    }
    drag.current = {
      roomId: room.id,
      mode: dragMode,
      startX: p.x,
      startY: p.y,
      startRects,
      moved: false,
    }
    setLiveRects(new Map(startRects))
  }

  const move = (e: ReactPointerEvent) => {
    const d = drag.current
    if (!d) return
    const p = toNorm(e.clientX, e.clientY)
    const dx = p.x - d.startX
    const dy = p.y - d.startY
    if (Math.abs(dx) > 0.005 || Math.abs(dy) > 0.005) d.moved = true

    const start = d.startRects.get(d.roomId)!
    const next = new Map<string, Rect>()

    if (d.mode === 'move') {
      const nx = clamp(start.x + dx, 0, 1 - start.w)
      const ny = clamp(start.y + dy, 0, 1 - start.h)
      const adx = nx - start.x
      const ady = ny - start.y
      for (const [id, sr] of d.startRects) {
        next.set(id, {
          x: clamp(sr.x + adx, 0, 1 - sr.w),
          y: clamp(sr.y + ady, 0, 1 - sr.h),
          w: sr.w,
          h: sr.h,
        })
      }
    } else {
      next.set(d.roomId, {
        x: start.x,
        y: start.y,
        w: clamp(start.w + dx, MIN_W, 1 - start.x),
        h: clamp(start.h + dy, MIN_H, 1 - start.y),
      })
    }
    setLiveRects(next)
  }

  const end = (e: ReactPointerEvent) => {
    const d = drag.current
    if (!d) return
    e.stopPropagation()
    if (d.moved && liveRects) {
      const updates = [...liveRects.entries()].map(([roomId, rect]) => ({ roomId, rect }))
      if (updates.length === 1) {
        onMoveRoom(updates[0]!.roomId, updates[0]!.rect)
      } else if (onMoveRooms) {
        onMoveRooms(updates)
      } else {
        for (const u of updates) onMoveRoom(u.roomId, u.rect)
      }
    } else if (!d.moved && d.mode === 'move') {
      if (linkMode && onTapRoomLink) onTapRoomLink(d.roomId)
      else onTapRoom(d.roomId)
    }
    drag.current = null
    setLiveRects(null)
  }

  const handleLinkTap = (roomId: string) => {
    if (linkMode && onTapRoomLink) onTapRoomLink(roomId)
    else onTapRoom(roomId)
  }

  const boxDots = boxes.filter((b) => {
    if (b.x == null || b.y == null || !b.roomId) return false
    return placed.some((r) => r.id === b.roomId)
  })

  const grid = Math.max(W, H) / 18
  const dotR = Math.min(W, H) * 0.017
  const linkSet = new Set(linkSelection)

  return (
    <div className="relative overflow-hidden rounded-2xl border border-border bg-white shadow-sm">
      <div
        className="overflow-hidden"
        style={{ aspectRatio: W / H, touchAction: 'none' }}
        {...handlers}
      >
        <div className="h-full w-full origin-top-left" style={innerStyle}>
          <svg
            ref={svgRef}
            viewBox={`0 0 ${W} ${H}`}
            className="h-full w-full"
            preserveAspectRatio="none"
            onPointerMove={move}
            onPointerUp={end}
            onPointerCancel={end}
          >
            <defs>
              <pattern
                id="mae-grid"
                width={grid}
                height={grid}
                patternUnits="userSpaceOnUse"
              >
                <path
                  d={`M ${grid} 0 L 0 0 0 ${grid}`}
                  fill="none"
                  stroke="#e8edf4"
                  strokeWidth={1.75}
                />
              </pattern>
              <filter id="mae-room-shadow" x="-15%" y="-15%" width="130%" height="135%">
                <feDropShadow
                  dx="0"
                  dy={H * 0.006}
                  stdDeviation={H * 0.008}
                  floodColor="#0f172a"
                  floodOpacity="0.16"
                />
              </filter>
              <filter id="mae-dot-shadow" x="-60%" y="-60%" width="220%" height="220%">
                <feDropShadow
                  dx="0"
                  dy={dotR * 0.25}
                  stdDeviation={dotR * 0.3}
                  floodColor="#0f172a"
                  floodOpacity="0.28"
                />
              </filter>
              {placed.map((room) => (
                <linearGradient
                  key={room.id}
                  id={`mae-room-${room.id}`}
                  x1="0"
                  y1="0"
                  x2="0"
                  y2="1"
                >
                  <stop offset="0%" stopColor="#ffffff" stopOpacity={0.93} />
                  <stop offset="100%" stopColor={room.color} stopOpacity={0.38} />
                </linearGradient>
              ))}
              <pattern id="mae-lawn" width={W / 18} height={W / 18} patternUnits="userSpaceOnUse">
                <path
                  d={`M ${W / 72} ${W / 24} l ${W / 120} ${W / 80}`}
                  stroke="#22d3ee"
                  strokeWidth={W * 0.0012}
                  fill="none"
                  strokeLinecap="round"
                  opacity="0.4"
                />
                <circle cx={W / 22} cy={W / 20} r={W * 0.0012} fill="#6366f1" opacity="0.5" />
              </pattern>
              <radialGradient id="mae-lawn-glow" cx="50%" cy="44%" r="78%">
                <stop offset="0%" stopColor="#6366f1" stopOpacity="0.15" />
                <stop offset="55%" stopColor="#ffffff" stopOpacity="0" />
                <stop offset="100%" stopColor="#020617" stopOpacity="0.35" />
              </radialGradient>
            </defs>

            <rect x={0} y={0} width={W} height={H} fill="#0f172a" />
            <rect x={0} y={0} width={W} height={H} fill="url(#mae-lawn)" />
            <rect x={0} y={0} width={W} height={H} fill="url(#mae-lawn-glow)" />

            {structures.length > 0 ? (
              structures.map((s) => (
                <polygon
                  key={s.id}
                  points={structureOutlineCanvas(s, building)
                    .map((p) => `${p.x},${p.y}`)
                    .join(' ')}
                  fill="none"
                  stroke={s.isMain ? building.color : `${building.color}99`}
                  strokeWidth={Math.max(W, H) * (s.isMain ? 0.007 : 0.005)}
                  strokeDasharray={s.isMain ? undefined : `${Math.max(W, H) * 0.012}`}
                  strokeLinejoin="round"
                  opacity={0.9}
                />
              ))
            ) : (
              <polygon
                points={buildingShapePoints(building)
                  .map((p) => `${p.x * W},${p.y * H}`)
                  .join(' ')}
                fill="none"
                stroke={building.color}
                strokeWidth={Math.max(W, H) * 0.007}
                strokeLinejoin="round"
                opacity={0.9}
              />
            )}

            {placed.map((room) => {
              const r = rectFor(room)
              const x = r.x * W
              const y = r.y * H
              const w = r.w * W
              const h = r.h * H
              const isPoly = room.shape?.kind === 'poly'
              const linked = linkSet.has(room.id)
              const grouped = !!room.buildingGroupId
              const fill = `url(#mae-room-${room.id})`
              const strokeW = linked ? 7 : grouped ? 6 : 4.5
              const stroke = linked ? '#6366f1' : room.color
              const common = {
                fill,
                stroke,
                strokeWidth: strokeW,
                filter: 'url(#mae-room-shadow)',
                style: {
                  cursor: linkMode ? 'pointer' : roomsInteractive ? 'move' : 'default',
                  pointerEvents: roomsInteractive || linkMode ? ('auto' as const) : ('none' as const),
                },
                onPointerDown: linkMode
                  ? (e: ReactPointerEvent) => {
                      e.stopPropagation()
                    }
                  : (e: ReactPointerEvent) => begin(e, room, 'move'),
                onPointerUp: linkMode
                  ? (e: ReactPointerEvent) => {
                      e.stopPropagation()
                      handleLinkTap(room.id)
                    }
                  : undefined,
              }
              return isPoly ? (
                <polygon
                  key={room.id}
                  points={outlineSvg(room, r)}
                  strokeLinejoin="round"
                  {...common}
                />
              ) : (
                <rect
                  key={room.id}
                  x={x}
                  y={y}
                  width={w}
                  height={h}
                  rx={Math.min(w, h) * 0.06}
                  {...common}
                />
              )
            })}

            {fixtures.map((fixture) => {
              const room = placed.find((r) => r.id === fixture.roomId)
              if (!room) return null
              const rect = rectFor(room)
              const cx = (rect.x + fixture.x * rect.w) * W
              const cy = (rect.y + fixture.y * rect.h) * H
              const fw = fixture.w * rect.w * W
              const fh = fixture.h * rect.h * H
              if (fw < 4 || fh < 4) return null
              const spec = fixtureSpec(fixture.kind)
              const emojiSize = Math.min(fw, fh) * 0.7
              return (
                <g
                  key={fixture.id}
                  transform={`translate(${cx}, ${cy}) rotate(${fixture.rotation})`}
                  style={{ pointerEvents: 'none' }}
                >
                  <rect
                    x={-fw / 2}
                    y={-fh / 2}
                    width={fw}
                    height={fh}
                    rx={Math.min(fw, fh) * 0.18}
                    fill={spec.color}
                    fillOpacity={0.3}
                    stroke={spec.color}
                    strokeWidth={1.5}
                  />
                  {emojiSize >= 11 && (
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
                  )}
                </g>
              )
            })}

            {boxDots.map((box) => {
              const room = placed.find((r) => r.id === box.roomId)!
              const rect = rectFor(room)
              const cx = (rect.x + box.x! * rect.w) * W
              const cy = (rect.y + box.y! * rect.h) * H
              return (
                <circle
                  key={box.id}
                  cx={cx}
                  cy={cy}
                  r={dotR}
                  fill={box.color}
                  stroke="#ffffff"
                  strokeWidth={dotR * 0.4}
                  filter="url(#mae-dot-shadow)"
                  style={{ cursor: 'pointer', pointerEvents: panMode ? 'none' : 'auto' }}
                  onPointerUp={(e) => {
                    e.stopPropagation()
                    onTapBox(box.id)
                  }}
                />
              )
            })}

            {placed.map((room) => {
              const r = rectFor(room)
              const x = r.x * W
              const y = r.y * H
              const w = r.w * W
              const h = r.h * H
              const fontSize = Math.min(Math.max(Math.min(w, h) * 0.16, 22), 38)
              const pad = fontSize * 0.55
              return (
                <text
                  key={room.id}
                  x={x + pad}
                  y={y + pad + fontSize * 0.85}
                  fontSize={fontSize}
                  fontWeight={700}
                  fill={room.color}
                  stroke="#ffffff"
                  strokeWidth={fontSize * 0.22}
                  strokeLinejoin="round"
                  paintOrder="stroke"
                  style={{ pointerEvents: 'none', userSelect: 'none' }}
                >
                  {room.name}
                  {room.buildingGroupId ? ' 🧱' : ''}
                </text>
              )
            })}

            {roomsInteractive &&
              placed.map((room) => {
                const r = rectFor(room)
                const x = r.x * W
                const y = r.y * H
                const w = r.w * W
                const h = r.h * H
                const size = Math.min(Math.max(Math.min(w, h) * 0.14, 26), 46)
                const hx = x + w - size - 8
                const hy = y + h - size - 8
                return (
                  <g
                    key={room.id}
                    style={{ cursor: 'nwse-resize' }}
                    onPointerDown={(e) => begin(e, room, 'resize')}
                  >
                    <rect
                      x={hx}
                      y={hy}
                      width={size}
                      height={size}
                      rx={size * 0.28}
                      fill="#ffffff"
                      stroke={room.color}
                      strokeWidth={3}
                    />
                    <path
                      d={`M ${hx + size * 0.34} ${hy + size * 0.7} L ${hx + size * 0.7} ${hy + size * 0.34} M ${hx + size * 0.52} ${hy + size * 0.74} L ${hx + size * 0.74} ${hy + size * 0.52}`}
                      stroke={room.color}
                      strokeWidth={2.75}
                      strokeLinecap="round"
                      fill="none"
                    />
                  </g>
                )
              })}
          </svg>
        </div>
      </div>

      <div className="absolute right-2 top-2 flex flex-col gap-1">
        <button
          type="button"
          aria-label="Zoom in"
          onClick={zoomIn}
          className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/95 text-sm font-bold text-slate-700 shadow-md"
        >
          +
        </button>
        <button
          type="button"
          aria-label="Zoom out"
          onClick={zoomOut}
          className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/95 text-sm font-bold text-slate-700 shadow-md"
        >
          −
        </button>
        <button
          type="button"
          aria-label="Reset view"
          onClick={reset}
          className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/95 text-[10px] font-bold text-slate-600 shadow-md"
        >
          ⟲
        </button>
      </div>
    </div>
  )
}
