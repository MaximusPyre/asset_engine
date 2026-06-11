import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { App } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import { LocalNotifications } from '@capacitor/local-notifications'
import { useLiveQuery } from 'dexie-react-hooks'
import { buildingsRepo, arrivalEventsRepo, containersRepo } from '@/db/repositories'
import { db } from '@/db/database'
import { buildLocationMaps } from '@/features/containers/location'
import {
  ArrivalTransferModal,
  arrivalNotificationCopy,
  type ArrivalDestination,
} from './ArrivalTransferModal'
import {
  checkLocationPermission,
  getCurrentPosition,
  permissionMode,
  requestLocationPermission,
  watchPosition,
  type LocationPermissionMode,
} from './permissions'
import { evaluateArrival, withMeEligibleForBuilding } from './arrivalTracker'
import { getBuildingArrivalState } from './arrivalState'
import { DEFAULT_ARRIVAL_RADIUS_METERS, GPS_POLL_INTERVAL_MS } from './config'
import { ManticoreGeofence, type GeofenceInput } from './geofencePlugin'
import { useCarrying } from '@/features/containers/carrying'
import type { Building } from '@/types'

interface PendingArrival {
  destination: ArrivalDestination
  source: 'gps' | 'manual'
}

interface ArrivalContextValue {
  permissionMode: LocationPermissionMode
  refreshPermission: () => Promise<void>
  requestPermission: () => Promise<void>
  /** Upgrade to "Allow all the time" so geofences fire with the app closed. */
  requestBackgroundPermission: () => Promise<void>
  openArrival: (building: Building, source: 'gps' | 'manual') => void
  openArrivalAt: (destination: ArrivalDestination, source: 'gps' | 'manual') => void
  checkNow: () => Promise<void>
}

const ArrivalContext = createContext<ArrivalContextValue | null>(null)

export function useArrival() {
  const ctx = useContext(ArrivalContext)
  if (!ctx) throw new Error('useArrival must be used within ArrivalDetectionProvider')
  return ctx
}

