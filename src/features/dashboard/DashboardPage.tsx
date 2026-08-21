import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Link, useNavigate } from 'react-router-dom'
import { db } from '@/db/database'
import { tagsRepo } from '@/db/repositories'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { PageLoader } from '@/components/ui/Spinner'
import {
  BoxIcon,
  BuildingIcon,
  ChevronRightIcon,
  CoinsIcon,
  PlusIcon,
  RadarIcon,
  RoomsIcon,
  ScanIcon,
  SearchIcon,
  SparkIcon,
  TransferIcon,
  MapPinIcon,
} from '@/components/ui/Icon'
import { formatCurrency } from '@/lib/format'
import { cn } from '@/lib/cn'
import { useObjectUrl } from '@/lib/useObjectUrl'

function CarriedAvatar({ container }: { container: Container }) {
  const url = useObjectUrl(container.photo)
  return (
    <span
      className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl text-xl"
      style={{ backgroundColor: `${container.color}1a` }}
    >
      {url ? (
        <img src={url} alt={container.label} className="h-full w-full object-cover" />
      ) : (
        containerEmoji(container.containerType)
      )}
    </span>
  )
}
import { useValuation } from '@/features/valuation/useValuation'
import { useCarrying } from '@/features/containers/carrying'
import { CloudProtectBanner } from '@/features/account/CloudProtectBanner'
import { isSurfaceEnabled } from '@/features/product/surface'
import { containerEmoji } from '@/features/containers/containerTypes'
import { LocationPicker } from '@/features/containers/LocationPicker'
import {
  buildLocationMaps,
  formatLocationPath,
  resolveContainerChain,
  resolveCurrentPlace,
} from '@/features/containers/location'
import type { Container, Item } from '@/types'

const STALE_DAYS = 90
const STALE_MS = STALE_DAYS * 24 * 60 * 60 * 1000

