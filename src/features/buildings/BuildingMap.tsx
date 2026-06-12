import { useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import type { Box, Building, Fixture, Rect, Room } from '@/types'
import { fixtureSpec } from '@/features/mapping/fixtureCatalog'

interface BuildingMapProps {
  building: Building
  rooms: Room[]
  boxes: Box[]
  /** Room fixtures rendered as mini furniture inside each placed room. */
  fixtures?: Fixture[]
  onMoveRoom: (roomId: string, rect: Rect) => void
  onTapRoom: (roomId: string) => void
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
  startRect: Rect
  moved: boolean
}

/**
 * Building-wide floor plan: rooms are draggable/resizable zones and every
 * placed box is overlaid as a dot at its real position within its room.
 */
export function BuildingMap({
  building,
  rooms,
  boxes,
  fixtures = [],
  onMoveRoom,
  onTapRoom,
  onTapBox,
}: BuildingMapProps) {
  const svgRef = useRef<SVGSVGElement>(null)
  const drag = useRef<DragState | null>(null)
  const [live, setLive] = useState<{ roomId: string; rect: Rect } | null>(null)

  const W = building.mapWidth
  const H = building.mapHeight

  const placed = rooms.filter((r) => r.buildingRect)
  const rectFor = (room: Room): Rect =>
    live?.roomId === room.id ? live.rect : room.buildingRect!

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
    return { x: (clientX - r.left) / r.width, y: (clientY - r.top) / r.height }
  }

  const begin = (
    e: ReactPointerEvent,
    room: Room,
    mode: 'move' | 'resize',
  ) => {
    e.stopPropagation()
    ;(e.target as Element).setPointerCapture?.(e.pointerId)
    const p = toNorm(e.clientX, e.clientY)
    drag.current = {
      roomId: room.id,
      mode,
      startX: p.x,
      startY: p.y,
      startRect: room.buildingRect!,
      moved: false,
    }
    setLive({ roomId: room.id, rect: room.buildingRect! })
  }

  const move = (e: ReactPointerEvent) => {
    const d = drag.current
    if (!d) return
    const p = toNorm(e.clientX, e.clientY)
    const dx = p.x - d.startX
    const dy = p.y - d.startY
    if (Math.abs(dx) > 0.005 || Math.abs(dy) > 0.005) d.moved = true

    let rect: Rect
    if (d.mode === 'move') {
      rect = {
        x: clamp(d.startRect.x + dx, 0, 1 - d.startRect.w),
        y: clamp(d.startRect.y + dy, 0, 1 - d.startRect.h),
        w: d.startRect.w,
        h: d.startRect.h,
      }
    } else {
      rect = {
        x: d.startRect.x,
        y: d.startRect.y,
        w: clamp(d.startRect.w + dx, MIN_W, 1 - d.startRect.x),
        h: clamp(d.startRect.h + dy, MIN_H, 1 - d.startRect.y),
      }
    }
    setLive({ roomId: d.roomId, rect })
  }

  const end = (e: ReactPointerEvent) => {
    const d = drag.current
    if (!d) return
    e.stopPropagation()
    if (d.moved && live) {
      onMoveRoom(d.roomId, live.rect)
    } else if (!d.moved && d.mode === 'move') {
      onTapRoom(d.roomId)
    }
    drag.current = null
    setLive(null)
  }

  const boxDots = boxes.filter((b) => {
    if (b.x == null || b.y == null || !b.roomId) return false
    return placed.some((r) => r.id === b.roomId)
  })

  const grid = Math.max(W, H) / 18
  const dotR = Math.min(W, H) * 0.017

  return (
    <div
      className="overflow-hidden rounded-2xl border border-border bg-white shadow-sm"
      style={{ aspectRatio: W / H, touchAction: 'none' }}
    >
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
              {/* Light plate over the lawn so labels and contents stay readable. */}
              <stop offset="0%" stopColor="#ffffff" stopOpacity={0.93} />
              <stop offset="100%" stopColor={room.color} stopOpacity={0.38} />
            </linearGradient>
          ))}
          <pattern id="mae-lawn" width={W / 18} height={W / 18} patternUnits="userSpaceOnUse">
            <path
              d={`M ${W / 72} ${W / 24} q ${W / 240} -${W / 70} 0 -${W / 52}`}
              stroke="#6db657"
              strokeWidth={W * 0.0016}
              fill="none"
              strokeLinecap="round"
            />
            <path
              d={`M ${W / 26} ${W / 36} q ${W / 240} -${W / 80} 0 -${W / 60}`}
              stroke="#74bf5e"
              strokeWidth={W * 0.0016}
              fill="none"
              strokeLinecap="round"
            />
            <circle cx={W / 22} cy={W / 20} r={W * 0.0014} fill="#a3dd8b" />
          </pattern>
          <radialGradient id="mae-lawn-glow" cx="50%" cy="44%" r="78%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.2" />
            <stop offset="55%" stopColor="#ffffff" stopOpacity="0" />
            <stop offset="100%" stopColor="#14532d" stopOpacity="0.26" />
          </radialGradient>
        </defs>

        {/* Lawn backdrop — the building plan is the world island from above. */}
        <rect x={0} y={0} width={W} height={H} fill="#85ca6b" />
        <rect x={0} y={0} width={W} height={H} fill="url(#mae-lawn)" />
        <rect x={0} y={0} width={W} height={H} fill="url(#mae-lawn-glow)" />

        {/* Room outlines */}
        {placed.map((room) => {
          const r = rectFor(room)
          const x = r.x * W
          const y = r.y * H
          const w = r.w * W
          const h = r.h * H
          const isPoly = room.shape?.kind === 'poly'
          const fill = `url(#mae-room-${room.id})`
          const common = {
            fill,
            stroke: room.color,
            strokeWidth: 4.5,
            filter: 'url(#mae-room-shadow)',
            style: { cursor: 'move' } as const,
            onPointerDown: (e: ReactPointerEvent) => begin(e, room, 'move'),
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

        {/* Mini fixtures: furniture silhouettes that make rooms read like
            the real thing at a glance. Decorative only. */}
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

        {/* Box dots */}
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
              style={{ cursor: 'pointer' }}
              onPointerUp={(e) => {
                e.stopPropagation()
                onTapBox(box.id)
              }}
            />
          )
        })}

        {/* Labels (above dots so they stay legible) */}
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
            </text>
          )
        })}

        {/* Resize handles (on top) */}
        {placed.map((room) => {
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
  )
}
