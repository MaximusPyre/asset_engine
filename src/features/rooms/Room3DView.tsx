import { useEffect, useMemo } from 'react'
import type { Box, Fixture, Point, Room } from '@/types'
import { fixtureSpec } from '@/features/mapping/fixtureCatalog'
import { floorStyle, type FloorStyleId } from '@/features/mapping/floorStyles'
import { containerEmoji } from '@/features/containers/containerTypes'
import { containerFootprint, containerWorldSpan } from '@/features/containers/containerFootprint'
import { ROOM_WALL_HEIGHT_RATIO } from '@/features/mapping/roomMapScale'

/**
 * Pro 3D room map: an isometric extrusion of the floor plan. Walls rise from
 * the room outline (rear walls solid, front walls glass), fixtures become
 * shaded boxes with their emoji on top, and placed containers stand as cubes.
 * Pure SVG — no WebGL, works everywhere, prints beautifully.
 */

interface Room3DViewProps {
  room: Room
  fixtures: Fixture[]
  boxes: Box[]
  onMarkerTap?: (boxId: string) => void
}

const ISO_COS = Math.cos(Math.PI / 6)
const ISO_SIN = Math.sin(Math.PI / 6)

/** Relative heights (fraction of wall height) per fixture kind. */
const KIND_HEIGHT: Record<string, number> = {
  bed: 0.28, sofa: 0.36, armchair: 0.36, desk: 0.34, table: 0.34,
  dresser: 0.42, wardrobe: 0.88, bookshelf: 0.8, tv: 0.5, fridge: 0.82,
  stove: 0.42, washer: 0.42, sink: 0.4, toilet: 0.22, bathtub: 0.26,
  door: 0.85, window: 0.5, closet: 0.88, stairs: 0.5, fireplace: 0.5,
  counter: 0.42, workbench: 0.42, toolchest: 0.4, shelving: 0.8,
  safe: 0.34, pallet: 0.08, car: 0.6, rug: 0.015, carpet: 0.012,
  plant: 0.45, lamp: 0.65, arcade: 0.78, aquarium: 0.5, piano: 0.45,
  fountain: 0.4, statue: 0.7, discoball: 0.1,
  printer3d: 0.42, printer2d: 0.38, tablesaw: 0.38, lathe: 0.42, cncmill: 0.45,
  welder: 0.36, compressor: 0.5, bandsaw: 0.42, drillpress: 0.48, soldering: 0.32,
  lasercutter: 0.4, grinder: 0.34, planer: 0.38, router: 0.36,
  filingcabinet: 0.88, filedrawer: 0.34, folder: 0.28,
}

