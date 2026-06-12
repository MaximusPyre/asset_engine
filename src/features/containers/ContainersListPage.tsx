import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Link, useNavigate } from 'react-router-dom'
import { db } from '@/db/database'
import { containersRepo } from '@/db/repositories'
import type { Container } from '@/types'
import { TopBar } from '@/components/layout/TopBar'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { EmptyState } from '@/components/ui/EmptyState'
import { PageLoader } from '@/components/ui/Spinner'
import {
  BoxIcon,
  ChevronRightIcon,
  GridIcon,
  ListIcon,
  LockIcon,
  PlusIcon,
  SearchIcon,
  TransferIcon,
  TruckIcon,
} from '@/components/ui/Icon'
import { cn } from '@/lib/cn'
import { formatCurrency } from '@/lib/format'
import { useObjectUrl } from '@/lib/useObjectUrl'
import { usePersistentState } from '@/lib/usePersistentState'
import { useValuation } from '@/features/valuation/useValuation'
import { usePro } from '@/features/pro/ProContext'
import { useCapacity } from '@/features/pro/useCapacity'
import { containerEmoji } from './containerTypes'
import {
  buildLocationMaps,
  formatLocationPath,
  resolveContainerChain,
} from './location'
import { ArrivalModal } from './ArrivalModal'
import { WithMePanel } from './WithMePanel'
import { useCarrying } from './carrying'

