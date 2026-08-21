import { useEffect, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { containersRepo, tagsRepo } from '@/db/repositories'
import { TopBar } from '@/components/layout/TopBar'
import { Button } from '@/components/ui/Button'
import { TextField, TextAreaField } from '@/components/ui/Field'
import { ColorPicker, DEFAULT_COLOR } from '@/components/ui/ColorPicker'
import { PageLoader } from '@/components/ui/Spinner'
import { PhotoEditor } from '@/components/PhotoEditor'
import { LockIcon } from '@/components/ui/Icon'
import { cn } from '@/lib/cn'
import { captureItemPhoto, removeImageBackground } from '@/lib/photo'
import { useObjectUrl } from '@/lib/useObjectUrl'
import { useCapacity } from '@/features/pro/useCapacity'
import { usePro } from '@/features/pro/ProContext'
import { CapacityLimitSheet } from '@/features/pro/CapacityLimitSheet'
import { CONTAINER_TYPES, containerEmoji, defaultMobileFor } from './containerTypes'
import { LocationPicker } from './LocationPicker'
import type { ContainerType, LocationRef, LocationType, TagMaterial } from '@/types'

export function ContainerFormPage() {
  const navigate = useNavigate()
  const { containerId } = useParams()
  const [searchParams] = useSearchParams()
  const isEdit = Boolean(containerId)
  const { atLimit } = useCapacity()
  const { isPro, openPaywall } = usePro()
  // When arriving from the tag claim flow, bind the tag to the new container.
  const pendingTagCode = !containerId ? searchParams.get('tag') : null
  const pendingTagMaterial = (searchParams.get('material') as TagMaterial | null) ?? undefined
  const presetType = (searchParams.get('type') as ContainerType | null) ?? 'BOX'

  const [loading, setLoading] = useState(isEdit)
  const [capacityOpen, setCapacityOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [label, setLabel] = useState('')
  const [description, setDescription] = useState('')
  const [containerType, setContainerType] = useState<ContainerType>(presetType)
  const [isMobile, setIsMobile] = useState(defaultMobileFor(presetType))
  const [location, setLocation] = useState<LocationRef | null>(() => {
    const roomId = searchParams.get('roomId')
    if (roomId) return { type: 'room', id: roomId }
    const type = searchParams.get('parentType') as LocationType | null
    const id = searchParams.get('parentId')
    if (type && id) return { type, id }
    return null
  })
  const [color, setColor] = useState<string>(DEFAULT_COLOR)
  const [photo, setPhoto] = useState<Blob | null>(null)
  const [modelIcon, setModelIcon] = useState<Blob | null>(null)
  const [photoBusy, setPhotoBusy] = useState<null | 'pick' | 'bg'>(null)
  const [editingPhoto, setEditingPhoto] = useState(false)
  const [error, setError] = useState<string>()
  // Track whether the user manually toggled mobility so type changes don't stomp it.
  const [mobileTouched, setMobileTouched] = useState(false)

  const photoUrl = useObjectUrl(photo ?? modelIcon)

  const choosePhoto = async () => {
    setPhotoBusy('pick')
    try {
      const blob = await captureItemPhoto()
      if (blob) {
        setPhoto(blob)
        setEditingPhoto(true)
      }
    } finally {
      setPhotoBusy(null)
    }
  }

  const removeBg = async () => {
    if (!photo) return
    if (!isPro) {
      openPaywall('background-removal')
      return
    }
    setPhotoBusy('bg')
    setError(undefined)
    try {
      setPhoto(await removeImageBackground(photo))
    } catch {
      setError('Background removal failed. The photo was kept unchanged.')
    } finally {
      setPhotoBusy(null)
    }
  }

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
        setPhoto(container.photo ?? null)
        setModelIcon(container.modelIcon ?? null)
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
      setCapacityOpen(true)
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
        photo: photo ?? undefined,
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
        photo: photo ?? undefined,
        status: 'active',
      })
      if (pendingTagCode) {
        try {
          await tagsRepo.claim({
            code: pendingTagCode.toUpperCase(),
            targetType: 'container',
            targetId: container.id,
            material: pendingTagMaterial,
          })
        } catch {
          // Tag may have been claimed elsewhere; container is still created.
        }
      }
      navigate(`/containers/${container.id}?new=1`, { replace: true })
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
        {pendingTagCode && (
          <div className="rounded-xl border border-brand-200 bg-brand-50 px-4 py-3 text-sm text-brand-700">
            Tag <span className="font-mono font-semibold">{pendingTagCode.toUpperCase()}</span>{' '}
            will be linked to this container once you create it.
          </div>
        )}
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

        <div className="flex items-center gap-4">
          <button
            type="button"
            disabled={!photo && !modelIcon}
            onClick={() => photo && setEditingPhoto(true)}
            className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-border"
            style={{ backgroundColor: `${color}1a` }}
            aria-label={photo ? 'Edit photo' : 'Container photo'}
          >
            {photoUrl ? (
              <img src={photoUrl} alt="Container" className="h-full w-full object-cover" />
            ) : (
              <span className="text-3xl leading-none">{containerEmoji(containerType)}</span>
            )}
          </button>
          <div className="flex flex-1 flex-col gap-2">
            <p className="text-xs text-slate-500">
              A photo makes it easy to recognise — tap it to crop or remove the background.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="secondary"
                disabled={photoBusy !== null}
                onClick={() => void choosePhoto()}
              >
                {photoBusy === 'pick' ? 'Opening…' : photo ? 'Replace photo' : 'Add photo'}
              </Button>
              {photo && (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={photoBusy !== null}
                  onClick={() => setEditingPhoto(true)}
                >
                  Crop / edit
                </Button>
              )}
              {photo && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={photoBusy !== null}
                  onClick={() => void removeBg()}
                >
                  <span className="flex items-center gap-1.5">
                    {!isPro && <LockIcon width={14} height={14} />}
                    {photoBusy === 'bg' ? 'Removing…' : 'Remove background'}
                  </span>
                </Button>
              )}
              {modelIcon && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={photoBusy !== null}
                  onClick={() => setPhoto(modelIcon)}
                >
                  🧊 Use 3D as photo
                </Button>
              )}
              {photo && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-red-600"
                  disabled={photoBusy !== null}
                  onClick={() => setPhoto(null)}
                >
                  Clear
                </Button>
              )}
            </div>
          </div>
        </div>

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
      <CapacityLimitSheet
        open={capacityOpen}
        entity="containers"
        onClose={() => setCapacityOpen(false)}
      />
      <PhotoEditor
        open={editingPhoto}
        blob={photo}
        onClose={() => setEditingPhoto(false)}
        onSave={(out) => setPhoto(out)}
      />
    </>
  )
}
