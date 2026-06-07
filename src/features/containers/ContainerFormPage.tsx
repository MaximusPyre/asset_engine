import { useEffect, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { containersRepo } from '@/db/repositories'
import { TopBar } from '@/components/layout/TopBar'
import { Button } from '@/components/ui/Button'
import { TextField, TextAreaField } from '@/components/ui/Field'
import { ColorPicker, DEFAULT_COLOR } from '@/components/ui/ColorPicker'
import { PageLoader } from '@/components/ui/Spinner'
import { cn } from '@/lib/cn'
import { usePro } from '@/features/pro/ProContext'
import { useCapacity } from '@/features/pro/useCapacity'
import { CONTAINER_TYPES, defaultMobileFor } from './containerTypes'
import { LocationPicker } from './LocationPicker'
import type { ContainerType, LocationRef, LocationType } from '@/types'

export function ContainerFormPage() {
  const navigate = useNavigate()
  const { containerId } = useParams()
  const [searchParams] = useSearchParams()
  const isEdit = Boolean(containerId)
  const { openPaywall } = usePro()
  const { atLimit } = useCapacity()

  const [loading, setLoading] = useState(isEdit)
  const [saving, setSaving] = useState(false)
  const [label, setLabel] = useState('')
  const [description, setDescription] = useState('')
  const [containerType, setContainerType] = useState<ContainerType>('BOX')
  const [isMobile, setIsMobile] = useState(false)
  const [location, setLocation] = useState<LocationRef | null>(() => {
    const roomId = searchParams.get('roomId')
    if (roomId) return { type: 'room', id: roomId }
    const type = searchParams.get('parentType') as LocationType | null
    const id = searchParams.get('parentId')
    if (type && id) return { type, id }
    return null
  })
  const [color, setColor] = useState<string>(DEFAULT_COLOR)
  const [error, setError] = useState<string>()
  // Track whether the user manually toggled mobility so type changes don't stomp it.
  const [mobileTouched, setMobileTouched] = useState(false)

  useEffect(() => {
    if (!containerId) return
    let active = true
    containersRepo.get(containerId).then((container) => {
      if (!active) return
      if (container) {
        setLabel(container.label)
        setDescription(container.description ?? '')
        setContainerType(container.containerType)
        setIsMobile(container.isMobile)
        setMobileTouched(true)
        setColor(container.color)
        if (container.parentType && container.parentId) {
          setLocation({ type: container.parentType, id: container.parentId })
        } else if (container.roomId) {
          setLocation({ type: 'room', id: container.roomId })
        } else {
          setLocation(null)
        }
      }
      setLoading(false)
    })
    return () => {
      active = false
    }
  }, [containerId])

  const pickType = (type: ContainerType) => {
    setContainerType(type)
    if (!mobileTouched) setIsMobile(defaultMobileFor(type))
  }

  const handleSave = async () => {
    if (!label.trim()) {
      setError('Please enter a name for this container.')
      return
    }
    if (!containerId && atLimit('containers')) {
      openPaywall('capacity')
      return
    }
    setSaving(true)
    const isRoom = location?.type === 'room'
    if (containerId) {
      await containersRepo.update(containerId, {
        label: label.trim(),
        description: description.trim() || undefined,
        containerType,
        isMobile,
        color,
      })
      // Apply location separately so cycle/normalisation rules run.
      if (location) {
        try {
          await containersRepo.move(containerId, location)
        } catch (e) {
          setSaving(false)
          setError(e instanceof Error ? e.message : 'Could not set that location.')
          return
        }
      } else {
        await containersRepo.update(containerId, {
          parentType: undefined,
          parentId: undefined,
          roomId: undefined,
          x: undefined,
          y: undefined,
        })
      }
      navigate(`/containers/${containerId}`)
    } else {
      const container = await containersRepo.create({
        label: label.trim(),
        description: description.trim() || undefined,
        containerType,
        isMobile,
        parentType: location?.type,
        parentId: location?.id,
        roomId: isRoom ? location?.id : undefined,
        color,
        status: 'active',
      })
      navigate(`/containers/${container.id}`, { replace: true })
    }
  }

  if (loading) {
    return (
      <>
        <TopBar title="Edit container" back />
        <PageLoader />
      </>
    )
  }

  return (
    <>
      <TopBar title={isEdit ? 'Edit container' : 'New container'} back />
      <div className="flex flex-col gap-5 p-4">
        <TextField
          label="Name"
          placeholder="e.g. Winter clothes, Tool bag"
          value={label}
          onChange={(e) => {
            setLabel(e.target.value)
            setError(undefined)
          }}
          error={error}
          autoFocus
        />

        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium text-slate-700">Type</span>
          <div className="grid grid-cols-3 gap-2">
            {CONTAINER_TYPES.map((meta) => (
              <button
                key={meta.value}
                type="button"
                onClick={() => pickType(meta.value)}
                className={cn(
                  'flex flex-col items-center gap-1 rounded-xl border-2 p-2.5 text-center transition-colors',
                  containerType === meta.value
                    ? 'border-brand-500 bg-brand-50'
                    : 'border-border bg-white active:bg-surface-muted',
                )}
              >
                <span className="text-xl leading-none">{meta.emoji}</span>
                <span className="text-xs font-medium text-slate-600">{meta.label}</span>
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            setMobileTouched(true)
            setIsMobile((v) => !v)
          }}
          className="flex items-center justify-between rounded-xl border border-border bg-white p-3.5 text-left"
        >
          <span>
            <span className="block text-sm font-medium text-slate-800">Mobile</span>
            <span className="block text-xs text-slate-400">
              Carried or driven around (backpack, vehicle). Appears in the “I
              arrived” workflow.
            </span>
          </span>
          <span
            className={cn(
              'relative h-6 w-11 shrink-0 rounded-full transition-colors',
              isMobile ? 'bg-brand-500' : 'bg-slate-300',
            )}
          >
            <span
              className={cn(
                'absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform',
                isMobile ? 'translate-x-[22px]' : 'translate-x-0.5',
              )}
            />
          </span>
        </button>

        <TextAreaField
          label="Description"
          hint="Optional"
          placeholder="What's in this container?"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />

        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium text-slate-700">Location</span>
          <LocationPicker
            value={location}
            onChange={setLocation}
            allowNone
            noneLabel="No location yet"
            excludeContainerIds={
              containerId ? new Set([containerId]) : undefined
            }
          />
        </div>

        <ColorPicker value={color} onChange={setColor} />

        <Button block size="lg" disabled={saving} onClick={handleSave}>
          {saving ? 'Saving...' : isEdit ? 'Save changes' : 'Create container'}
        </Button>
      </div>
    </>
  )
}