export function ContainersListPage() {
  const navigate = useNavigate()
  const { isPro, openPaywall } = usePro()
  const { atLimit } = useCapacity()
  const [query, setQuery] = useState('')
  const [view, setView] = usePersistentState<'grid' | 'list'>('containersView', 'grid')
  const [arrivalOpen, setArrivalOpen] = useState(false)

  const createContainer = () => {
    if (atLimit('containers')) openPaywall('capacity')
    else navigate('/containers/new')
  }

  const containers = useLiveQuery(() => containersRepo.list())
  const rooms = useLiveQuery(() => db.rooms.toArray())
  const buildings = useLiveQuery(() => db.buildings.toArray())
  const valuation = useValuation()
  const itemIndex = useLiveQuery(async () => {
    const items = await db.items.toArray()
    const counts: Record<string, number> = {}
    const names: Record<string, string[]> = {}
    const photos: Record<string, Blob> = {}
    for (const item of items) {
      counts[item.boxId] = (counts[item.boxId] ?? 0) + 1
      ;(names[item.boxId] ??= []).push(item.name.toLowerCase())
      if (item.photo && !photos[item.boxId]) photos[item.boxId] = item.photo
    }
    return { counts, names, photos }
  })

  const maps = useMemo(
    () =>
      containers && rooms && buildings
        ? buildLocationMaps(containers, rooms, buildings)
        : null,
    [containers, rooms, buildings],
  )

  const pathFor = (id: string) =>
    maps ? formatLocationPath(resolveContainerChain(id, maps)) : ''

  const searching = query.trim().length > 0

  const filtered = useMemo(() => {
    if (!containers) return undefined
    const q = query.trim().toLowerCase()
    if (!q) return containers
    const names = itemIndex?.names ?? {}
    return containers.filter(
      (c) =>
        c.label.toLowerCase().includes(q) ||
        c.code.toLowerCase().includes(q) ||
        (c.description?.toLowerCase().includes(q) ?? false) ||
        (names[c.id]?.some((name) => name.includes(q)) ?? false),
    )
  }, [containers, query, itemIndex])

  const hasMobile = (containers ?? []).some((c) => c.isMobile)
  const { isCarrying } = useCarrying()

  return (
    <>
      <TopBar
        title="Containers"
        subtitle="Boxes, bags, vehicles & more"
        actions={
          <Button
            size="sm"
            leftIcon={<PlusIcon width={18} height={18} />}
            onClick={createContainer}
          >
            New
          </Button>
        }
      />

      {containers && containers.length > 0 && (
        <div className="flex flex-col gap-3 px-4 pt-3">
          {valuation && valuation.total > 0 && (
            isPro ? (
              <Card className="flex items-center justify-between bg-gradient-to-br from-brand-600 to-brand-700 p-4 text-white">
                <div>
                  <p className="text-xs text-brand-100">Estimated inventory value</p>
                  <p className="text-2xl font-bold">
                    {formatCurrency(valuation.total)}
                  </p>
                </div>
                <span className="text-sm text-brand-100">
                  {valuation.pricedItems} priced
                </span>
              </Card>
            ) : (
              <button
                type="button"
                onClick={() => openPaywall('valuation')}
                className="flex w-full items-center justify-between rounded-2xl bg-gradient-to-br from-brand-600 to-brand-700 p-4 text-left text-white"
              >
                <div className="flex items-center gap-3">
                  <LockIcon width={20} height={20} className="text-brand-100" />
                  <div>
                    <p className="text-xs text-brand-100">Estimated inventory value</p>
                    <p className="text-lg font-bold">Unlock with Pro</p>
                  </div>
                </div>
                <span className="text-sm text-brand-100">
                  {valuation.pricedItems} priced
                </span>
              </button>
            )
          )}

          {hasMobile && <WithMePanel />}

          <div className="flex gap-2">
            <Button
              variant="secondary"
              block
              leftIcon={<TruckIcon width={18} height={18} />}
              disabled={!hasMobile}
              onClick={() => setArrivalOpen(true)}
            >
              I arrived
            </Button>
            <Button
              variant="secondary"
              block
              leftIcon={<TransferIcon width={18} height={18} />}
              onClick={() => navigate('/transfer')}
            >
              Transfer
            </Button>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <SearchIcon
                width={18}
                height={18}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search containers, codes, or items"
                className="w-full rounded-xl border border-border bg-white py-2.5 pl-10 pr-3 text-sm shadow-sm focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-100"
              />
            </div>
            <ViewToggle view={view} onChange={setView} />
          </div>
        </div>
      )}

      {filtered === undefined ? (
        <PageLoader />
      ) : containers && containers.length === 0 ? (
        <EmptyState
          icon={<BoxIcon />}
          title="No containers yet"
          description="Add a container to start tracking what's inside and where it lives."
          action={
            <Button
              leftIcon={<PlusIcon width={18} height={18} />}
              onClick={createContainer}
            >
              Create container
            </Button>
          }
        />
      ) : filtered.length === 0 ? (
        <EmptyState title="No matches" description={`Nothing matches "${query}".`} />
      ) : searching ? (
        <div className="flex flex-col gap-3 p-4">
          {filtered.map((container) => (
            <Link key={container.id} to={`/containers/${container.id}`}>
              <Card className="flex items-center gap-4 p-4 transition-colors active:bg-surface-muted">
                <RowAvatar container={container} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-slate-900">{container.label}</p>
                  <p className="truncate text-sm text-slate-500">
                    {pathFor(container.id) || 'No location'}
                  </p>
                </div>
                <ChevronRightIcon className="shrink-0 text-slate-300" />
              </Card>
            </Link>
          ))}
        </div>
      ) : view === 'grid' ? (
        <div className="grid grid-cols-2 gap-3 p-4">
          {filtered.map((container) => (
            <ContainerGridTile
              key={container.id}
              container={container}
              placePath={pathFor(container.id)}
              itemCount={itemIndex?.counts[container.id] ?? 0}
              value={valuation?.byContainer[container.id] ?? 0}
              photo={container.photo ?? itemIndex?.photos[container.id]}
              withYou={isCarrying(container.id)}
            />
          ))}
        </div>
      ) : (
        <div className="flex flex-col gap-3 p-4">
          {filtered.map((container) => (
            <Link key={container.id} to={`/containers/${container.id}`}>
              <Card className="flex items-center gap-4 p-4 transition-colors active:bg-surface-muted">
                <RowAvatar container={container} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-slate-900">{container.label}</p>
                  <div className="mt-0.5 flex items-center gap-2 text-sm text-slate-500">
                    <span className="font-mono text-xs">{container.code}</span>
                    <span>·</span>
                    <span>{itemIndex?.counts[container.id] ?? 0} items</span>
                  </div>
                </div>
                {container.isMobile && isCarrying(container.id) && (
                  <Badge tone="success">With you</Badge>
                )}
                {container.isMobile && !isCarrying(container.id) && (
                  <Badge tone="brand">Mobile</Badge>
                )}
                <ChevronRightIcon className="shrink-0 text-slate-300" />
              </Card>
            </Link>
          ))}
        </div>
      )}

      <ArrivalModal open={arrivalOpen} onClose={() => setArrivalOpen(false)} />
    </>
  )
}

