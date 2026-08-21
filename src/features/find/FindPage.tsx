import { useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { db } from '@/db/database'
import { isSurfaceEnabled } from '@/features/product/surface'
import { TopBar } from '@/components/layout/TopBar'
import { Card } from '@/components/ui/Card'
import { PageLoader } from '@/components/ui/Spinner'
import { MapPinIcon, SearchIcon } from '@/components/ui/Icon'
import { formatCurrency } from '@/lib/format'
import { useObjectUrl } from '@/lib/useObjectUrl'
import { containerEmoji } from '@/features/containers/containerTypes'
import { useCarrying } from '@/features/containers/carrying'
import {
  buildLocationMaps,
  formatLocationPath,
  resolveContainerPath,
  resolveItemPath,
  type LocationMaps,
} from '@/features/containers/location'
import {
  groupFixturesByRoom,
  spatialHint,
} from '@/features/mapping/relativeLocation'
import { buildingWorldWalkPath } from '@/features/buildings/worldWalkNav'
import type { Container, Fixture, Id, Item } from '@/types'

const MAX_RESULTS = 40

export function FindPage() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const [query, setQuery] = useState(params.get('q') ?? '')
  const inputRef = useRef<HTMLInputElement>(null)

  const items = useLiveQuery(() => db.items.toArray(), [])
  const containers = useLiveQuery(() => db.boxes.toArray(), [])
  const rooms = useLiveQuery(() => db.rooms.toArray(), [])
  const buildings = useLiveQuery(() => db.buildings.toArray(), [])
  const fixtures = useLiveQuery(() => db.fixtures.toArray(), [])
  const { carryingIds } = useCarrying()

  const maps = useMemo(
    () =>
      containers && rooms && buildings
        ? buildLocationMaps(containers, rooms, buildings)
        : null,
    [containers, rooms, buildings],
  )

  const fixturesByRoom = useMemo(
    () => groupFixturesByRoom(fixtures ?? []),
    [fixtures],
  )

  useEffect(() => {
    const q = query.trim()
    setParams(q ? { q } : {}, { replace: true })
  }, [query, setParams])

  const q = query.trim().toLowerCase()

  const itemResults = useMemo(() => {
    if (!items || !q) return []
    return items
      .filter(
        (it) =>
          it.name.toLowerCase().includes(q) ||
          (it.notes?.toLowerCase().includes(q) ?? false),
      )
      .slice(0, MAX_RESULTS)
  }, [items, q])

  const containerResults = useMemo(() => {
    if (!containers || !q) return []
    return containers
      .filter(
        (c) =>
          c.label.toLowerCase().includes(q) ||
          c.code.toLowerCase().includes(q) ||
          (c.description?.toLowerCase().includes(q) ?? false),
      )
      .slice(0, MAX_RESULTS)
  }, [containers, q])

  const carried = useMemo(
    () => (containers ?? []).filter((c) => carryingIds.has(c.id)),
    [containers, carryingIds],
  )

  const vehicles = useMemo(
    () => (containers ?? []).filter((c) => c.containerType === 'VEHICLE'),
    [containers],
  )

  const loading =
    items === undefined ||
    containers === undefined ||
    rooms === undefined ||
    buildings === undefined

  const hasQuery = q.length > 0
  const noResults = hasQuery && itemResults.length === 0 && containerResults.length === 0

  return (
    <>
      <TopBar title="Find" subtitle="Do I have it, and where is it?" />

      <div className="sticky top-[3.75rem] z-20 border-b border-border bg-canvas/95 px-4 pb-3 pt-2 backdrop-blur-sm">
        <div className="relative">
          <SearchIcon
            width={20}
            height={20}
            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-brand-500"
          />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search anything you own…"
            className="w-full rounded-2xl border border-border bg-surface py-3.5 pl-11 pr-10 text-sm shadow-sm focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-100"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-slate-400 active:bg-slate-100"
            >
              ✕
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <PageLoader />
      ) : !hasQuery ? (
        <EmptyFind
          carried={carried}
          vehicles={vehicles}
          maps={maps}
          items={items ?? []}
          onOpenContainer={(id) => navigate(`/containers/${id}`)}
        />
      ) : noResults ? (
        <div className="p-10 text-center">
          <p className="text-sm font-medium text-slate-600">No matches for “{query}”.</p>
          <p className="mt-1 text-xs text-slate-400">
            Try a different word, or scan a container's QR code.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-5 p-4">
          {itemResults.length > 0 && maps && (
            <section className="flex flex-col gap-2">
              <SectionHeader label="Items" count={itemResults.length} />
              <Card className="divide-y divide-border overflow-hidden">
                {itemResults.map((item) => (
                  <ItemResultRow
                    key={item.id}
                    item={item}
                    maps={maps}
                    fixturesByRoom={fixturesByRoom}
                    onClick={() =>
                      item.boxId
                        ? navigate(`/containers/${item.boxId}?item=${item.id}`)
                        : item.roomId
                          ? navigate(`/rooms/${item.roomId}`)
                          : undefined
                    }
                    onGuide={item.boxId ? () => navigate(`/locate/${item.boxId}`) : undefined}
                    onWalk={(roomId) => {
                      const room = maps.rooms.get(roomId)
                      if (room?.buildingId) {
                        navigate(buildingWorldWalkPath(room.buildingId), {
                          state: { spawn: { roomId, find: item.id } },
                        })
                      } else {
                        navigate(`/rooms/${roomId}/walk?find=${item.id}`)
                      }
                    }}
                  />
                ))}
              </Card>
            </section>
          )}

          {containerResults.length > 0 && maps && (
            <section className="flex flex-col gap-2">
              <SectionHeader label="Containers" count={containerResults.length} />
              <Card className="divide-y divide-border overflow-hidden">
                {containerResults.map((c) => (
                  <ContainerResultRow
                    key={c.id}
                    container={c}
                    maps={maps}
                    fixturesByRoom={fixturesByRoom}
                    onClick={() => navigate(`/containers/${c.id}`)}
                    onGuide={() => navigate(`/locate/${c.id}`)}
                  />
                ))}
              </Card>
            </section>
          )}
        </div>
      )}
    </>
  )
}

