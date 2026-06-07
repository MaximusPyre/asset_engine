import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '@/db/database'
import { cn } from '@/lib/cn'
import { BuildingIcon, CheckIcon, RoomsIcon, SearchIcon } from '@/components/ui/Icon'
import { containerEmoji } from './containerTypes'
import { buildLocationMaps, formatLocationPath, resolveContainerChain } from './location'
import type { Id, LocationRef, LocationType } from '@/types'

interface LocationPickerProps {
  value: LocationRef | null
  onChange: (ref: LocationRef | null) => void
  /** Which destination kinds are selectable. Defaults to all three. */
  allow?: LocationType[]
  /** Container ids that must not be offered (self + descendants). */
  excludeContainerIds?: Set<Id>
  /** Render an explicit "No location" choice. */
  allowNone?: boolean
  noneLabel?: string
}

interface Row {
  type: LocationType
  id: Id
  name: string
  sub?: string
  emoji?: string
}

export function LocationPicker({
  value,
  onChange,
  allow = ['building', 'room', 'container'],
  excludeContainerIds,
  allowNone = false,
  noneLabel = 'No location',
}: LocationPickerProps) {
  const [query, setQuery] = useState('')

  const buildings = useLiveQuery(() => db.buildings.orderBy('name').toArray(), [])
  const rooms = useLiveQuery(() => db.rooms.orderBy('name').toArray(), [])
  const containers = useLiveQuery(() => db.boxes.toArray(), [])

  const rows = useMemo<Row[]>(() => {
    if (!buildings || !rooms || !containers) return []
    const maps = buildLocationMaps(containers, rooms, buildings)
    const out: Row[] = []

    if (allow.includes('building')) {
      for (const b of buildings) {
        out.push({ type: 'building', id: b.id, name: b.name, emoji: '🏢' })
      }
    }
    if (allow.includes('room')) {
      for (const r of rooms) {
        const building = r.buildingId ? buildings.find((b) => b.id === r.buildingId) : undefined
        out.push({
          type: 'room',
          id: r.id,
          name: r.name,
          sub: building?.name,
        })
      }
    }
    if (allow.includes('container')) {
      for (const c of containers) {
        if (excludeContainerIds?.has(c.id)) continue
        const chain = resolveContainerChain(c.id, maps)
        out.push({
          type: 'container',
          id: c.id,
          name: c.label,
          emoji: containerEmoji(c.containerType),
          sub: chain.length ? formatLocationPath(chain) : 'No location',
        })
      }
    }

    const q = query.trim().toLowerCase()
    if (!q) return out
    return out.filter(
      (r) =>
        r.name.toLowerCase().includes(q) || (r.sub?.toLowerCase().includes(q) ?? false),
    )
  }, [buildings, rooms, containers, allow, excludeContainerIds, query])

  const isSelected = (r: Row) => value?.type === r.type && value.id === r.id

  return (
    <div className="flex flex-col gap-3">
      <div className="relative">
        <SearchIcon
          width={16}
          height={16}
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
        />
        <input
          type="search"
          placeholder="Search locations…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="w-full rounded-xl border border-border bg-white py-2.5 pl-9 pr-3 text-sm focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-100"
        />
      </div>

      <div className="flex max-h-72 flex-col gap-1.5 overflow-y-auto">
        {allowNone && (
          <PickRow
            label={noneLabel}
            selected={value === null}
            onClick={() => onChange(null)}
            icon={<span className="text-base">∅</span>}
          />
        )}
        {rows.length === 0 ? (
          <p className="px-1 py-4 text-center text-sm text-slate-400">
            No matching locations.
          </p>
        ) : (
          rows.map((r) => (
            <PickRow
              key={`${r.type}:${r.id}`}
              label={r.name}
              sub={r.sub}
              selected={isSelected(r)}
              onClick={() => onChange({ type: r.type, id: r.id })}
              icon={
                r.emoji ? (
                  <span className="text-base leading-none">{r.emoji}</span>
                ) : r.type === 'building' ? (
                  <BuildingIcon width={18} height={18} className="text-slate-500" />
                ) : (
                  <RoomsIcon width={18} height={18} className="text-slate-500" />
                )
              }
            />
          ))
        )}
      </div>
    </div>
  )
}

function PickRow({
  label,
  sub,
  selected,
  onClick,
  icon,
}: {
  label: string
  sub?: string
  selected: boolean
  onClick: () => void
  icon: React.ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex items-center gap-3 rounded-xl border p-3 text-left transition-colors',
        selected
          ? 'border-brand-500 bg-brand-50'
          : 'border-border bg-white active:bg-surface-muted',
      )}
    >
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-surface-muted">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-slate-800">{label}</span>
        {sub && <span className="block truncate text-xs text-slate-400">{sub}</span>}
      </span>
      {selected && <CheckIcon width={18} height={18} className="shrink-0 text-brand-600" />}
    </button>
  )
}
