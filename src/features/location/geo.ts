import { EXIT_RADIUS_MULTIPLIER } from './config'

export interface LatLng {
  latitude: number
  longitude: number
}

/** Haversine distance between two WGS-84 points (meters). */
export function distanceMeters(a: LatLng, b: LatLng): number {
  const R = 6371000
  const toRad = (d: number) => (d * Math.PI) / 180
  const dLat = toRad(b.latitude - a.latitude)
  const dLon = toRad(b.longitude - a.longitude)
  const lat1 = toRad(a.latitude)
  const lat2 = toRad(b.latitude)
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)))
}

export function insideRadius(distance: number, radiusMeters: number): boolean {
  return distance <= radiusMeters
}

/** Must exceed radius × multiplier before we consider the user "outside" again. */
export function outsideExitThreshold(distance: number, radiusMeters: number): boolean {
  return distance > radiusMeters * EXIT_RADIUS_MULTIPLIER
}

/** Nearest geofenced building within its arrival radius, if any. */
export function nearestInsideGeofence<
  T extends LatLng & { id: string; arrivalRadiusMeters?: number },
>(point: LatLng, buildings: T[]): { building: T; distance: number } | null {
  let best: { building: T; distance: number } | null = null
  for (const b of buildings) {
    if (b.latitude == null || b.longitude == null) continue
    const radius = b.arrivalRadiusMeters ?? 100
    const d = distanceMeters(point, { latitude: b.latitude, longitude: b.longitude })
    if (insideRadius(d, radius) && (!best || d < best.distance)) {
      best = { building: b, distance: d }
    }
  }
  return best
}