export function DashboardPage() {
  const navigate = useNavigate()
  const [pickingForItem, setPickingForItem] = useState(false)

  const items = useLiveQuery(() => db.items.toArray(), [])
  const containers = useLiveQuery(() => db.boxes.toArray(), [])
  const rooms = useLiveQuery(() => db.rooms.toArray(), [])
  const buildings = useLiveQuery(() => db.buildings.toArray(), [])
  const taggedIds = useLiveQuery(() => tagsRepo.taggedContainerIds(), [])
  const valuation = useValuation()
  const { carryingIds } = useCarrying()

  const maps = useMemo(
    () =>
      containers && rooms && buildings
        ? buildLocationMaps(containers, rooms, buildings)
        : null,
    [containers, rooms, buildings],
  )

  const perContainer = useMemo(() => {
    const counts: Record<string, number> = {}
    const values: Record<string, number> = {}
    for (const it of items ?? []) {
      counts[it.boxId] = (counts[it.boxId] ?? 0) + 1
      if (it.status == null || it.status === 'owned') {
        values[it.boxId] = (values[it.boxId] ?? 0) + (it.value ?? 0) * (it.quantity ?? 1)
      }
    }
    return { counts, values }
  }, [items])

  const totalAssets = useMemo(
    () => (items ?? []).reduce((sum, it) => sum + (it.quantity ?? 1), 0),
    [items],
  )

  const { lentCount, lentOverdue } = useMemo(() => {
    const lent = (items ?? []).filter((i) => i.lentTo)
    return {
      lentCount: lent.length,
      lentOverdue: lent.filter(
        (i) => i.lentDueAt != null && Date.parse(i.lentDueAt) < Date.now(),
      ).length,
    }
  }, [items])

  const carried = useMemo(() => {
    if (!containers || !maps) return []
    return containers
      .filter((c) => carryingIds.has(c.id))
      .map((c) => ({
        container: c,
        itemCount: perContainer.counts[c.id] ?? 0,
        value: perContainer.values[c.id] ?? 0,
        place: resolveCurrentPlace(c.id, maps),
      }))
  }, [containers, maps, carryingIds, perContainer])

  const locationEntries = useMemo(() => {
    if (!containers || !rooms || !buildings || !maps) return []
    const countInBuilding = (buildingId: string) =>
      containers.filter((c) =>
        resolveContainerChain(c.id, maps).some(
          (n) => n.type === 'building' && n.id === buildingId,
        ),
      ).length

    const countInRoom = (roomId: string) =>
      containers.filter((c) =>
        resolveContainerChain(c.id, maps).some((n) => n.type === 'room' && n.id === roomId),
      ).length

    const roomCountByBuilding: Record<string, number> = {}
    for (const room of rooms) {
      if (room.buildingId) {
        roomCountByBuilding[room.buildingId] = (roomCountByBuilding[room.buildingId] ?? 0) + 1
      }
    }

    const entries: LocationEntry[] = [
      ...buildings.map((b) => ({
        kind: 'building' as const,
        id: b.id,
        name: b.name,
        color: b.color,
        roomCount: roomCountByBuilding[b.id] ?? 0,
        containerCount: countInBuilding(b.id),
        href: `/buildings/${b.id}`,
      })),
      ...rooms
        .filter((r) => !r.buildingId)
        .map((r) => ({
          kind: 'room' as const,
          id: r.id,
          name: r.name,
          color: r.color,
          containerCount: countInRoom(r.id),
          href: `/rooms/${r.id}`,
        })),
    ]

    return entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
  }, [containers, rooms, buildings, maps])

  const suggestions = useMemo(() => {
    if (!containers || !items) return []
    const out: Suggestion[] = []
    const now = Date.now()

    if (carried.length > 0) {
      out.push({
        key: 'with-you',
        tone: 'brand',
        title: `${carried.length} container${carried.length === 1 ? '' : 's'} ${carried.length === 1 ? 'is' : 'are'} with you`,
        action: 'Transfer gear',
        onClick: () => navigate('/transfer'),
      })
    }

    const stale = containers.filter((c) => {
      const hasItems = (perContainer.counts[c.id] ?? 0) > 0
      if (!hasItems) return false
      const last = Date.parse(c.lastMovedAt ?? c.updatedAt ?? c.createdAt)
      return Number.isFinite(last) && now - last > STALE_MS
    })
    if (stale.length > 0) {
      out.push({
        key: 'stale',
        tone: 'amber',
        title: `${stale.length} container${stale.length === 1 ? '' : 's'} untouched in ${STALE_DAYS} days`,
        action: 'Review',
        onClick: () => navigate('/containers'),
      })
    }

    const unpriced = items.filter((it) => it.value == null || it.value <= 0).length
    if (unpriced > 0) {
      out.push({
        key: 'unpriced',
        tone: 'slate',
        title: `${unpriced} item${unpriced === 1 ? '' : 's'} have no value set`,
        action: 'Price them',
        onClick: () => navigate(isSurfaceEnabled('ai') ? '/appraise' : '/items'),
      })
    }

    // Soft tag upsell — keep Tags store available; not flashy chrome.
    if (taggedIds && containers.length >= 5) {
      const untagged = containers.filter((c) => !taggedIds.has(c.id)).length
      if (untagged >= 3) {
        out.push({
          key: 'tags',
          tone: 'slate',
          title: `${untagged} containers have no tag — tags make scanning faster`,
          action: 'See tags',
          onClick: () => navigate('/store'),
        })
      }
    }

    return out.slice(0, 3)
  }, [containers, items, carried, perContainer, taggedIds, navigate])

  const loading =
    items === undefined ||
    containers === undefined ||
    rooms === undefined ||
    buildings === undefined

  if (loading) return <PageLoader />

  const isEmpty = containers.length === 0 && buildings.length === 0 && items.length === 0

  return (
    <div className="flex flex-col gap-4 px-4 pb-6 pt-[max(env(safe-area-inset-top),0.75rem)]">
      <StatusHeader
        totalValue={valuation?.total ?? 0}
        totalAssets={totalAssets}
        containerCount={containers.length}
        withYouCount={carried.length}
      />

      {isSurfaceEnabled('playerCardFlashy') && (
        // Archived: PlayerCard / spin — import kept out of lean surface
        null
      )}

      <CloudProtectBanner />

      <SearchButton onClick={() => navigate('/find')} />

      <PrimaryActions
        onFind={() => navigate('/find')}
        onScan={() => navigate('/scan')}
        onAddItem={() => setPickingForItem(true)}
        onTransfer={() => navigate('/transfer')}
      />

      {lentCount > 0 && (
        <button
          type="button"
          onClick={() => navigate('/lending')}
          className="flex items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-left transition-colors active:bg-amber-100"
        >
          <span className="text-xl">📤</span>
          <span className="min-w-0 flex-1 text-sm text-amber-900">
            <span className="font-semibold">
              {lentCount} item{lentCount === 1 ? '' : 's'} lent out
            </span>
            {lentOverdue > 0 && (
              <span className="font-semibold text-red-600">
                {' '}· {lentOverdue} overdue
              </span>
            )}
          </span>
          <ChevronRightIcon className="shrink-0 text-amber-400" width={18} height={18} />
        </button>
      )}

      {isSurfaceEnabled('insuranceCard') && !isEmpty && (
        <InsuranceReadinessCard items={items} onOpen={() => navigate('/insurance')} />
      )}

      {isEmpty ? (
        <GettingStarted
          onAddItem={() => setPickingForItem(true)}
          onAddContainer={() => navigate('/containers/new')}
          onAddLocation={() => navigate('/buildings/new')}
          onOpenGuide={() => navigate('/guide')}
        />
      ) : (
        <>
          <WithYouCard
            carried={carried}
            onOpen={(c) => navigate(`/transfer?bag=${c.id}`)}
            onManage={() => navigate('/containers')}
            maps={maps}
          />
          <LocationsCard
            entries={locationEntries}
            onOpen={(href) => navigate(href)}
            onSeeAll={() => navigate('/buildings')}
            onAdd={() => navigate('/buildings/new')}
          />
          {suggestions.length > 0 && <SuggestionsCard suggestions={suggestions} />}
        </>
      )}

      <Modal
        open={pickingForItem}
        onClose={() => setPickingForItem(false)}
        title="Add item to which container?"
      >
        <LocationPicker
          value={null}
          allow={['container']}
          onChange={(ref) => {
            setPickingForItem(false)
            if (ref?.type === 'container') navigate(`/containers/${ref.id}?add=1`)
          }}
        />
      </Modal>
    </div>
  )
}

