import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Link, useNavigate } from 'react-router-dom'
import { db } from '@/db/database'
import { containersRepo } from '@/db/repositories'
import type { Container } from '@/types'
import { TopBar } from '@/components/layout/TopBar'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { EmptyState } from '@/components/ui/EmptyState'
import { PageLoader } from '@/components/ui/Spinner'
import { ChevronRightIcon, PlusIcon, TruckIcon } from '@/components/ui/Icon'
import { usePro } from '@/features/pro/ProContext'
import { useCapacity } from '@/features/pro/useCapacity'
import { containerEmoji } from '@/features/containers/containerTypes'
import {
  buildLocationMaps,
  formatLocationPath,
  resolveContainerChain,
} from '@/features/containers/location'

/** Vehicles are containers with type VEHICLE — cars, boats, trailers, etc. */
export function VehiclesListPage() {
  const navigate = useNavigate()
  const { openPaywall } = usePro()
  const { atLimit } = useCapacity()
  const [query, setQuery] = useState('')

  const containers = useLiveQuery(() => containersRepo.list())
  const rooms = useLiveQuery(() => db.rooms.toArray())
  const buildings = useLiveQuery(() => db.buildings.toArray())

  const maps = useMemo(
    () =>
      containers && rooms && buildings
        ? buildLocationMaps(containers, rooms, buildings)
        : null,
    [containers, rooms, buildings],
  )

  const vehicles = useMemo(() => {
    if (!containers) return []
    const q = query.trim().toLowerCase()
    return containers
      .filter((c) => c.containerType === 'VEHICLE')
      .filter(
        (c) =>
          !q ||
          c.label.toLowerCase().includes(q) ||
          c.code.toLowerCase().includes(q) ||
          (c.description?.toLowerCase().includes(q) ?? false),
      )
      .sort((a, b) => a.label.localeCompare(b.label))
  }, [containers, query])

  const pathFor = (id: string) =>
    maps ? formatLocationPath(resolveContainerChain(id, maps)) : ''

  const createVehicle = () => {
    if (atLimit('containers')) openPaywall('capacity')
    else navigate('/containers/new?type=VEHICLE')
  }

  if (containers === undefined || rooms === undefined || buildings === undefined) {
    return <PageLoader />
  }

  return (
    <>
      <TopBar
        title="Vehicles"
        subtitle={`${vehicles.length} registered`}
        actions={
          <button
            type="button"
            aria-label="Add vehicle"
            onClick={createVehicle}
            className="flex h-10 w-10 items-center justify-center rounded-full text-brand-600 hover:bg-brand-50 active:bg-brand-100"
          >
            <PlusIcon width={22} height={22} />
          </button>
        }
      />

      <div className="sticky top-[3.75rem] z-20 border-b border-border bg-canvas/95 px-4 pb-3 pt-2 backdrop-blur-sm">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search vehicles…"
          className="w-full rounded-2xl border border-border bg-surface px-4 py-3 text-sm shadow-sm focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-100"
        />
      </div>

      {vehicles.length === 0 ? (
        <EmptyState
          icon={<TruckIcon width={40} height={40} className="text-slate-300" />}
          title={query ? 'No matching vehicles' : 'No vehicles yet'}
          description={
            query
              ? 'Try a different search term.'
              : 'Track cars, boats, trailers, and anything that moves between locations.'
          }
          action={
            !query ? (
              <Button leftIcon={<PlusIcon width={18} height={18} />} onClick={createVehicle}>
                Add vehicle
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="flex flex-col gap-2 p-4">
          {vehicles.map((vehicle) => (
            <VehicleRow key={vehicle.id} vehicle={vehicle} path={pathFor(vehicle.id)} />
          ))}
        </div>
      )}
    </>
  )
}

function VehicleRow({ vehicle, path }: { vehicle: Container; path: string }) {
  return (
    <Link to={`/containers/${vehicle.id}`}>
      <Card className="flex items-center gap-4 p-4 transition-colors active:bg-surface-muted">
        <span
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-2xl"
          style={{ backgroundColor: `${vehicle.color}1a` }}
        >
          {containerEmoji(vehicle.containerType)}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium text-slate-900">{vehicle.label}</p>
          <p className="truncate text-sm text-slate-500">{path || 'No location'}</p>
          <p className="truncate font-mono text-[10px] text-slate-400">{vehicle.code}</p>
        </div>
        <ChevronRightIcon className="shrink-0 text-slate-300" />
      </Card>
    </Link>
  )
}
