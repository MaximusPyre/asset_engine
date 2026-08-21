import { useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useNavigate } from 'react-router-dom'
import { db } from '@/db/database'
import { TopBar } from '@/components/layout/TopBar'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { PageLoader } from '@/components/ui/Spinner'
import { PlusIcon, SearchIcon } from '@/components/ui/Icon'
import { formatCurrency } from '@/lib/format'
import { useObjectUrl } from '@/lib/useObjectUrl'
import { primaryItemPhoto } from '@/features/items/itemPhotos'
import {
  buildLocationMaps,
  formatLocationPath,
  resolveItemPath,
  resolveContainerPath,
} from '@/features/containers/location'
import { useItemMeshTasks } from '@/features/scan3d/useItemMesh'
import { STATUS_BADGE } from './provenance'
import type { Item } from '@/types'
import { useCapacity } from '@/features/pro/useCapacity'
import { CapacityLimitSheet } from '@/features/pro/CapacityLimitSheet'

/**
 * The Items tab: every item you own in one flat, searchable grid — no
 * digging through containers. Tap an item to jump straight into its
 * container with the editor open.
 */
export function ItemsListPage() {
  const navigate = useNavigate()
  const { atLimit } = useCapacity()
  const inputRef = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [pickerOpen, setPickerOpen] = useState(false)
  const [capacityOpen, setCapacityOpen] = useState(false)

  const items = useLiveQuery(() => db.items.toArray(), [])
  const containers = useLiveQuery(() => db.boxes.toArray(), [])
  const rooms = useLiveQuery(() => db.rooms.toArray(), [])
  const buildings = useLiveQuery(() => db.buildings.toArray(), [])

  // Finish any in-flight item 3D scans no matter which container they're in.
  useItemMeshTasks(items)

  const maps = useMemo(
    () =>
      containers && rooms && buildings
        ? buildLocationMaps(containers, rooms, buildings)
        : null,
    [containers, rooms, buildings],
  )

  const filtered = useMemo(() => {
    if (!items) return null
    const q = query.trim().toLowerCase()
    const list = q
      ? items.filter(
          (it) =>
            it.name.toLowerCase().includes(q) ||
            (it.notes?.toLowerCase().includes(q) ?? false),
        )
      : items
    // Newest first (ISO timestamps sort lexicographically).
    return [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }, [items, query])

  const totalValue = useMemo(
    () =>
      (items ?? []).reduce(
        (sum, it) =>
          it.status != null && it.status !== 'owned'
            ? sum
            : sum + (it.value ?? 0) * (it.quantity ?? 1),
        0,
      ),
    [items],
  )

  if (!filtered || !maps) return <PageLoader />

  return (
    <>
      <TopBar
        title="Items"
        subtitle={`${items!.length} item${items!.length === 1 ? '' : 's'} · ${formatCurrency(totalValue)}`}
      />

      <div className="flex flex-col gap-4 p-4">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <SearchIcon
              width={18}
              height={18}
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              ref={inputRef}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search all items…"
              className="w-full rounded-2xl border border-border bg-white py-3 pl-10 pr-4 text-sm outline-none focus:border-brand-400"
            />
          </div>
          <Button
            size="md"
            leftIcon={<PlusIcon width={18} height={18} />}
            onClick={() => {
              if (atLimit('items')) setCapacityOpen(true)
              else setPickerOpen(true)
            }}
          >
            Add
          </Button>
        </div>

        {filtered.length === 0 ? (
          <Card className="p-6 text-center text-sm text-slate-500">
            {query
              ? 'No items match that search.'
              : 'No items yet — open a container and add your first one.'}
          </Card>
        ) : (
          <div className="grid grid-cols-3 gap-2.5">
            {filtered.map((item) => (
              <GlobalItemTile
                key={item.id}
                item={item}
                path={
                  item.roomId
                    ? `${rooms?.find((r) => r.id === item.roomId)?.name ?? 'Room'} · loose`
                    : formatLocationPath(resolveItemPath(item.boxId, maps), ' › ')
                }
                onClick={() => navigate(`/items/${item.id}`)}
              />
            ))}
          </div>
        )}
      </div>

      {/* "Add item" needs a home: pick which container it goes into. */}
      <Modal open={pickerOpen} onClose={() => setPickerOpen(false)} title="Add item to…">
        <div className="flex flex-col gap-1.5">
          {(containers ?? []).length === 0 ? (
            <div className="flex flex-col gap-3">
              <p className="text-sm text-slate-500">
                You don't have any containers yet — every item lives in one.
              </p>
              <Button block onClick={() => navigate('/containers/new')}>
                📦 Create your first container
              </Button>
            </div>
          ) : (
            <>
              {[...(containers ?? [])]
                .sort((a, b) => a.label.localeCompare(b.label))
                .map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => navigate(`/containers/${c.id}?add=1`)}
                    className="flex items-center justify-between rounded-xl border border-border bg-white px-4 py-3 text-left active:bg-surface-muted"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-slate-800">
                        📦 {c.label}
                      </span>
                      <span className="block truncate text-xs text-slate-400">
                        {maps
                          ? formatLocationPath(resolveContainerPath(c.id, maps), ' › ') ||
                            'Unplaced'
                          : ''}
                      </span>
                    </span>
                    <PlusIcon width={18} height={18} className="shrink-0 text-brand-500" />
                  </button>
                ))}
              <Button
                variant="ghost"
                block
                onClick={() => navigate('/containers/new')}
              >
                + New container
              </Button>
            </>
          )}
        </div>
      </Modal>
      <CapacityLimitSheet
        open={capacityOpen}
        entity="items"
        onClose={() => setCapacityOpen(false)}
      />
    </>
  )
}

function GlobalItemTile({
  item,
  path,
  onClick,
}: {
  item: Item
  path: string
  onClick: () => void
}) {
  const url = useObjectUrl(primaryItemPhoto(item) ?? item.modelIcon)
  return (
    <button type="button" onClick={onClick} className="flex flex-col gap-1.5 text-left">
      <div className="relative aspect-square overflow-hidden rounded-xl border border-border bg-surface-muted">
        {url ? (
          <img src={url} alt={item.name} className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-slate-100 to-slate-200 text-2xl font-bold text-slate-400">
            {item.name.charAt(0).toUpperCase()}
          </div>
        )}
        {item.model3d != null && (
          <span className="absolute left-1.5 top-1.5 rounded-md bg-violet-600/90 px-1.5 py-0.5 text-[10px] font-bold text-white">
            🧊
          </span>
        )}
        {item.lentTo && (
          <span className="absolute bottom-1.5 left-1.5 rounded-md bg-amber-500/95 px-1.5 py-0.5 text-[10px] font-bold text-white">
            📤
          </span>
        )}
        {item.status && item.status !== 'owned' && (
          <span className="absolute inset-x-0 bottom-0 bg-slate-900/75 py-0.5 text-center text-[9px] font-bold tracking-wide text-white uppercase">
            {STATUS_BADGE[item.status]}
          </span>
        )}
      </div>
      <div className="px-0.5">
        <p className="truncate text-xs font-semibold text-slate-800">{item.name}</p>
        <p className="truncate text-[10px] text-slate-400">{path || 'Unplaced'}</p>
      </div>
    </button>
  )
}