function StatusHeader({
  totalValue,
  totalAssets,
  containerCount,
  withYouCount,
}: {
  totalValue: number
  totalAssets: number
  containerCount: number
  withYouCount: number
}) {
  return (
    <Card className="overflow-hidden bg-gradient-to-br from-brand-600 to-brand-800 p-5 text-white shadow-md">
      <p className="text-xs font-medium uppercase tracking-wider text-brand-100">
        Manticore Asset Engine
      </p>
      <p className="mt-2 text-3xl font-bold tracking-tight">
        {formatCurrency(totalValue)}
      </p>
      <p className="text-xs text-brand-100">net worth tracked</p>
      <p className="mt-1 text-[11px] text-brand-200/90">
        Add items with a photo — AI names them, you correct if needed
      </p>

      <div className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-brand-50">
        <span className="font-semibold">{totalAssets.toLocaleString()}</span>
        <span className="text-brand-200">
          asset{totalAssets === 1 ? '' : 's'}
        </span>
        <span className="text-brand-300">·</span>
        <span className="font-semibold">{containerCount.toLocaleString()}</span>
        <span className="text-brand-200">
          container{containerCount === 1 ? '' : 's'}
        </span>
      </div>
      <div className="mt-1 text-sm text-brand-50">
        <span className="font-semibold">{withYouCount}</span>{' '}
        <span className="text-brand-200">
          mobile container{withYouCount === 1 ? '' : 's'} with you
        </span>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {isSurfaceEnabled('ai') && (
          <Link
            to="/appraise"
            className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1.5 text-xs font-bold text-white backdrop-blur transition-colors active:bg-white/25"
          >
            AI Appraiser
          </Link>
        )}
        {isSurfaceEnabled('visitTours') && (
          <Link
            to="/visit"
            className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1.5 text-xs font-bold text-white backdrop-blur transition-colors active:bg-white/25"
          >
            Visit a home
          </Link>
        )}
      </div>
    </Card>
  )
}

