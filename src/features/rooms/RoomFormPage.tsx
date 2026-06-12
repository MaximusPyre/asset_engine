import { useEffect, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { roomsRepo } from '@/db/repositories'
import { autoTileRect } from '@/features/buildings/layout'
import { FLOOR_CHOICES, floorLabel } from '@/features/buildings/floors'
import type { Point, RoomShape } from '@/types'
import { TopBar } from '@/components/layout/TopBar'
import { Button } from '@/components/ui/Button'
import { TextField, TextAreaField } from '@/components/ui/Field'
import { ColorPicker, DEFAULT_COLOR } from '@/components/ui/ColorPicker'
import { PageLoader } from '@/components/ui/Spinner'
import { cn } from '@/lib/cn'
import { RoomShapeEditor } from '@/features/mapping/RoomShapeEditor'
import { usePro } from '@/features/pro/ProContext'
import { useCapacity } from '@/features/pro/useCapacity'
import {
  SHAPE_OPTIONS,
  POLY_CANVAS,
  DEFAULT_CUSTOM,
  matchShapeOption,
} from '@/features/mapping/shapeTemplates'

export function RoomFormPage() {
  const navigate = useNavigate()
  const { roomId } = useParams()
  const [searchParams] = useSearchParams()
  const buildingParam = searchParams.get('building')
  const isEdit = Boolean(roomId)
  const { openPaywall } = usePro()
  const { atLimit } = useCapacity()

  const [loading, setLoading] = useState(isEdit)
  const [saving, setSaving] = useState(false)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [color, setColor] = useState<string>(DEFAULT_COLOR)
  const [shapeId, setShapeId] = useState<string>('wide')
  const [customPoints, setCustomPoints] = useState<Point[]>(DEFAULT_CUSTOM)
  const [floor, setFloor] = useState(0)
  const [error, setError] = useState<string>()

  useEffect(() => {
    if (!roomId) return
    let active = true
    roomsRepo.get(roomId).then((room) => {
      if (!active) return
      if (room) {
        setName(room.name)
        setDescription(room.description ?? '')
        setColor(room.color)
        setFloor(room.floor ?? 0)
        const id = matchShapeOption(room.mapWidth, room.mapHeight, room.shape)
        setShapeId(id)
        if (id === 'custom' && room.shape?.kind === 'poly') {
          setCustomPoints(room.shape.points)
        }
      }
      setLoading(false)
    })
    return () => {
      active = false
    }
  }, [roomId])

  const handleSave = async () => {
    if (!name.trim()) {
      setError('Please enter a room name.')
      return
    }
    if (!roomId && atLimit('rooms')) {
      openPaywall('capacity')
      return
    }
    setSaving(true)

    let mapWidth: number
    let mapHeight: number
    let shape: RoomShape
    if (shapeId === 'custom') {
      mapWidth = POLY_CANVAS.width
      mapHeight = POLY_CANVAS.height
      shape = { kind: 'poly', points: customPoints }
    } else {
      const option = SHAPE_OPTIONS.find((o) => o.id === shapeId) ?? SHAPE_OPTIONS[1]
      mapWidth = option.width
      mapHeight = option.height
      shape = option.shape
    }

    const payload = {
      name: name.trim(),
      description: description.trim() || undefined,
      color,
      floor,
      mapWidth,
      mapHeight,
      shape,
    }
    if (roomId) {
      await roomsRepo.update(roomId, payload)
      navigate(`/rooms/${roomId}`)
    } else {
      const room = await roomsRepo.create(payload)
      if (buildingParam) {
        const existing = await roomsRepo.listByBuilding(buildingParam)
        await roomsRepo.assignBuilding(
          room.id,
          buildingParam,
          autoTileRect(existing.length),
        )
        navigate(`/buildings/${buildingParam}`, { replace: true })
      } else {
        navigate(`/rooms/${room.id}`, { replace: true })
      }
    }
  }

  if (loading) {
    return (
      <>
        <TopBar title="Edit room" back />
        <PageLoader />
      </>
    )
  }

  return (
    <>
      <TopBar title={isEdit ? 'Edit room' : 'New room'} back />
      <div className="flex flex-col gap-5 p-4">
        <TextField
          label="Room name"
          placeholder="e.g. Garage, Storage Unit A"
          value={name}
          onChange={(e) => {
            setName(e.target.value)
            setError(undefined)
          }}
          error={error}
          autoFocus
        />
        {/* Building floor: groups rooms into levels on the building page. */}
        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-medium text-slate-700">Floor</label>
          <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
            {FLOOR_CHOICES.map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFloor(f)}
                className={`shrink-0 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                  floor === f
                    ? 'border-brand-400 bg-brand-50 text-brand-700'
                    : 'border-border bg-white text-slate-500'
                }`}
              >
                {floorLabel(f)}
              </button>
            ))}
          </div>
        </div>

        <TextAreaField
          label="Description"
          hint="Optional"
          placeholder="Notes about this space"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />

        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium text-slate-700">Floor-plan shape</span>
          <div className="grid grid-cols-3 gap-2.5">
            {SHAPE_OPTIONS.map((option) => (
              <ShapeButton
                key={option.id}
                label={option.label}
                active={shapeId === option.id}
                color={color}
                onClick={() => setShapeId(option.id)}
              >
                <ShapeThumb option={option} color={color} />
              </ShapeButton>
            ))}
            <ShapeButton
              label="Custom"
              active={shapeId === 'custom'}
              color={color}
              onClick={() => setShapeId('custom')}
            >
              <CustomThumb points={customPoints} color={color} />
            </ShapeButton>
          </div>
        </div>

        {shapeId === 'custom' && (
          <RoomShapeEditor value={customPoints} onChange={setCustomPoints} color={color} />
        )}

        <ColorPicker value={color} onChange={setColor} />

        <Button block size="lg" disabled={saving} onClick={handleSave}>
          {saving ? 'Saving...' : isEdit ? 'Save changes' : 'Create room'}
        </Button>
      </div>
    </>
  )
}

function ShapeButton({
  label,
  active,
  onClick,
  children,
}: {
  label: string
  active: boolean
  color: string
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex flex-col items-center gap-2 rounded-xl border-2 p-3 transition-colors',
        active ? 'border-brand-500 bg-brand-50' : 'border-border bg-white',
      )}
    >
      <div className="flex h-10 w-10 items-center justify-center">{children}</div>
      <span className="text-xs font-medium text-slate-600">{label}</span>
    </button>
  )
}

function ShapeThumb({
  option,
  color,
}: {
  option: (typeof SHAPE_OPTIONS)[number]
  color: string
}) {
  if (option.shape.kind === 'rect') {
    const max = Math.max(option.width, option.height)
    return (
      <span
        className="rounded-md border-2"
        style={{
          width: 36 * (option.width / max),
          height: 36 * (option.height / max),
          borderColor: color,
          backgroundColor: `${color}22`,
        }}
      />
    )
  }
  return <CustomThumb points={option.shape.points} color={color} />
}

function CustomThumb({ points, color }: { points: Point[]; color: string }) {
  return (
      <svg viewBox="0 0 1 1" className="h-9 w-9" preserveAspectRatio="xMidYMid meet">
        <polygon
          points={points.map((p) => `${p.x},${p.y}`).join(' ')}
          fill={`${color}22`}
          stroke={color}
          strokeWidth={0.06}
          strokeLinejoin="round"
        />
      </svg>
    )
}
