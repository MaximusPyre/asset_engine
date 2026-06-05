import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { boxesRepo } from '@/db/repositories'
import { db } from '@/db/database'
import { TopBar } from '@/components/layout/TopBar'
import { Button } from '@/components/ui/Button'
import { TextField, TextAreaField } from '@/components/ui/Field'
import { ColorPicker, DEFAULT_COLOR } from '@/components/ui/ColorPicker'
import { PageLoader } from '@/components/ui/Spinner'

export function BoxFormPage() {
  const navigate = useNavigate()
  const { boxId } = useParams()
  const [searchParams] = useSearchParams()
  const isEdit = Boolean(boxId)

  const rooms = useLiveQuery(() => db.rooms.orderBy('name').toArray())

  const [loading, setLoading] = useState(isEdit)
  const [saving, setSaving] = useState(false)
  const [label, setLabel] = useState('')
  const [description, setDescription] = useState('')
  const [roomId, setRoomId] = useState<string>(searchParams.get('roomId') ?? '')
  const [color, setColor] = useState<string>(DEFAULT_COLOR)
  const [error, setError] = useState<string>()

  useEffect(() => {
    if (!boxId) return
    let active = true
    boxesRepo.get(boxId).then((box) => {
      if (!active) return
      if (box) {
        setLabel(box.label)
        setDescription(box.description ?? '')
        setRoomId(box.roomId ?? '')
        setColor(box.color)
      }
      setLoading(false)
    })
    return () => {
      active = false
    }
  }, [boxId])

  const handleSave = async () => {
    if (!label.trim()) {
      setError('Please enter a label for this box.')
      return
    }
    setSaving(true)
    if (boxId) {
      const existing = await boxesRepo.get(boxId)
      // Clearing the room also clears any stale map position.
      const clearedPosition =
        existing?.roomId && existing.roomId !== roomId
          ? { x: undefined, y: undefined }
          : {}
      await boxesRepo.update(boxId, {
        label: label.trim(),
        description: description.trim() || undefined,
        roomId: roomId || undefined,
        color,
        ...clearedPosition,
      })
      navigate(`/boxes/${boxId}`)
    } else {
      const box = await boxesRepo.create({
        label: label.trim(),
        description: description.trim() || undefined,
        roomId: roomId || undefined,
        color,
        status: 'active',
      })
      navigate(`/boxes/${box.id}`, { replace: true })
    }
  }

  if (loading) {
    return (
      <>
        <TopBar title="Edit box" back />
        <PageLoader />
      </>
    )
  }

  return (
    <>
      <TopBar title={isEdit ? 'Edit box' : 'New box'} back />
      <div className="flex flex-col gap-5 p-4">
        <TextField
          label="Label"
          placeholder="e.g. Winter clothes, Cables"
          value={label}
          onChange={(e) => {
            setLabel(e.target.value)
            setError(undefined)
          }}
          error={error}
          autoFocus
        />
        <TextAreaField
          label="Description"
          hint="Optional"
          placeholder="What's in this box?"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />

        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="room-select"
            className="text-sm font-medium text-slate-700"
          >
            Room
          </label>
          <select
            id="room-select"
            value={roomId}
            onChange={(e) => setRoomId(e.target.value)}
            className="w-full appearance-none rounded-xl border border-border bg-white px-3.5 py-2.5 text-sm shadow-sm focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-100"
          >
            <option value="">Unassigned</option>
            {(rooms ?? []).map((room) => (
              <option key={room.id} value={room.id}>
                {room.name}
              </option>
            ))}
          </select>
        </div>

        <ColorPicker value={color} onChange={setColor} />

        <Button block size="lg" disabled={saving} onClick={handleSave}>
          {saving ? 'Saving...' : isEdit ? 'Save changes' : 'Create box'}
        </Button>
      </div>
    </>
  )
}