/**
 * The provenance nudge: a live "insurance readiness" meter. Fully documented
 * = photo + value + purchase record. Non-intrusive, but it quietly teaches
 * users that the ledger they're gamifying is a claim-ready asset dossier.
 */
function InsuranceReadinessCard({
  items,
  onOpen,
}: {
  items: Item[]
  onOpen: () => void
}) {
  const owned = items.filter((it) => it.status == null || it.status === 'owned')
  if (owned.length < 3) return null
  const documented = owned.filter(
    (it) => it.photo && it.value != null && (it.purchaseDate || it.receipt),
  ).length
  const pct = Math.round((documented / owned.length) * 100)
  const tone =
    pct >= 80 ? 'text-emerald-600' : pct >= 40 ? 'text-amber-600' : 'text-slate-500'
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex items-center gap-3 rounded-2xl border border-border bg-surface px-4 py-3 text-left shadow-sm transition-shadow active:shadow-none"
    >
      <span className="text-xl">🛡️</span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2">
          <span className="text-sm font-semibold text-slate-800">
            Insurance readiness
          </span>
          <span className={cn('text-sm font-bold', tone)}>{pct}%</span>
        </span>
        <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-surface-muted">
          <span
            className={cn(
              'block h-full rounded-full transition-all',
              pct >= 80 ? 'bg-emerald-500' : pct >= 40 ? 'bg-amber-500' : 'bg-slate-400',
            )}
            style={{ width: `${Math.max(pct, 3)}%` }}
          />
        </span>
        <span className="mt-1 block text-xs text-slate-400">
          {pct >= 100
            ? 'Claim-ready. Export your Insurance Package anytime.'
            : `${documented} of ${owned.length} items fully documented (photo + value + receipt)`}
        </span>
      </span>
      <ChevronRightIcon className="shrink-0 text-slate-300" width={18} height={18} />
    </button>
  )
}

function SearchButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-3 rounded-2xl border border-border bg-surface px-4 py-3.5 text-left shadow-sm transition-shadow active:shadow-none"
    >
      <SearchIcon width={20} height={20} className="shrink-0 text-brand-500" />
      <span className="flex-1 text-sm text-slate-400">Search anything you own…</span>
      <RadarIcon width={18} height={18} className="shrink-0 text-slate-300" />
    </button>
  )
}

function PrimaryActions({
  onFind,
  onScan,
  onAddItem,
  onTransfer,
}: {
  onFind: () => void
  onScan: () => void
  onAddItem: () => void
  onTransfer: () => void
}) {
  return (
    <div className="flex flex-col gap-3">
      <button
        type="button"
        onClick={onAddItem}
        className="flex w-full items-center gap-4 rounded-2xl border-2 border-brand-500 bg-brand-50 px-4 py-4 text-left transition-all active:scale-[0.99]"
      >
        <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-brand-600 text-white">
          <PlusIcon width={24} height={24} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-base font-bold text-slate-900">Add item</span>
          <span className="block text-xs text-slate-600">
            Photo → AI Identify → optional value → save to a box
          </span>
        </span>
      </button>
      <div className="grid grid-cols-3 gap-2">
        <ActionTile
          label="Find"
          sub="Search"
          icon={<RadarIcon width={20} height={20} />}
          onClick={onFind}
        />
        <ActionTile
          label="Scan"
          sub="QR / code"
          icon={<ScanIcon width={20} height={20} />}
          onClick={onScan}
        />
        <ActionTile
          label="Move"
          sub="Transfer"
          icon={<TransferIcon width={20} height={20} />}
          onClick={onTransfer}
        />
      </div>
    </div>
  )
}

