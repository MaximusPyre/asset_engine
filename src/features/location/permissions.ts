import { Capacitor } from '@capacitor/core'
import { Geolocation, type PermissionStatus } from '@capacitor/geolocation'

export type LocationPermissionMode = 'full' | 'when_in_use' | 'denied' | 'unknown'

export async function checkLocationPermission(): Promise<PermissionStatus> {
  if (!Capacitor.isPluginAvailable('Geolocation')) {
    return { location: 'prompt', coarseLocation: 'prompt' }
  }
  return Geolocation.checkPermissions()
}

/** Request location access; returns updated permission status. */
export async function requestLocationPermission(): Promise<PermissionStatus> {
  if (!Capacitor.isPluginAvailable('Geolocation')) {
    if (!navigator.geolocation) throw new Error('Geolocation is not available on this device.')
    return { location: 'granted', coarseLocation: 'granted' }
  }
  return Geolocation.requestPermissions()
}

export function permissionMode(status: PermissionStatus): LocationPermissionMode {
  const loc = status.location ?? 'prompt'
  if (loc === 'granted') return 'when_in_use'
  if (loc === 'denied') return 'denied'
  return 'unknown'
}

export interface CurrentPosition {
  latitude: number
  longitude: number
  accuracy?: number
}

export async function getCurrentPosition(): Promise<CurrentPosition> {
  if (Capacitor.isPluginAvailable('Geolocation')) {
    const pos = await Geolocation.getCurrentPosition({
      enableHighAccuracy: true,
      timeout: 15000,
      maximumAge: 60000,
    })
    return {
      latitude: pos.coords.latitude,
      longitude: pos.coords.longitude,
      accuracy: pos.coords.accuracy,
    }
  }
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolve({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
        }),
      (err) => reject(err),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
    )
  })
}

export async function watchPosition(
  onPosition: (pos: CurrentPosition) => void,
  onError?: (err: unknown) => void,
): Promise<() => void> {
  if (Capacitor.isPluginAvailable('Geolocation')) {
    const id = await Geolocation.watchPosition(
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 },
      (pos, err) => {
        if (err) {
          onError?.(err)
          return
        }
        if (pos) {
          onPosition({
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
            accuracy: pos.coords.accuracy,
          })
        }
      },
    )
    return () => {
      void Geolocation.clearWatch({ id })
    }
  }
  const watchId = navigator.geolocation.watchPosition(
    (pos) =>
      onPosition({
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
        accuracy: pos.coords.accuracy,
      }),
    (err) => onError?.(err),
    { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 },
  )
  return () => navigator.geolocation.clearWatch(watchId)
}
