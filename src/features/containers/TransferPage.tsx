import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '@/db/database'
import { containersRepo, itemsRepo } from '@/db/repositories'
import { TopBar } from '@/components/layout/TopBar'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { cn } from '@/lib/cn'
import {
  BuildingIcon,
  ChevronRightIcon,
  ChevronLeftIcon,
  RoomsIcon,
} from '@/components/ui/Icon'
import { containerEmoji } from './containerTypes'
import { LocationPicker } from './LocationPicker'
import type { Building, Container, Id, Item, LocationRef, Room } from '@/types'

interface Entry {
  kind: 'container' | 'item'
  id: Id
  name: string
  emoji: string
  sub?: string
}

export function TransferPage() {
  const [from, setFrom] = useState<LocationRef | null>(null)
  const [to, setTo] = useState<LocationRef | null>(null)
  const [picking, setPicking] = useState<null | 'from' | 'to'>(null)
  const [selFrom, setSelFrom] = useState<Set<string>>(new Set())
  const [selTo, setSelTo] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  const containers = useLiveQuery(() => db.boxes.toArray(), [])
  const rooms = useLiveQuery(() => db.rooms.toArray(), [])
  const buildings = useLiveQuery(() => db.buildings.toArray(), [])
  const items = useLiveQuery(() => db.items.toArray(), [])

  const fromEntries = useMemo(
    () => entriesFor(from, containers, items),
    [from, containers, items],
  )
  const toEntries = useMemo(() => entriesFor(to, containers, items), [to, containers, items])

  const move = async (
    direction: 'forward' | 'back',
  ) => {
    const source = direction === 'forward' ? from : to
    const target = direction === 'forward' ? to : from
    const selection = direction === 'forward' ? selFrom : selTo
    const entries = direction === 'forward' ? fromEntries : toEntries
    if (!source || !target || selection.size === 0) return

    const chosen = entries.filter((e) => selection.has(entryKey(e)))
    const hasItems = chosen.some((e) => e.kind === 'item')
    if (hasItems && target.type !== 'container') {
      setError('Items can only be moved into a container.')
      return
    }

    setBusy(true)
    setError(undefined)
    try {
      for (const entry of chosen) {
        if (entry.kind === 'container') {
          await containersRepo.move(entry.id, target)
        } else {
          await itemsRepo.update(entry.id, { boxId: target.id })
        }
      }
      setSelFrom(new Set())
      setSelTo(new Set())
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not move the selection.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <TopBar title="Transfer" subtitle="Move items & containers between places" back />

      <div className="flex flex-col gap-4 p-4">
        {error && (
          <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-600">{error}</p>
        )}

        <div className="grid grid-cols-2 gap-3">
          <Panel
            title="From"
            place={from}
            placeName={placeName(from, containers, rooms, buildings)}
            onPick={() => setPicking('from')}
            entries={fromEntries}
            selected={selFrom}
            onToggle={(k) => toggle(setSelFrom, k)}
          />
          <Panel
            title="To"
            place={to}
            placeName={placeName(to, containers, rooms, buildings)}
            onPick={() => setPicking('to')}
            entries={toEntries}
            selected={selTo}
            onToggle={(k) => toggle(setSelTo, k)}
          />
        </div>

        <div className="flex gap-2">
          <Button
            block
            variant="secondary"
            leftIcon={<ChevronLeftIcon width={18} height={18} />}
            disabled={!from || !to || selTo.size === 0 || busy}
            onClick={() => move('back')}
          >
            Move
          </Button>
          <Button
            block
            disabled={!from || !to || selFrom.size === 0 || busy}
            onClick={() => move('forward')}
          >
            Move
            <ChevronRightIcon width={18} height={18} />
          </Button>
        </div>

        <p className="text-center text-xs text-slate-400">
          Tap a place to choose it, tap entries to select, then move them across.
        </p>
      </div>

      <Modal
        open={picking !== null}
        onClose={() => setPicking(null)}
        title={picking === 'from' ? 'Choose source' : 'Choose destination'}
      >
        <LocationPicker
          value={picking === 'from' ? from : to}
          onChange={(ref) => {
            if (picking === 'from') {
              setFrom(ref)
              setSelFrom(new Set())
            } else {
              setTo(ref)
              setSelTo(new Set())
            }
            setPicking(null)
          }}
        />
      </Modal>
    </>
  )
}

function Panel({
  title,
  place,
  placeName,
  onPick,
  entries,
  selected,
  onToggle,
}: {
  title: string
  place: LocationRef | null
  placeName: string
  onPick: () => void
  entries: Entry[]
  selected: Set<string>
  onToggle: (key: string) => void
}) {
  return (
    <Card className="flex min-h-[18rem] flex-col overflow-hidden">
      <button
        type="button"
        onClick={onPick}
        className="flex items-center gap-2 border-b border-border bg-surface-muted px-3 py-2.5 text-left"
      >
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white">
          {place?.type === 'building' ? (
            <BuildingIcon width={16} height={16} className="text-slate-500" />
          ) : place?.type === 'room' ? (
            <RoomsIcon width={16} height={16} className="text-slate-500" />
          ) : (
            <span className="text-xs text-slate-400">+</span>
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-400">
            {title}
          </span>
          <span className="block truncate text-sm font-medium text-slate-800">
            {place ? placeName : 'Choose…'}
          </span>
        </span>
      </button>

      <div className="flex flex-1 flex-col gap-1.5 overflow-y-auto p-2">
        {!place ? (
          <p className="px-1 py-6 text-center text-xs text-slate-400">
            Pick a place to see its contents.
          </p>
        ) : entries.length === 0 ? (
          <p className="px-1 py-6 text-center text-xs text-slate-400">Empty.</p>
        ) : (
          entries.map((e) => {
            const key = entryKey(e)
            const sel = selected.has(key)
            return (
              <button
                key={key}
                type="button"
                onClick={() => onToggle(key)}
                className={cn(
                  'flex items-center gap-2 rounded-lg border p-2 text-left transition-colors',
                  sel
                    ? 'border-brand-500 bg-brand-50'
                    : 'border-border bg-white active:bg-surface-muted',
                )}
              >
                <span className="text-base leading-none">{e.emoji}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-slate-800">{e.name}</span>
                  {e.sub && (
                    <span className="block truncate text-[11px] text-slate-400">{e.sub}</span>
                  )}
                </span>
              </button>
            )
          })
        )}
      </div>
    </Card>
  )
}

function entryKey(e: Entry): string {
  return `${e.kind}:${e.id}`
}

function toggle(setter: React.Dispatch<React.SetStateAction<Set<string>>>, key: string) {
  setter((prev) => {
    const next = new Set(prev)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    return next
  })
}

function entriesFor(
  place: LocationRef | null,
  containers: Container[] | undefined,
  items: Item[] | undefined,
): Entry[] {
  if (!place || !containers) return []
  const out: Entry[] = []
  for (const c of containers) {
    const parentType = c.parentType ?? (c.roomId ? 'room' : undefined)
    if (parentType === place.type && c.parentId === place.id) {
      out.push({
        kind: 'container',
        id: c.id,
        name: c.label,
        emoji: containerEmoji(c.containerType),
        sub: 'Container',
      })
    }
  }
  if (place.type === 'container' && items) {
    for (const it of items) {
      if (it.boxId === place.id) {
        out.push({
          kind: 'item',
          id: it.id,
          name: it.name,
          emoji: '🏷️',
          sub: it.quantity > 1 ? `×${it.quantity}` : 'Item',
        })
      }
    }
  }
  return out
}

function placeName(
  place: LocationRef | null,
  containers: Container[] | undefined,
  rooms: Room[] | undefined,
  buildings: Building[] | undefined,
): string {
  if (!place) return ''
  if (place.type === 'building') return buildings?.find((b) => b.id === place.id)?.name ?? 'Building'
  if (place.type === 'room') return rooms?.find((r) => r.id === place.id)?.name ?? 'Room'
  return containers?.find((c) => c.id === place.id)?.label ?? 'Container'
}
