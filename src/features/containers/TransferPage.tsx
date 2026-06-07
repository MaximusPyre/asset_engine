import { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { db } from '@/db/database'
import { containersRepo } from '@/db/repositories'
import { TopBar } from '@/components/layout/TopBar'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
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
    const bag = params.get('bag')
    if (b && !location) setLocation({ type: 'building', id: b })
    if (bag && !bagId) setBagId(bag)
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

  return (
    <>
      <TopBar title="Transfer" subtitle="Move gear between place and bag" back />

      <div className="flex flex-col gap-4 p-4">
        <Card className="flex flex-col gap-3 p-4">
          <button
            type="button"
            onClick={() => setPickingLocation(true)}
            className="flex items-center gap-3 rounded-xl border border-border bg-surface-muted p-3 text-left active:bg-white"
          >
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white">
              <BuildingIcon width={20} height={20} className="text-brand-600" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-xs text-slate-500">At location</span>
              <span className="block truncate font-semibold text-slate-900">
                {location ? locationTitle : 'Choose building or room…'}
              </span>
            </span>
            <ChevronRightIcon className="shrink-0 text-slate-300" />
          </button>

          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
              Mobile container
            </p>
            {!mobile?.length ? (
              <p className="text-sm text-slate-500">
                Create a mobile container (backpack, bag, vehicle) first.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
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
          </div>
        </Card>

        {location && bag && maps ? (
          <InventoryTransferPanel
            locationTitle={locationTitle}
            bag={bag}
            stashContainerId={stashId}
            stashOptions={stashOptions}
            onStashChange={setStashId}
          />
        ) : (
          <p className="text-center text-sm text-slate-400">
            Pick a location and a bag to open the transfer window.
          </p>
        )}

        {bag && (
          <Button
            variant="ghost"
            block
            className="text-slate-500"
            onClick={() => {
              setCarrying(bag.id, false)
              navigate('/containers')
            }}
          >
            Mark {bag.label} not with me
          </Button>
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
    </>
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
        'flex items-center gap-2 rounded-full border-2 px-3 py-2 text-sm font-medium',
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