function ActionTile({
  label,
  sub,
  icon,
  onClick,
}: {
  label: string
  sub: string
  icon: React.ReactNode
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex flex-col gap-1.5 rounded-2xl border border-border bg-surface p-3 text-left shadow-sm transition-all active:scale-[0.98] active:bg-surface-muted"
    >
      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
        {icon}
      </span>
      <span>
        <span className="block text-sm font-semibold text-slate-900">{label}</span>
        <span className="block text-[11px] text-slate-500">{sub}</span>
      </span>
    </button>
  )
}

interface CarriedEntry {
  container: Container
  itemCount: number
  value: number
  place: ReturnType<typeof resolveCurrentPlace>
}

function WithYouCard({
  carried,
  onOpen,
  onManage,
  maps,
}: {
  carried: CarriedEntry[]
  onOpen: (c: Container) => void
  onManage: () => void
  maps: ReturnType<typeof buildLocationMaps> | null
}) {
  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center justify-between px-1">
        <h2 className="text-sm font-semibold tracking-wide text-slate-500 uppercase">
          🎒 With you
        </h2>
        <button
          type="button"
          onClick={onManage}
          className="text-xs font-medium text-brand-600 active:text-brand-700"
        >
          Manage
        </button>
      </div>

      {carried.length === 0 ? (
        <Card className="p-4 text-sm text-slate-500">
          Nothing marked with you yet. Tap a backpack or bag on the{' '}
          <button
            type="button"
            onClick={onManage}
            className="font-medium text-brand-600 underline-offset-2 active:underline"
          >
            Containers
          </button>{' '}
          tab before you head out.
        </Card>
      ) : (
        <Card className="divide-y divide-border overflow-hidden">
          {carried.map(({ container, itemCount, value, place }) => {
            const lastSeen =
              place?.name ??
              (maps
                ? formatLocationPath(resolveContainerChain(container.id, maps)) ||
                  'No location'
                : 'No location')
            return (
              <button
                key={container.id}
                type="button"
                onClick={() => onOpen(container)}
                className="flex w-full items-center gap-3 p-3 text-left transition-colors active:bg-surface-muted"
              >
                <CarriedAvatar container={container} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-slate-900">
                    {container.label}
                  </span>
                  <span className="block truncate text-xs text-slate-500">
                    {itemCount} item{itemCount === 1 ? '' : 's'}
                    {value > 0 ? ` · ${formatCurrency(value)}` : ''}
                  </span>
                  <span className="mt-0.5 flex items-center gap-1 text-xs text-slate-400">
                    <MapPinIcon width={12} height={12} className="shrink-0" />
                    <span className="truncate">Last seen: {lastSeen}</span>
                  </span>
                </span>
                <ChevronRightIcon className="shrink-0 text-slate-300" />
              </button>
            )
          })}
        </Card>
      )}
    </section>
  )
}

type LocationEntry =
  | {
      kind: 'building'
      id: string
      name: string
      color: string
      roomCount: number
      containerCount: number
      href: string
    }
  | {
      kind: 'room'
      id: string
      name: string
      color: string
      containerCount: number
      href: string
    }

