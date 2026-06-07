import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { buildingsRepo } from '@/db/repositories'
import { TopBar } from '@/components/layout/TopBar'
import { Button } from '@/components/ui/Button'
import { TextField, TextAreaField } from '@/components/ui/Field'
import { ColorPicker, DEFAULT_COLOR } from '@/components/ui/ColorPicker'
import { PageLoader } from '@/components/ui/Spinner'
import { usePro } from '@/features/pro/ProContext'
import { useCapacity } from '@/features/pro/useCapacity'
import { BUILDING_CANVAS } from './layout'

export function BuildingFormPage() {
  const navigate = useNavigate()
  const { buildingId } = useParams()
  const isEdit = Boolean(buildingId)
  const { openPaywall } = usePro()
  const { atLimit } = useCapacity()

  const [loading, setLoading] = useState(isEdit)
  const [saving, setSaving] = useState(false)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [color, setColor] = useState<string>(DEFAULT_COLOR)
  const [error, setError] = useState<string>()

  useEffect(() => {
    if (!buildingId) return
    let active = true
    buildingsRepo.get(buildingId).then((building) => {
      if (!active) return
      if (building) {
        setName(building.name)
        setDescription(building.description ?? '')
        setColor(building.color)
      }
      setLoading(false)
    })
    return () => {
      active = false
    }
  }, [buildingId])

  const handleSave = async () => {
    if (!name.trim()) {
      setError('Please enter a building name.')
      return
    }
    if (!buildingId && atLimit('buildings')) {
      openPaywall('capacity')
      return
    }
    setSaving(true)
    const payload = {
      name: name.trim(),
      description: description.trim() || undefined,
      color,
      mapWidth: BUILDING_CANVAS.width,
      mapHeight: BUILDING_CANVAS.height,
    }
    if (buildingId) {
      await buildingsRepo.update(buildingId, payload)
      navigate(`/buildings/${buildingId}`)
    } else {
      const building = await buildingsRepo.create(payload)
      navigate(`/buildings/${building.id}`, { replace: true })
    }
  }

  if (loading) {
    return (
      <>
        <TopBar title="Edit building" back />
        <PageLoader />
      </>
    )
  }

  return (
    <>
      <TopBar title={isEdit ? 'Edit building' : 'New building'} back />
      <div className="flex flex-col gap-5 p-4">
        <TextField
          label="Building name"
          placeholder="e.g. Main House, Warehouse 1"
          value={name}
          onChange={(e) => {
            setName(e.target.value)
            setError(undefined)
          }}
          error={error}
          autoFocus
        />
        <TextAreaField
          label="Description"
          hint="Optional"
          placeholder="Notes about this site"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
        <ColorPicker value={color} onChange={setColor} />
        <Button block size="lg" disabled={saving} onClick={handleSave}>
          {saving ? 'Saving...' : isEdit ? 'Save changes' : 'Create building'}
        </Button>
      </div>
    </>
  )
}