function SectionHeader({ label, count }: { label: string; count: number }) {
  return (
    <h2 className="px-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
      {label} <span className="text-slate-400">({count})</span>
    </h2>
  )
}

function ItemResultRow({
  item,
  maps,
  fixturesByRoom,
  onClick,
  onGuide,
  onWalk,
}: {
  item: Item
  maps: LocationMaps
  fixturesByRoom: Map<Id, Fixture[]>
  onClick: () => void
  onGuide?: () => void
  /** Open the room walkthrough with this item beaconed. */
  onWalk?: (roomId: string) => void
}) {
  const url = useObjectUrl(item.modelIcon ?? item.photo)
  const looseRoom = item.roomId ? maps.rooms.get(item.roomId) : undefined
  const path = looseRoom
    ? `${looseRoom.name} · placed ${
        item.surface === 'under' ? 'under furniture' : item.surface === 'on' ? 'on furniture' : 'on the floor'
      }`
    : formatLocationPath(resolveItemPath(item.boxId, maps))
  const hint = item.boxId ? spatialHint(item.boxId, maps, fixturesByRoom) : null
  const lineValue = (item.value ?? 0) * (item.quantity ?? 1)
  // Which room would a 3D walkthrough open in?
  const walkRoomId =
    item.roomId ??
    resolveItemPath(item.boxId, maps).find((n) => n.type === 'room')?.id

  return (
    <div className="flex w-full items-stretch">
    <button
      type="button"
      onClick={onClick}
      className="flex min-w-0 flex-1 items-center gap-3 p-3 text-left transition-colors active:bg-surface-muted"
    >
      <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-surface-muted">
        {url ? (
          <img src={url} alt="" className="h-full w-full object-cover" />
        ) : (
          <span className="text-lg font-bold text-slate-400">
            {item.name.charAt(0).toUpperCase()}
          </span>
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2">
          <span className="truncate font-medium text-slate-900">{item.name}</span>
          {item.quantity > 1 && (
            <span className="shrink-0 text-xs text-slate-400">×{item.quantity}</span>
          )}
        </span>
        <span className="mt-0.5 flex items-center gap-1 text-xs text-slate-500">
          <MapPinIcon width={12} height={12} className="shrink-0 text-brand-500" />
          <span className="truncate">{path || 'No location'}</span>
        </span>
        {hint && (
          <span className="mt-0.5 block truncate text-xs font-medium text-emerald-600">
            {hint}
          </span>
        )}
      </span>
      {lineValue > 0 && (
        <span className="shrink-0 text-xs font-semibold text-slate-600">
          {formatCurrency(lineValue)}
        </span>
      )}
    </button>
    {hint && onGuide && (
      <button
        type="button"
        onClick={onGuide}
        aria-label="Guide me to this item"
        className="flex w-12 shrink-0 items-center justify-center border-l border-border text-xl transition-colors active:bg-brand-50"
      >
        🧭
      </button>
    )}
    {walkRoomId && onWalk && (
      <button
        type="button"
        onClick={() => onWalk(walkRoomId)}
        aria-label="Show me in the 3D room"
        className="flex w-12 shrink-0 items-center justify-center border-l border-border text-xl transition-colors active:bg-emerald-50"
      >
        🎯
      </button>
    )}
    </div>
  )
}

function ContainerResultRow({
  container,
  maps,
  fixturesByRoom,
  onClick,
  onGuide,
}: {
  container: Container
  maps: LocationMaps
  fixturesByRoom?: Map<Id, Fixture[]>
  onClick: () => void
  onGuide?: () => void
}) {
  const chain = resolveContainerPath(container.id, maps).slice(1)
  const path = formatLocationPath(chain)
  const hint = fixturesByRoom
    ? spatialHint(container.id, maps, fixturesByRoom)
    : null

  return (
    <div className="flex w-full items-stretch">
    <button
      type="button"
      onClick={onClick}
      className="flex min-w-0 flex-1 items-center gap-3 p-3 text-left transition-colors active:bg-surface-muted"
    >
      <span
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-xl"
        style={{ backgroundColor: `${container.color}1a` }}
      >
        {containerEmoji(container.containerType)}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <span className="truncate font-medium text-slate-900">{container.label}</span>
          <span className="shrink-0 font-mono text-[10px] text-slate-400">
            {container.code}
          </span>
        </span>
        <span className="mt-0.5 flex items-center gap-1 text-xs text-slate-500">
          <MapPinIcon width={12} height={12} className="shrink-0 text-brand-500" />
          <span className="truncate">{path || 'No location'}</span>
        </span>
        {hint && (
          <span className="mt-0.5 block truncate text-xs font-medium text-emerald-600">
            {hint}
          </span>
        )}
      </span>
    </button>
    {hint && onGuide && (
      <button
        type="button"
        onClick={onGuide}
        aria-label="Guide me to this container"
        className="flex w-12 shrink-0 items-center justify-center border-l border-border text-xl transition-colors active:bg-brand-50"
      >
        🧭
      </button>
    )}
    </div>
  )
}

function EmptyFind({
  carried,
  vehicles,
  maps,
  items,
  onOpenContainer,
}: {
  carried: Container[]
  vehicles: Container[]
  maps: LocationMaps | null
  items: Item[]
  onOpenContainer: (id: string) => void
}) {
  const navigate = useNavigate()

  // Lent items needing attention, then the newest additions.
  const lentOut = items.filter((it) => it.lentTo)
  const recent = [...items]
    .filter((it) => it.status == null || it.status === 'owned')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 6)

  return (
    <div className="flex flex-col gap-5 p-4">
      {carried.length > 0 && maps && (
        <section className="flex flex-col gap-2">
          <SectionHeader label="With you" count={carried.length} />
          <Card className="divide-y divide-border overflow-hidden">
            {carried.map((c) => (
              <ContainerResultRow
                key={c.id}
                container={c}
                maps={maps}
                onClick={() => onOpenContainer(c.id)}
              />
            ))}
          </Card>
        </section>
      )}

      {isSurfaceEnabled('vehiclesNav') && vehicles.length > 0 && maps && (
        <section className="flex flex-col gap-2">
          <SectionHeader label="Your vehicles" count={vehicles.length} />
          <Card className="divide-y divide-border overflow-hidden">
            {vehicles.slice(0, 8).map((c) => (
              <ContainerResultRow
                key={c.id}
                container={c}
                maps={maps}
                onClick={() => onOpenContainer(c.id)}
                onGuide={() => navigate(`/locate/${c.id}`)}
              />
            ))}
          </Card>
          {vehicles.length > 8 && (
            <button
              type="button"
              onClick={() => navigate('/vehicles')}
              className="text-center text-xs font-semibold text-brand-600"
            >
              See all {vehicles.length} vehicles →
            </button>
          )}
        </section>
      )}

      {/* Quick jumps — Find is the "where is it" hub, so surface the tools. */}
      <div className="grid grid-cols-2 gap-2">
        {(
          [
            ['📷 Scan a code', '/scan', true],
            ['🧺 All items', '/items', true],
            ['🚚 Vehicles', '/vehicles', isSurfaceEnabled('vehiclesNav')],
            ['🌍 Visit a home', '/visit', isSurfaceEnabled('visitTours')],
            ['📤 Lending ledger', '/lending', true],
            ['🤖 AI appraiser', '/appraise', isSurfaceEnabled('ai')],
          ] as const
        )
          .filter((row) => row[2])
          .map(([label, to]) => (
          <button
            key={to}
            type="button"
            onClick={() => navigate(to)}
            className="rounded-xl border border-border bg-white px-3 py-2.5 text-left text-xs font-semibold text-slate-700 active:bg-surface-muted"
          >
            {label}
          </button>
        ))}
      </div>

      {lentOut.length > 0 && maps && (
        <section className="flex flex-col gap-2">
          <SectionHeader label="Out on loan" count={lentOut.length} />
          <Card className="divide-y divide-border overflow-hidden">
            {lentOut.slice(0, 5).map((it) => (
              <button
                key={it.id}
                type="button"
                onClick={() => navigate(`/containers/${it.boxId}?item=${it.id}`)}
                className="flex w-full items-center gap-3 px-4 py-3 text-left active:bg-surface-muted"
              >
                <span className="text-lg">📤</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-slate-800">
                    {it.name}
                  </span>
                  <span className="block truncate text-xs text-slate-400">
                    with {it.lentTo}
                  </span>
                </span>
              </button>
            ))}
          </Card>
        </section>
      )}

      {recent.length > 0 && maps ? (
        <section className="flex flex-col gap-2">
          <SectionHeader label="Recently added" count={recent.length} />
          <Card className="divide-y divide-border overflow-hidden">
            {recent.map((it) => (
              <ItemResultRow
                key={it.id}
                item={it}
                maps={maps}
                fixturesByRoom={new Map()}
                onClick={() =>
                  it.boxId
                    ? navigate(`/containers/${it.boxId}?item=${it.id}`)
                    : it.roomId
                      ? navigate(`/rooms/${it.roomId}`)
                      : undefined
                }
                onGuide={it.boxId ? () => navigate(`/locate/${it.boxId}`) : undefined}
                onWalk={(roomId) => {
                  const room = maps?.rooms.get(roomId)
                  if (room?.buildingId) {
                    navigate(buildingWorldWalkPath(room.buildingId), {
                      state: { spawn: { roomId, find: it.id } },
                    })
                  } else {
                    navigate(`/rooms/${roomId}/walk?find=${it.id}`)
                  }
                }}
              />
            ))}
          </Card>
        </section>
      ) : (
        <Card className="flex flex-col items-center gap-2 p-8 text-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-50 text-brand-600">
            <SearchIcon width={28} height={28} />
          </span>
          <p className="text-sm font-medium text-slate-700">Search everything you own</p>
          <p className="max-w-xs text-xs text-slate-400">
            Find any item or container by name, code, or notes — and see exactly
            where it lives.
          </p>
        </Card>
      )}
    </div>
  )
}
