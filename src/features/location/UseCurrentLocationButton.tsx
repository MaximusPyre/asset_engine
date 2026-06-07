import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { MapPinIcon } from '@/components/ui/Icon'
import { Spinner } from '@/components/ui/Spinner'
import { getCurrentPosition, requestLocationPermission } from './permissions'
import { reverseGeocode } from './geocoding'
import type { GeocodedAddress } from './geocoding'

interface UseCurrentLocationButtonProps {
  onResolved: (result: GeocodedAddress) => void
  onAddress: (address: string) => void
}

/** Fills address + coordinates from the device GPS (with reverse geocode). */
export function UseCurrentLocationButton({
  onResolved,
  onAddress,
}: UseCurrentLocationButtonProps) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  const run = async () => {
    setBusy(true)
    setError(undefined)
    try {
      await requestLocationPermission()
      const pos = await getCurrentPosition()
      const geocoded =
        (await reverseGeocode(pos.latitude, pos.longitude)) ?? {
          formattedAddress: `${pos.latitude.toFixed(5)}, ${pos.longitude.toFixed(5)}`,
          latitude: pos.latitude,
          longitude: pos.longitude,
        }
      onAddress(geocoded.formattedAddress)
      onResolved(geocoded)
    } catch {
      setError('Could not read your location. Check permissions and try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-1">
      <Button
        variant="secondary"
        block
        disabled={busy}
        leftIcon={
          busy ? (
            <Spinner className="h-4 w-4" />
          ) : (
            <MapPinIcon width={18} height={18} />
          )
        }
        onClick={run}
      >
        {busy ? 'Locating…' : 'Use my current location'}
      </Button>
      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  )
}
