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
import { AddressAutocomplete } from '@/features/location/AddressAutocomplete'
import { RadiusPicker } from '@/features/location/RadiusPicker'
import { UseCurrentLocationButton } from '@/features/location/UseCurrentLocationButton'
import { DEFAULT_ARRIVAL_RADIUS_METERS } from '@/features/location/config'
import type { GeocodedAddress } from '@/features/location/geocoding'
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
  const [address, setAddress] = useState('')
  const [latitude, setLatitude] = useState<number>()
  const [longitude, setLongitude] = useState<number>()
  const [placeId, setPlaceId] = useState<string>()
  const [radius, setRadius] = useState(DEFAULT_ARRIVAL_RADIUS_METERS)
  const [locationNotes, setLocationNotes] = useState('')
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
        setAddress(building.address ?? '')
        setLatitude(building.latitude)
        setLongitude(building.longitude)
        setPlaceId(building.placeId)
        setRadius(building.arrivalRadiusMeters ?? DEFAULT_ARRIVAL_RADIUS_METERS)
        setLocationNotes(building.locationNotes ?? '')
        setColor(building.color)
      }
      setLoading(false)
    })
    return () => {
      active = false
    }
  }, [buildingId])

  const onGeocoded = (result: GeocodedAddress) => {
    setLatitude(result.latitude)
    setLongitude(result.longitude)
    setPlaceId(result.placeId)
  }

  const handleSave = async () => {
    if (!name.trim()) {
      setError('Please enter a location name.')
      return
    }
    if (!address.trim() || latitude == null || longitude == null) {
      setError('Please set an address with GPS coordinates (search or use current location).')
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
      address: address.trim(),
      latitude,
      longitude,
      placeId,
      arrivalRadiusMeters: radius,
      locationNotes: locationNotes.trim() || undefined,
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
        <TopBar title="Edit location" back />
        <PageLoader />
      </>
    )
  }

  return (
    <>
      <TopBar title={isEdit ? 'Edit location' : 'New location'} back />
      <div className="flex flex-col gap-5 p-4">
        <TextField
          label="Location name"
          placeholder="e.g. Apartment, Main House, Factory"
          value={name}
          onChange={(e) => {
            setName(e.target.value)
            setError(undefined)
          }}
          error={error}
          autoFocus
        />

        <AddressAutocomplete
          value={address}
          onChange={setAddress}
          onResolved={onGeocoded}
        />

        <UseCurrentLocationButton onAddress={setAddress} onResolved={onGeocoded} />

        {latitude != null && longitude != null && (
          <p className="rounded-xl bg-surface-muted px-3 py-2 font-mono text-xs text-slate-500">
            {latitude.toFixed(5)}, {longitude.toFixed(5)}
          </p>
        )}

        <RadiusPicker value={radius} onChange={setRadius} />

        <TextAreaField
          label="Location notes"
          hint="Optional — gate code, parking, unit number"
          placeholder="e.g. Ring bell 4B"
          value={locationNotes}
          onChange={(e) => setLocationNotes(e.target.value)}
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
          {saving ? 'Saving...' : isEdit ? 'Save changes' : 'Create location'}
        </Button>
      </div>
    </>
  )
}
