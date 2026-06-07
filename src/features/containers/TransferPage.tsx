import { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { db } from '@/db/database'
import { containersRepo } from '@/db/repositories'
import { TopBar } from '@/components/layout/TopBar'
import { Card } from '@/components/ui/Card'
import { Modal } from '@/components/ui/Modal'
import { cn } from '@/lib/cn'
import { BuildingIcon, ChevronRightIcon } from '@/components/ui/Icon'
import { containerEmoji } from './containerTypes'
import { LocationPicker } from './LocationPicker'
import { InventoryTransferPanel } from './InventoryTransferPanel'
import {
  buildingIdForRef,
  stashContainersAtBuilding,
} from './transferUtils'
import { buildLocationMaps } from './location'
import { setCarrying } from './carrying'
import type { Container, Id, LocationRef } from '@/types'

export function TransferPage() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [location, setLocation] = useState<LocationRef | null>(null)
  const [bagId, setBagId] = useState<Id | null>(null)
  const [stashId, setStashId] = useState<Id | null>(null)
  const [pickingLocation, setPickingLocation] = useState(false)

  const containers = useLiveQuery(() => db.boxes.toArray(), [])
  const rooms = useLiveQuery(() => db.rooms.toArray(), [])
  const buildings = useLiveQuery(() => db.buildings.toArray(), [])
  const mobile = useLiveQuery(() => containersRepo.listMobile(), [])

  const maps = useMemo(
    () =>
      containers && rooms && buildings
        ? buildLocationMaps(containers, rooms, buildings)
        : null,
    [containers, rooms, buildings],
  )

  const buildingId = location ? buildingIdForRef(location, rooms ?? []) : undefined

  const stashOptions = useMemo(() => {
    if (!buildingId || !containers || !rooms) return []
    return stashContainersAtBuilding(buildingId, containers, rooms)
  }, [buildingId, containers, rooms])

  const bag = mobile?.find((c) => c.id === bagId)

  const locationTitle = useMemo(() => {
    if (!location) return 'Location'
    if (location.type === 'building') {
      return buildings?.find((b) => b.id === location.id)?.name ?? 'Building'
    }
    if (location.type === 'room') {
      return rooms?.find((r) => r.id === location.id)?.name ?? 'Room'
    }
    return containers?.find((c) => c.id === location.id)?.label ?? 'Place'
  }, [location, buildings, rooms, containers])

  useEffect(() => {
    const b = params.get('building')
    const bagParam = params.get('bag')
    if (b && !location) setLocation({ type: 'building', id: b })
    if (bagParam && !bagId) setBagId(bagParam)
  }, [params, location, bagId])

  useEffect(() => {
    if (stashOptions.length === 0) {
      setStashId(null)
      return
    }
    if (!stashId || !stashOptions.some((c) => c.id === stashId)) {
      setStashId(stashOptions[0]!.id)
    }
  }, [stashOptions, stashId])

  const ready = Boolean(location && bag && maps)

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      <TopBar title="Transfer" subtitle="Move gear between place and bag" back />

      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden px-4 pb-2 pt-1">
        <Card className="flex shrink-0 flex-col gap-2.5 p-3">
          <button
            type="button"
            onClick={() => setPickingLocation(true)}
            className="flex items-center gap-2.5 rounded-xl border border-border bg-surface-muted p-2.5 text-left active:bg-white"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white">
              <BuildingIcon width={18} height={18} className="text-brand-600" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[10px] text-slate-500">At location</span>
              <span className="block truncate text-sm font-semibold text-slate-900">
                {location ? locationTitle : 'Choose building or room…'}
              </span>
            </span>
            <ChevronRightIcon className="shrink-0 text-slate-300" width={16} height={16} />
          </button>

          {!mobile?.length ? (
            <p className="text-xs text-slate-500">
              Create a mobile container (backpack, bag, vehicle) first.
            </p>
          ) : (
            <div className="flex gap-1.5 overflow-x-auto pb-0.5">
              {mobile.map((c) => (
                <BagChip
                  key={c.id}
                  container={c}
                  active={bagId === c.id}
                  onClick={() => setBagId(c.id)}
                />
              ))}
            </div>
          )}

          {bag && (
            <button
              type="button"
              onClick={() => {
                setCarrying(bag.id, false)
                navigate('/containers')
              }}
              className="text-left text-xs text-slate-400 underline-offset-2 active:text-slate-600 active:underline"
            >
              Mark {bag.label} not with me
            </button>
          )}
        </Card>

        {ready ? (
          <InventoryTransferPanel
            fillHeight
            locationTitle={locationTitle}
            bag={bag!}
            stashContainerId={stashId}
            stashOptions={stashOptions}
            onStashChange={setStashId}
          />
        ) : (
          <p className="shrink-0 py-6 text-center text-sm text-slate-400">
            Pick a location and a bag to open the transfer window.
          </p>
        )}
      </div>

      <Modal open={pickingLocation} onClose={() => setPickingLocation(false)} title="Choose location">
        <LocationPicker
          value={location}
          allow={['building', 'room']}
          onChange={(ref) => {
            setLocation(ref)
            setPickingLocation(false)
          }}
        />
      </Modal>
    </div>
  )
}

function BagChip({
  container,
  active,
  onClick,
}: {
  container: Container
  active: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex shrink-0 items-center gap-1.5 rounded-full border-2 px-2.5 py-1.5 text-xs font-medium',
        active
          ? 'border-brand-500 bg-brand-500 text-white'
          : 'border-border bg-white text-slate-700',
      )}
    >
      <span>{containerEmoji(container.containerType)}</span>
      {container.label}
    </button>
  )
}
