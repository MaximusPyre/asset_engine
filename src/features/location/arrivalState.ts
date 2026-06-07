import type { Id } from '@/types'

const STORAGE_KEY = 'manticore.arrival.tracking'

/** Per-building geofence state persisted across app restarts. */
export interface BuildingArrivalState {
  /** User is currently considered inside the geofence. */
  inside: boolean
  /** ISO timestamp of last triggered arrival notification. */
  lastTriggeredAt?: string
  /** Container ids dismissed via "Not with me" for the current inside session. */
  sessionDismissedIds: Id[]
}

interface ArrivalTrackingStore {
  byBuilding: Record<Id, BuildingArrivalState>
}

function load(): ArrivalTrackingStore {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return { byBuilding: {} }
    const parsed = JSON.parse(raw) as ArrivalTrackingStore
    return { byBuilding: parsed.byBuilding ?? {} }
  } catch {
    return { byBuilding: {} }
  }
}

function save(store: ArrivalTrackingStore): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store))
  } catch {
    // ignore quota errors
  }
}

export function getBuildingArrivalState(buildingId: Id): BuildingArrivalState {
  const store = load()
  return (
    store.byBuilding[buildingId] ?? {
      inside: false,
      sessionDismissedIds: [],
    }
  )
}

export function setBuildingArrivalState(buildingId: Id, state: BuildingArrivalState): void {
  const store = load()
  store.byBuilding[buildingId] = state
  save(store)
}

export function dismissContainerForSession(buildingId: Id, containerId: Id): void {
  const prev = getBuildingArrivalState(buildingId)
  if (prev.sessionDismissedIds.includes(containerId)) return
  setBuildingArrivalState(buildingId, {
    ...prev,
    sessionDismissedIds: [...prev.sessionDismissedIds, containerId],
  })
}

export function clearSessionDismissals(buildingId: Id): void {
  const prev = getBuildingArrivalState(buildingId)
  setBuildingArrivalState(buildingId, { ...prev, sessionDismissedIds: [] })
}
