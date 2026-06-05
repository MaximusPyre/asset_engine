import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Link, useNavigate } from 'react-router-dom'
import { db } from '@/db/database'
import { boxesRepo } from '@/db/repositories'
import type { Box } from '@/types'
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
  PlusIcon,
  SearchIcon,
} from '@/components/ui/Icon'
import { cn } from '@/lib/cn'
import { formatCurrency } from '@/lib/format'
import { useObjectUrl } from '@/lib/useObjectUrl'
import { usePersistentState } from '@/lib/usePersistentState'
import { useValuation } from '@/features/valuation/useValuation'

export function BoxesListPage() {
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const [view, setView] = usePersistentState<'grid' | 'list'>('boxesView', 'grid')

  const boxes = useLiveQuery(() => boxesRepo.list())
  const rooms = useLiveQuery(() => db.rooms.toArray())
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

  const roomNames = useMemo(() => {
    const map: Record<string, string> = {}
    for (const room of rooms ?? []) map[room.id] = room.name
    return map
  }, [rooms])

  const filtered = useMemo(() => {
    if (!boxes) return undefined
    const q = query.trim().toLowerCase()
    if (!q) return boxes
    const names = itemIndex?.names ?? {}
    return boxes.filter(
      (b) =>
        b.label.toLowerCase().includes(q) ||
        b.code.toLowerCase().includes(q) ||
        (b.description?.toLowerCase().includes(q) ?? false) ||
        (names[b.id]?.some((name) => name.includes(q)) ?? false),
    )
  }, [boxes, query, itemIndex])

  return (
    <>
      <TopBar
        title="Boxes"
        subtitle="All containers across your rooms"
        actions={
          <Button
            size="sm"
            leftIcon={<PlusIcon width={18} height={18} />}
            onClick={() => navigate('/boxes/new')}
          >
            New
          </Button>
        }
      />

      {boxes && boxes.length > 0 && (
        <div className="flex flex-col gap-3 px-4 pt-3">
          {valuation && valuation.total > 0 && (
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
          )}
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
                placeholder="Search boxes, codes, or items"
                className="w-full rounded-xl border border-border bg-white py-2.5 pl-10 pr-3 text-sm shadow-sm focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-100"
              />
            </div>
            <ViewToggle view={view} onChange={setView} />
          </div>
        </div>
      )}

      {filtered === undefined ? (
        <PageLoader />
      ) : boxes && boxes.length === 0 ? (
        <EmptyState
          icon={<BoxIcon />}
          title="No boxes yet"
          description="Add a box to start tracking what's inside and where it lives."
          action={
            <Button
              leftIcon={<PlusIcon width={18} height={18} />}
              onClick={() => navigate('/boxes/new')}
            >
              Create box
            </Button>
          }
        />
      ) : filtered.length === 0 ? (
        <EmptyState title="No matches" description={`Nothing matches "${query}".`} />
      ) : view === 'grid' ? (
        <div className="grid grid-cols-2 gap-3 p-4">
          {filtered.map((box) => (
            <BoxGridTile
              key={box.id}
              box={box}
              roomName={box.roomId ? roomNames[box.roomId] : undefined}
              itemCount={itemIndex?.counts[box.id] ?? 0}
              value={valuation?.byBox[box.id] ?? 0}
              photo={itemIndex?.photos[box.id]}
            />
          ))}
        </div>
      ) : (
        <div className="flex flex-col gap-3 p-4">
          {filtered.map((box) => (
            <Link key={box.id} to={`/boxes/${box.id}`}>
              <Card className="flex items-center gap-4 p-4 transition-colors active:bg-surface-muted">
                <span
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white"
                  style={{ backgroundColor: box.color }}
                >
                  <BoxIcon width={22} height={22} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-slate-900">{box.label}</p>
                  <div className="mt-0.5 flex items-center gap-2 text-sm text-slate-500">
                    <span className="font-mono text-xs">{box.code}</span>
                    <span>·</span>
                    <span>{itemIndex?.counts[box.id] ?? 0} items</span>
                  </div>
                </div>
                {box.roomId ? (
                  <Badge tone="brand">{roomNames[box.roomId] ?? 'Room'}</Badge>
                ) : (
                  <Badge>Unassigned</Badge>
                )}
                <ChevronRightIcon className="shrink-0 text-slate-300" />
              </Card>
            </Link>
          ))}
        </div>
      )}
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

function BoxGridTile({
  box,
  roomName,
  itemCount,
  value,
  photo,
}: {
  box: Box
  roomName?: string
  itemCount: number
  value: number
  photo?: Blob
}) {
  const url = useObjectUrl(photo)
  return (
    <Link to={`/boxes/${box.id}`}>
      <Card className="overflow-hidden transition-transform active:scale-[0.98]">
        <div
          className="relative flex aspect-[4/3] items-center justify-center"
          style={{ backgroundColor: `${box.color}1a` }}
        >
          {url ? (
            <img src={url} alt={box.label} className="h-full w-full object-cover" />
          ) : (
            <span
              className="flex h-12 w-12 items-center justify-center rounded-xl text-white"
              style={{ backgroundColor: box.color }}
            >
              <BoxIcon width={24} height={24} />
            </span>
          )}
          <span className="absolute left-2 top-2 rounded-md bg-white/85 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600 backdrop-blur">
            {box.code}
          </span>
          {value > 0 && (
            <span className="absolute right-2 top-2 rounded-md bg-slate-900/80 px-1.5 py-0.5 text-[10px] font-semibold text-white">
              {formatCurrency(value)}
            </span>
          )}
        </div>
        <div className="p-3">
          <p className="truncate font-medium text-slate-900">{box.label}</p>
          <p className="mt-0.5 truncate text-xs text-slate-500">
            {itemCount} item{itemCount === 1 ? '' : 's'}
            {roomName ? ` · ${roomName}` : ''}
          </p>
        </div>
      </Card>
    </Link>
  )
}