export function ArrivalDetectionProvider({ children }: { children: ReactNode }) {
  const [permission, setPermission] = useState<LocationPermissionMode>('unknown')
  const [pending, setPending] = useState<PendingArrival | null>(null)
  const geofenced = useLiveQuery(() => buildingsRepo.listGeofenced(), [])
  const mobile = useLiveQuery(() => containersRepo.listMobile(), [])
  const allContainers = useLiveQuery(() => db.boxes.toArray(), [])
  const rooms = useLiveQuery(() => db.rooms.toArray(), [])
  const buildings = useLiveQuery(() => db.buildings.toArray(), [])
  const { carryingIds } = useCarrying()
  const pollRef = useRef<ReturnType<typeof setInterval> | undefined>(undefined)
  const handlingRef = useRef(false)

  const refreshPermission = useCallback(async () => {
    const status = await checkLocationPermission()
    let mode = permissionMode(status)
    if (mode === 'when_in_use' && Capacitor.isNativePlatform()) {
      try {
        const perms = await ManticoreGeofence.checkBackgroundPermission()
        if (perms.backgroundLocation === 'granted') mode = 'full'
      } catch {
        // plugin unavailable — stay at when_in_use
      }
    }
    setPermission(mode)
  }, [])

  const requestPermission = useCallback(async () => {
    const status = await requestLocationPermission()
    setPermission(permissionMode(status))
    await refreshPermission()
  }, [refreshPermission])

  const requestBackgroundPermission = useCallback(async () => {
    try {
      await ManticoreGeofence.requestBackgroundPermission()
    } catch {
      // plugin unavailable (web) — nothing to upgrade
    }
    await refreshPermission()
  }, [refreshPermission])

  const openArrivalAt = useCallback((destination: ArrivalDestination, source: 'gps' | 'manual') => {
    setPending({ destination, source })
  }, [])

  const openArrival = useCallback(
    (building: Building, source: 'gps' | 'manual') => {
      openArrivalAt(
        {
          ref: { type: 'building', id: building.id },
          title: building.name,
          subtitle: building.address,
        },
        source,
      )
    },
    [openArrivalAt],
  )

  const handleGpsHit = useCallback(
    async (building: Building, lat: number, lng: number, distance: number) => {
      if (handlingRef.current) return
      handlingRef.current = true
      try {
        const [mobile, containers, rooms, buildings] = await Promise.all([
          containersRepo.listMobile(),
          db.boxes.toArray(),
          db.rooms.toArray(),
          db.buildings.toArray(),
        ])
        const maps = buildLocationMaps(containers, rooms, buildings)
        const eligible = withMeEligibleForBuilding(mobile, building.id, maps)

        if (eligible.length === 0) return

        await arrivalEventsRepo.log({
          buildingId: building.id,
          latitude: lat,
          longitude: lng,
          distanceMeters: distance,
          source: 'gps',
        })

        const { title, body } = arrivalNotificationCopy(building.name, eligible)
        const appActive = Capacitor.isNativePlatform()
          ? (await App.getState()).isActive
          : true

        if (Capacitor.isNativePlatform() && !appActive) {
          try {
            await LocalNotifications.schedule({
              notifications: [
                {
                  id: Math.abs(building.id.charCodeAt(0) % 100000),
                  title,
                  body,
                  extra: { buildingId: building.id },
                },
              ],
            })
          } catch {
            // notifications optional
          }
        } else {
          openArrival(building, 'gps')
        }
      } finally {
        handlingRef.current = false
      }
    },
    [openArrival],
  )

  const runDetection = useCallback(async () => {
    if (permission === 'denied' || !geofenced?.length) return
    try {
      const pos = await getCurrentPosition()
      const trigger = evaluateArrival(
        { latitude: pos.latitude, longitude: pos.longitude },
        geofenced,
      )
      if (trigger) {
        await handleGpsHit(
          trigger.building,
          trigger.position.latitude,
          trigger.position.longitude,
          trigger.distanceMeters,
        )
      }
    } catch {
      // GPS unavailable — manual mode still works
    }
  }, [permission, geofenced, handleGpsHit])

  const checkNow = runDetection

  useEffect(() => {
    void refreshPermission()
  }, [refreshPermission])

  useEffect(() => {
    if (permission === 'denied' || !geofenced?.length) return
    void runDetection()
    pollRef.current = setInterval(() => void runDetection(), GPS_POLL_INTERVAL_MS)
    let unwatch: (() => void) | undefined
    void watchPosition(
      () => void runDetection(),
      () => {},
    ).then((stop) => {
      unwatch = stop
    })
    return () => {
      if (pollRef.current) clearInterval(pollRef.current)
      unwatch?.()
    }
  }, [permission, geofenced?.length, runDetection])

  /**
   * Mirror eligible buildings into OS geofences so arrivals fire even when
   * the app is fully closed. Only buildings where carried ("with me")
   * containers still need a transfer get a fence — no carried gear means no
   * fences and no false notifications.
   */
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return
    if (permission === 'denied' || permission === 'unknown') return
    if (!geofenced || !mobile || !allContainers || !rooms || !buildings) return

    const maps = buildLocationMaps(allContainers, rooms, buildings)
    const fences: GeofenceInput[] = []
    for (const b of geofenced) {
      if (b.latitude == null || b.longitude == null) continue
      const eligible = withMeEligibleForBuilding(mobile, b.id, maps)
      if (eligible.length === 0) continue
      const { title, body } = arrivalNotificationCopy(b.name, eligible)
      fences.push({
        id: b.id,
        label: b.name,
        latitude: b.latitude,
        longitude: b.longitude,
        radius: b.arrivalRadiusMeters ?? DEFAULT_ARRIVAL_RADIUS_METERS,
        notifyTitle: title,
        notifyBody: body,
      })
    }
    void ManticoreGeofence.syncGeofences({ fences }).catch(() => {
      // registration is best-effort; foreground polling still covers arrivals
    })
  }, [permission, geofenced, mobile, allContainers, rooms, buildings, carryingIds])

  const openArrivalForBuildingId = useCallback(
    async (buildingId: string) => {
      const building = await buildingsRepo.get(buildingId)
      if (building) openArrival(building, 'gps')
    },
    [openArrival],
  )

  /**
   * Native geofence arrivals: a foreground fence hit arrives as an `arrival`
   * event; a tapped background notification is consumed via
   * `getPendingArrival` on launch/resume.
   */
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return
    const consumePending = async () => {
      try {
        const { buildingId } = await ManticoreGeofence.getPendingArrival()
        if (buildingId) await openArrivalForBuildingId(buildingId)
      } catch {
        // plugin unavailable
      }
    }
    void consumePending()
    const sub = ManticoreGeofence.addListener('arrival', ({ buildingId }) => {
      // Clear the stored pending id so resume doesn't re-open the modal.
      void ManticoreGeofence.getPendingArrival().catch(() => {})
      void openArrivalForBuildingId(buildingId)
    })
    return () => {
      void sub.then((h) => h.remove())
    }
  }, [openArrivalForBuildingId])

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return
    const sub = App.addListener('appStateChange', ({ isActive }) => {
      if (!isActive) return
      void refreshPermission()
      void runDetection()
      void ManticoreGeofence.getPendingArrival()
        .then(({ buildingId }) => {
          if (buildingId) return openArrivalForBuildingId(buildingId)
        })
        .catch(() => {})
    })
    return () => {
      void sub.then((h) => h.remove())
    }
  }, [runDetection, refreshPermission, openArrivalForBuildingId])

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return
    void LocalNotifications.requestPermissions()
    const sub = LocalNotifications.addListener('localNotificationActionPerformed', (action) => {
      const buildingId = action.notification.extra?.buildingId as string | undefined
      if (buildingId) {
        void buildingsRepo.get(buildingId).then((b) => {
          if (b) openArrival(b, 'gps')
        })
      }
    })
    return () => {
      void sub.then((h) => h.remove())
    }
  }, [openArrival])

  const initialDismissed = useMemo(() => {
    if (!pending?.destination || pending.destination.ref.type !== 'building') {
      return undefined
    }
    const state = getBuildingArrivalState(pending.destination.ref.id)
    return new Set(state.sessionDismissedIds)
  }, [pending?.destination?.ref.id, pending?.destination?.ref.type])

  const value = useMemo(
    () => ({
      permissionMode: permission,
      refreshPermission,
      requestPermission,
      requestBackgroundPermission,
      openArrival,
      openArrivalAt,
      checkNow,
    }),
    [
      permission,
      refreshPermission,
      requestPermission,
      requestBackgroundPermission,
      openArrival,
      openArrivalAt,
      checkNow,
    ],
  )

  return (
    <ArrivalContext.Provider value={value}>
      {children}
      <ArrivalTransferModal
        open={pending !== null}
        onClose={() => setPending(null)}
        destination={pending?.destination ?? null}
        source={pending?.source ?? 'manual'}
        initialDismissed={initialDismissed}
      />
    </ArrivalContext.Provider>
  )
}