function shade(hex: string, amount: number): string {
  const n = parseInt(hex.replace('#', ''), 16)
  const mix = (c: number) =>
    Math.max(0, Math.min(255, Math.round(amount >= 0 ? c + (255 - c) * amount : c * (1 + amount))))
  const r = mix((n >> 16) & 255)
  const g = mix((n >> 8) & 255)
  const b = mix(n & 255)
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`
}

export function Room3DView({ room, fixtures, boxes, onMarkerTap }: Room3DViewProps) {
  const W = room.mapWidth
  const H = room.mapHeight
  const wallH = Math.max(W, H) * ROOM_WALL_HEIGHT_RATIO
  const floor = floorStyle(room.floorStyle as FloorStyleId | undefined)

  // 3D-scan cutouts (Pro): containers render their real model as a billboard.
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

  // Scanned-furniture cutouts: the real photo stands on the extruded block.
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

  const model = useMemo(() => {
    const iso = (x: number, y: number, z: number) => ({
      px: (x - y) * ISO_COS,
      py: (x + y) * ISO_SIN - z,
    })

    // Floor outline in map units.
    const outline: Point[] =
      room.shape?.kind === 'poly' && room.shape.points.length >= 3
        ? room.shape.points.map((p) => ({ x: p.x * W, y: p.y * H }))
        : [
            { x: 0, y: 0 },
            { x: W, y: 0 },
            { x: W, y: H },
            { x: 0, y: H },
          ]

    const floorPath =
      outline
        .map((p, i) => {
          const { px, py } = iso(p.x, p.y, 0)
          return `${i === 0 ? 'M' : 'L'}${px.toFixed(1)},${py.toFixed(1)}`
        })
        .join(' ') + ' Z'

    interface Drawable {
      depth: number
      el: 'wall' | 'box'
      path?: string
      opacity?: number
      fill?: string
      stroke?: string
      // box pieces
      faces?: { path: string; fill: string }[]
      emoji?: string
      emojiAt?: { x: number; y: number }
      emojiSize?: number
      /** 3D-scan cutout billboard standing on top of the cube. */
      imageUrl?: string
      /** CSS filter for the billboard (user brightness/contrast tuning). */
      imageFilter?: string
      onTap?: () => void
    }

    const drawables: Drawable[] = []

    // Walls along each outline edge.
    for (let i = 0; i < outline.length; i++) {
      const a = outline[i]!
      const b = outline[(i + 1) % outline.length]!
      const a0 = iso(a.x, a.y, 0)
      const b0 = iso(b.x, b.y, 0)
      const a1 = iso(a.x, a.y, wallH)
      const b1 = iso(b.x, b.y, wallH)
      const depth = (a.x + a.y + b.x + b.y) / 2
      // Walls in the rear half are solid; front walls read as glass.
      const rear = depth < (W + H) / 2
      drawables.push({
        el: 'wall',
        depth: rear ? depth - 1e6 : depth + 1e6, // rear first, front last
        path: `M${a0.px},${a0.py} L${b0.px},${b0.py} L${b1.px},${b1.py} L${a1.px},${a1.py} Z`,
        fill: rear ? shade('#cbd5e1', 0.25) : '#e2e8f0',
        opacity: rear ? 0.92 : 0.16,
        stroke: rear ? '#94a3b8' : '#cbd5e1',
      })
    }

    // Extruded box helper (fixtures + containers).
    const pushBox = (
      cx: number,
      cy: number,
      w: number,
      h: number,
      rotation: number,
      height: number,
      color: string,
      emoji: string,
      onTap?: () => void,
      imageUrl?: string,
      imageFilter?: string,
    ) => {
      const rad = (rotation * Math.PI) / 180
      const cos = Math.cos(rad)
      const sin = Math.sin(rad)
      const corners = [
        { x: -w / 2, y: -h / 2 },
        { x: w / 2, y: -h / 2 },
        { x: w / 2, y: h / 2 },
        { x: -w / 2, y: h / 2 },
      ].map((c) => ({
        x: cx + c.x * cos - c.y * sin,
        y: cy + c.x * sin + c.y * cos,
      }))

      const bottom = corners.map((c) => iso(c.x, c.y, 0))
      const top = corners.map((c) => iso(c.x, c.y, height))

      // Side faces sorted far→near, then the top face.
      const faces: { path: string; fill: string; depth: number }[] = []
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4
        const faceDepth =
          (corners[i]!.x + corners[i]!.y + corners[j]!.x + corners[j]!.y) / 2
        faces.push({
          depth: faceDepth,
          path: `M${bottom[i]!.px},${bottom[i]!.py} L${bottom[j]!.px},${bottom[j]!.py} L${top[j]!.px},${top[j]!.py} L${top[i]!.px},${top[i]!.py} Z`,
          fill: shade(color, i % 2 === 0 ? -0.28 : -0.14),
        })
      }
      faces.sort((a, b) => a.depth - b.depth)
      const topPath =
        top
          .map((p, i) => `${i === 0 ? 'M' : 'L'}${p.px},${p.py}`)
          .join(' ') + ' Z'

      const topCenter = iso(cx, cy, height)
      drawables.push({
        el: 'box',
        depth: cx + cy,
        faces: [
          ...faces.map((f) => ({ path: f.path, fill: f.fill })),
          { path: topPath, fill: shade(color, 0.22) },
        ],
        emoji,
        emojiAt: { x: topCenter.px, y: topCenter.py },
        emojiSize: Math.min(w, h) * 0.55 + 18,
        imageUrl,
        imageFilter,
        onTap,
      })
    }

    for (const f of fixtures) {
      const spec = fixtureSpec(f.kind)
      pushBox(
        f.x * W,
        f.y * H,
        f.w * W,
        f.h * H,
        f.rotation,
        wallH * (KIND_HEIGHT[f.kind] ?? 0.35),
        spec.color,
        spec.emoji,
        undefined,
        fixtureIconUrls.get(f.id),
        `brightness(${f.model3dBright ?? 1}) contrast(${f.model3dContrast ?? 1})`,
      )
    }

    for (const b of boxes) {
      if (b.x == null || b.y == null) continue
      const fp = containerFootprint(b)
      const sizeW = fp.w * W
      const sizeD = fp.h * H
      const size = containerWorldSpan(b, W, H, Math.max(W, H))
      pushBox(
        b.x * W,
        b.y * H,
        sizeW,
        sizeD,
        0,
        size * 0.9,
        b.color || '#6366f1',
        containerEmoji(b.containerType),
        onMarkerTap ? () => onMarkerTap(b.id) : undefined,
        modelIconUrls.get(b.id),
      )
    }

    drawables.sort((a, b) => a.depth - b.depth)

    // ViewBox from projected canvas corners (with wall height).
    const extremes = [
      iso(0, 0, 0), iso(W, 0, 0), iso(0, H, 0), iso(W, H, 0),
      iso(0, 0, wallH), iso(W, 0, wallH), iso(0, H, wallH), iso(W, H, wallH),
    ]
    const minX = Math.min(...extremes.map((p) => p.px))
    const maxX = Math.max(...extremes.map((p) => p.px))
    const minY = Math.min(...extremes.map((p) => p.py))
    const maxY = Math.max(...extremes.map((p) => p.py))
    const pad = Math.max(W, H) * 0.04

    return {
      floorPath,
      drawables,
      viewBox: `${minX - pad} ${minY - pad} ${maxX - minX + pad * 2} ${maxY - minY + pad * 2}`,
    }
  }, [room.shape, W, H, wallH, fixtures, boxes, onMarkerTap, modelIconUrls, fixtureIconUrls])

  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-gradient-to-b from-slate-100 to-slate-200 shadow-inner">
      <svg viewBox={model.viewBox} className="block h-auto w-full" role="img">
        {/* Floor */}
        <path
          d={model.floorPath}
          fill={floor.base}
          stroke={floor.detail}
          strokeWidth={Math.max(W, H) * 0.004}
        />
        {model.drawables.map((d, i) =>
          d.el === 'wall' ? (
            <path
              key={i}
              d={d.path}
              fill={d.fill}
              opacity={d.opacity}
              stroke={d.stroke}
              strokeWidth={Math.max(W, H) * 0.002}
            />
          ) : (
            <g
              key={i}
              onClick={d.onTap}
              style={d.onTap ? { cursor: 'pointer' } : undefined}
            >
              {d.faces!.map((f, j) => (
                <path key={j} d={f.path} fill={f.fill} stroke="rgba(15,23,42,0.18)" strokeWidth={Math.max(W, H) * 0.0015} />
              ))}
              {d.imageUrl ? (
                <image
                  href={d.imageUrl}
                  x={d.emojiAt!.x - d.emojiSize! * 0.95}
                  y={d.emojiAt!.y - d.emojiSize! * 1.9}
                  width={d.emojiSize! * 1.9}
                  height={d.emojiSize! * 1.9}
                  preserveAspectRatio="xMidYMid meet"
                  style={{ pointerEvents: 'none', filter: d.imageFilter }}
                />
              ) : (
                <text
                  x={d.emojiAt!.x}
                  y={d.emojiAt!.y}
                  fontSize={d.emojiSize}
                  textAnchor="middle"
                  dominantBaseline="central"
                  style={{ pointerEvents: 'none', userSelect: 'none' }}
                >
                  {d.emoji}
                </text>
              )}
            </g>
          ),
        )}
      </svg>
      <p className="px-3 pb-2 text-center text-[10px] font-medium text-slate-400">
        3D map · tap a container cube to open it
      </p>
    </div>
  )
}
