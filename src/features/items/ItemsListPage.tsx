import { useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useNavigate } from 'react-router-dom'
import { db } from '@/db/database'
import { TopBar } from '@/components/layout/TopBar'
import { Card } from '@/components/ui/Card'
import { PageLoader } from '@/components/ui/Spinner'
import { SearchIcon } from '@/components/ui/Icon'
import { formatCurrency } from '@/lib/format'
import { useObjectUrl } from '@/lib/useObjectUrl'
import {
  buildLocationMaps,
  formatLocationPath,
  resolveItemPath,
} from '@/features/containers/location'
import { useItemMeshTasks } from '@/features/scan3d/useItemMesh'
import { STATUS_BADGE } from './provenance'
import type { Item } from '@/types'

/**
 * The Items tab: every item you own in one flat, searchable grid — no
 * digging through containers. Tap an item to jump straight into its
 * container with the editor open.
 */
export function ItemsListPage() {
  const navigate = useNavigate()
  const inputRef = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')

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
        <div className="relative">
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
                onClick={() =>
                  item.boxId
                    ? navigate(`/containers/${item.boxId}?item=${item.id}`)
                    : item.roomId
                      ? navigate(`/rooms/${item.roomId}/walk?find=${item.id}`)
                      : undefined
                }
              />
            ))}
          </div>
        )}
      </div>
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
  const url = useObjectUrl(item.modelIcon ?? item.photo)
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
