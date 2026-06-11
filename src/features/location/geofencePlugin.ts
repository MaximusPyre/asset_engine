import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'

/** One building registered as an OS geofence. */
export interface GeofenceInput {
  /** Building id (doubles as the OS geofence request id). */
  id: string
  label: string
  latitude: number
  longitude: number
  /** Radius in meters. */
  radius: number
  /** Notification copy shown when the fence fires with the app closed. */
  notifyTitle: string
  notifyBody: string
}

export type GeofencePermissionState = 'granted' | 'denied'

export interface GeofencePermissions {
  location: GeofencePermissionState
  backgroundLocation: GeofencePermissionState
}

export interface ArrivalEventData {
  buildingId: string
}

interface ManticoreGeofencePluginType {
  /** Replace all registered OS geofences with the given set. */
  syncGeofences(options: { fences: GeofenceInput[] }): Promise<{ registered: number }>
  /** Returns and clears the building id from a tapped arrival notification. */
  getPendingArrival(): Promise<{ buildingId: string | null }>
  checkBackgroundPermission(): Promise<GeofencePermissions>
  /**
   * Request "Allow all the time" location. Foreground location must already
   * be granted; on Android 11+ this opens the system settings page.
   */
  requestBackgroundPermission(): Promise<GeofencePermissions>
  addListener(
    eventName: 'arrival',
    listener: (event: ArrivalEventData) => void,
  ): Promise<PluginListenerHandle>
  removeAllListeners(): Promise<void>
}

const deniedPermissions: GeofencePermissions = {
  location: 'denied',
  backgroundLocation: 'denied',
}

/** Browser stub — background geofencing only exists on the Android build. */
const webStub: ManticoreGeofencePluginType = {
  syncGeofences: async () => ({ registered: 0 }),
  getPendingArrival: async () => ({ buildingId: null }),
  checkBackgroundPermission: async () => deniedPermissions,
  requestBackgroundPermission: async () => deniedPermissions,
  addListener: async () => ({ remove: async () => {} }),
  removeAllListeners: async () => {},
}

export const ManticoreGeofence = registerPlugin<ManticoreGeofencePluginType>(
  'ManticoreGeofence',
  { web: () => webStub },
)

/** True when OS-level background geofencing is available. */
export function backgroundGeofencingAvailable(): boolean {
  return Capacitor.getPlatform() === 'android'
}