function ViewToggle({
  view,
  onChange,
}: {
  view: 'grid' | 'list'
  onChange: (v: 'grid' | 'list') => void
}) {
  return (
    <div className="flex shrink-0 rounded-xl border border-border bg-white p-0.5 shadow-sm">
      {(['grid', 'list'] as const).map((v) => {
        const Icon = v === 'grid' ? GridIcon : ListIcon
        return (
          <button
            key={v}
            type="button"
            aria-label={`${v} view`}
            aria-pressed={view === v}
            onClick={() => onChange(v)}
            className={cn(
              'flex h-9 w-9 items-center justify-center rounded-lg transition-colors',
              view === v ? 'bg-brand-50 text-brand-600' : 'text-slate-400',
            )}
          >
            <Icon width={18} height={18} />
          </button>
        )
      })}
    </div>
  )
}

function RowAvatar({ container }: { container: Container }) {
  const url = useObjectUrl(container.photo)
  const iconUrl = useObjectUrl(container.modelIcon)
  return (
    <span
      className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl text-xl"
      style={{ backgroundColor: `${container.color}1a` }}
    >
      {iconUrl ? (
        <img src={iconUrl} alt={container.label} className="h-full w-full object-contain p-0.5" />
      ) : url ? (
        <img src={url} alt={container.label} className="h-full w-full object-cover" />
      ) : (
        containerEmoji(container.containerType)
      )}
    </span>
  )
}

function ContainerGridTile({
  container,
  placePath,
  itemCount,
  value,
  photo,
  withYou,
}: {
  container: Container
  placePath: string
  itemCount: number
  value: number
  photo?: Blob
  withYou?: boolean
}) {
  const url = useObjectUrl(photo)
  const iconUrl = useObjectUrl(container.modelIcon)
  return (
    <Link to={`/containers/${container.id}`}>
      <Card className="overflow-hidden transition-transform active:scale-[0.98]">
        <div
          className="relative flex aspect-[4/3] items-center justify-center"
          style={{ backgroundColor: `${container.color}1a` }}
        >
          {iconUrl ? (
            <img src={iconUrl} alt={container.label} className="h-full w-full object-contain p-2" />
          ) : url ? (
            <img src={url} alt={container.label} className="h-full w-full object-cover" />
          ) : (
            <span className="text-4xl leading-none">
              {containerEmoji(container.containerType)}
            </span>
          )}
          <span className="absolute left-2 top-2 rounded-md bg-white/85 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600 backdrop-blur">
            {container.code}
          </span>
          {withYou ? (
            <span className="absolute right-2 bottom-2 rounded-md bg-emerald-600/90 px-1.5 py-0.5 text-[10px] font-semibold text-white">
              With you
            </span>
          ) : container.isMobile ? (
            <span className="absolute right-2 bottom-2 rounded-md bg-brand-600/90 px-1.5 py-0.5 text-[10px] font-semibold text-white">
              Mobile
            </span>
          ) : null}
          {value > 0 && (
            <span className="absolute right-2 top-2 rounded-md bg-slate-900/80 px-1.5 py-0.5 text-[10px] font-semibold text-white">
              {formatCurrency(value)}
            </span>
          )}
        </div>
        <div className="p-3">
          <p className="truncate font-medium text-slate-900">{container.label}</p>
          <p className="mt-0.5 truncate text-xs text-slate-500">
            {itemCount} item{itemCount === 1 ? '' : 's'}
            {placePath ? ` · ${placePath}` : ''}
          </p>
        </div>
      </Card>
    </Link>
  )
}
