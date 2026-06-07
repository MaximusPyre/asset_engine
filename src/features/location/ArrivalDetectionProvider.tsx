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
import { GPS_POLL_INTERVAL_MS } from './config'
import type { Building } from '@/types'

interface PendingArrival {
  destination: ArrivalDestination
  source: 'gps' | 'manual'
}

interface ArrivalContextValue {
  permissionMode: LocationPermissionMode
  refreshPermission: () => Promise<void>
  requestPermission: () => Promise<void>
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
  const pollRef = useRef<ReturnType<typeof setInterval> | undefined>(undefined)
  const handlingRef = useRef(false)

  const refreshPermission = useCallback(async () => {
    const status = await checkLocationPermission()
    setPermission(permissionMode(status))
  }, [])

  const requestPermission = useCallback(async () => {
    const status = await requestLocationPermission()
    setPermission(permissionMode(status))
  }, [])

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

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return
    const sub = App.addListener('appStateChange', ({ isActive }) => {
      if (isActive) void runDetection()
    })
    return () => {
      void sub.then((h) => h.remove())
    }
  }, [runDetection])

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
      openArrival,
      openArrivalAt,
      checkNow,
    }),
    [permission, refreshPermission, requestPermission, openArrival, openArrivalAt, checkNow],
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