function LocationsCard({
  entries,
  onOpen,
  onSeeAll,
  onAdd,
}: {
  entries: LocationEntry[]
  onOpen: (href: string) => void
  onSeeAll: () => void
  onAdd: () => void
}) {
  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center justify-between px-1">
        <h2 className="text-sm font-semibold tracking-wide text-slate-500 uppercase">
          Locations
        </h2>
        {entries.length > 0 ? (
          <button
            type="button"
            onClick={onSeeAll}
            className="text-xs font-medium text-brand-600 active:text-brand-700"
          >
            See all
          </button>
        ) : null}
      </div>

      {entries.length === 0 ? (
        <Card className="flex flex-col gap-3 p-4">
          <p className="text-sm text-slate-500">
            Add a building or room to map where your containers live.
          </p>
          <Button
            size="sm"
            variant="secondary"
            className="self-start"
            leftIcon={<BuildingIcon width={16} height={16} />}
            onClick={onAdd}
          >
            Create location
          </Button>
        </Card>
      ) : (
        <Card className="divide-y divide-border overflow-hidden">
          {entries.map((entry) => (
            <button
              key={`${entry.kind}:${entry.id}`}
              type="button"
              onClick={() => onOpen(entry.href)}
              className="flex w-full items-center gap-3 p-3 text-left transition-colors active:bg-surface-muted"
            >
              <span
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white"
                style={{ backgroundColor: entry.color }}
              >
                {entry.kind === 'building' ? (
                  <BuildingIcon width={20} height={20} />
                ) : (
                  <RoomsIcon width={20} height={20} />
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium text-slate-900">{entry.name}</span>
                <span className="block truncate text-xs text-slate-500">
                  {entry.kind === 'building' ? (
                    <>
                      {entry.roomCount} room{entry.roomCount === 1 ? '' : 's'}
                      {' · '}
                      {entry.containerCount} container
                      {entry.containerCount === 1 ? '' : 's'}
                    </>
                  ) : (
                    <>
                      Standalone room · {entry.containerCount} container
                      {entry.containerCount === 1 ? '' : 's'}
                    </>
                  )}
                </span>
              </span>
              <ChevronRightIcon className="shrink-0 text-slate-300" />
            </button>
          ))}
        </Card>
      )}
    </section>
  )
}

interface Suggestion {
  key: string
  tone: 'brand' | 'amber' | 'slate'
  title: string
  action: string
  onClick: () => void
}

const SUGGESTION_TONES: Record<Suggestion['tone'], string> = {
  brand: 'bg-brand-50 text-brand-600',
  amber: 'bg-amber-50 text-amber-600',
  slate: 'bg-slate-100 text-slate-500',
}

function SuggestionsCard({ suggestions }: { suggestions: Suggestion[] }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="px-1 text-sm font-semibold tracking-wide text-slate-500 uppercase">
        Suggested
      </h2>
      <Card className="divide-y divide-border overflow-hidden">
        {suggestions.map((s) => (
          <button
            key={s.key}
            type="button"
            onClick={s.onClick}
            className="flex w-full items-center gap-3 p-3 text-left transition-colors active:bg-surface-muted"
          >
            <span
              className={cn(
                'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl',
                SUGGESTION_TONES[s.tone],
              )}
            >
              {s.tone === 'slate' ? (
                <CoinsIcon width={18} height={18} />
              ) : (
                <SparkIcon width={18} height={18} />
              )}
            </span>
            <span className="min-w-0 flex-1 text-sm font-medium text-slate-800">
              {s.title}
            </span>
            <span className="shrink-0 text-xs font-semibold text-brand-600">
              {s.action}
            </span>
          </button>
        ))}
      </Card>
    </section>
  )
}

function GettingStarted({
  onAddItem,
  onAddContainer,
  onAddLocation,
  onOpenGuide,
}: {
  onAddItem: () => void
  onAddContainer: () => void
  onAddLocation: () => void
  onOpenGuide: () => void
}) {
  return (
    <Card className="flex flex-col gap-4 p-5">
      <div className="flex items-center gap-3">
        <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
          <SparkIcon width={22} height={22} />
        </span>
        <div>
          <p className="font-semibold text-slate-900">Start your inventory</p>
          <p className="text-xs text-slate-500">
            Make a box, then photo items into it. Net worth builds as you go.
          </p>
        </div>
      </div>
      <div className="flex flex-col gap-2">
        <Button block leftIcon={<BoxIcon width={18} height={18} />} onClick={onAddContainer}>
          1. Create a container
        </Button>
        <Button
          block
          variant="secondary"
          leftIcon={<PlusIcon width={18} height={18} />}
          onClick={onAddItem}
        >
          2. Add your first item
        </Button>
        <Button
          block
          variant="ghost"
          leftIcon={<BuildingIcon width={18} height={18} />}
          onClick={onAddLocation}
        >
          Optional: add a location
        </Button>
        <Button block variant="ghost" onClick={onOpenGuide}>
          How does this work?
        </Button>
      </div>
    </Card>
  )
}
