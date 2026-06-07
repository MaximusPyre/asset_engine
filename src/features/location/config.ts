/** Default geofence radius when creating a new building (meters). */
export const DEFAULT_ARRIVAL_RADIUS_METERS = 100

/** Preset radius options shown in the building form. */
export const RADIUS_PRESETS = [50, 100, 250] as const

/** Exit threshold multiplier: must leave by radius × this before re-triggering. */
export const EXIT_RADIUS_MULTIPLIER = 1.5

/** Minimum time between arrival notifications for the same building (ms). */
export const ARRIVAL_COOLDOWN_MS = 30 * 60 * 1000

/** How often to poll GPS while the app is open (ms). */
export const GPS_POLL_INTERVAL_MS = 45_000

/** Google Places API key (optional). Set in `.env` as VITE_GOOGLE_PLACES_API_KEY. */
export const GOOGLE_PLACES_API_KEY = import.meta.env.VITE_GOOGLE_PLACES_API_KEY as
  | string
  | undefined
