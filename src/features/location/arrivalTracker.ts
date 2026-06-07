import type { Building, Container, Id } from '@/types'
import { getCarryingIds } from '@/features/containers/carrying'
import type { LocationMaps } from '@/features/containers/location'
import { resolveCurrentPlace } from '@/features/containers/location'
import { ARRIVAL_COOLDOWN_MS } from './config'
import {
  distanceMeters,
  insideRadius,
  nearestInsideGeofence,
  outsideExitThreshold,
  type LatLng,
} from './geo'
import {
  getBuildingArrivalState,
  setBuildingArrivalState,
  type BuildingArrivalState,
} from './arrivalState'

export interface ArrivalTrigger {
  building: Building
  distanceMeters: number
  position: LatLng
}

/**
 * Evaluate GPS against all geofenced buildings. Returns a trigger when the user
 * crosses from outside → inside, respecting exit threshold and cooldown.
 */
export function evaluateArrival(
  position: LatLng,
  geofencedBuildings: Building[],
  nowMs = Date.now(),
): ArrivalTrigger | null {
  const withCoords = geofencedBuildings.filter(
    (b): b is Building & { latitude: number; longitude: number } =>
      b.latitude != null && b.longitude != null,
  )
  const hit = nearestInsideGeofence(position, withCoords)
  if (hit) {
    const state = getBuildingArrivalState(hit.building.id)
    if (shouldTriggerArrival(state, hit.distance, hit.building, nowMs)) {
      setBuildingArrivalState(hit.building.id, {
        inside: true,
        lastTriggeredAt: new Date(nowMs).toISOString(),
        sessionDismissedIds: [],
      })
      return {
        building: hit.building,
        distanceMeters: hit.distance,
        position,
      }
    }
    if (!state.inside) {
      setBuildingArrivalState(hit.building.id, {
        ...state,
        inside: true,
      })
    }
    return null
  }

  // User is outside all geofences — update exit state per building.
  for (const b of geofencedBuildings) {
    if (b.latitude == null || b.longitude == null) continue
    const state = getBuildingArrivalState(b.id)
    if (!state.inside) continue
    const d = distanceMeters(position, { latitude: b.latitude, longitude: b.longitude })
    const radius = b.arrivalRadiusMeters ?? 100
    if (outsideExitThreshold(d, radius)) {
      setBuildingArrivalState(b.id, {
        inside: false,
        lastTriggeredAt: state.lastTriggeredAt,
        sessionDismissedIds: [],
      })
    }
  }
  return null
}

function shouldTriggerArrival(
  state: BuildingArrivalState,
  distance: number,
  building: Building,
  nowMs: number,
): boolean {
  const radius = building.arrivalRadiusMeters ?? 100
  if (!insideRadius(distance, radius)) return false
  if (state.inside) return false
  if (state.lastTriggeredAt) {
    const elapsed = nowMs - Date.parse(state.lastTriggeredAt)
    if (elapsed < ARRIVAL_COOLDOWN_MS) return false
  }
  return true
}

/** Building id where this container currently resides (directly or via room). */
export function resolveContainerBuildingId(
  container: Container,
  maps: LocationMaps,
): Id | null {
  const place = resolveCurrentPlace(container.id, maps)
  if (!place) {
    if (container.parentType === 'building' && container.parentId) return container.parentId
    if (container.roomId) {
      const room = maps.rooms.get(container.roomId)
      return room?.buildingId ?? null
    }
    return null
  }
  if (place.type === 'building') return place.id
  if (place.type === 'room') {
    const room = maps.rooms.get(place.id)
    return room?.buildingId ?? null
  }
  return null
}

/** True when the container is already at the given building (or a room inside it). */
export function containerAtBuilding(
  container: Container,
  buildingId: Id,
  maps: LocationMaps,
): boolean {
  return resolveContainerBuildingId(container, maps) === buildingId
}

/** Mobile containers eligible for an arrival transfer (not already there, not dismissed). */
export function eligibleMobileContainers(
  mobile: Container[],
  buildingId: Id,
  maps: LocationMaps,
  dismissedIds: Set<Id>,
): Container[] {
  return mobile.filter(
    (c) => !dismissedIds.has(c.id) && !containerAtBuilding(c, buildingId, maps),
  )
}

/** Mobile containers marked "with me" that still need an arrival transfer. */
export function withMeEligibleForBuilding(
  mobile: Container[],
  buildingId: Id,
  maps: LocationMaps,
  dismissedIds: Set<Id> = new Set(),
): Container[] {
  const carrying = getCarryingIds()
  const withMe = mobile.filter((c) => carrying.has(c.id))
  return eligibleMobileContainers(withMe, buildingId, maps, dismissedIds)
}

/** Default-checked: marked "with me", else recently moved mobile containers (up to 5). */
export function defaultSelectedContainerIds(containers: Container[]): Set<Id> {
  const carrying = getCarryingIds()
  const withMe = containers.filter((c) => carrying.has(c.id))
  if (withMe.length > 0) return new Set(withMe.map((c) => c.id))

  const sorted = [...containers].sort((a, b) => {
    const ta = a.lastMovedAt ? Date.parse(a.lastMovedAt) : 0
    const tb = b.lastMovedAt ? Date.parse(b.lastMovedAt) : 0
    return tb - ta
  })
  return new Set(sorted.slice(0, 5).map((c) => c.id))
}

export function movementSourceLabel(source: Container['movementSource']): string {
  switch (source) {
    case 'arrival_gps':
      return 'GPS arrival confirmation'
    case 'arrival_manual':
      return 'Manual arrival'
    case 'transfer':
      return 'Transfer screen'
    case 'qr_scan':
      return 'QR scan'
    case 'manual':
      return 'Manual move'
    default:
      return 'Unknown'
  }
}
