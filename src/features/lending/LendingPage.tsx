import { useMemo } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Link, useNavigate } from 'react-router-dom'
import { db } from '@/db/database'
import { TopBar } from '@/components/layout/TopBar'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { PageLoader } from '@/components/ui/Spinner'
import { formatDate } from '@/lib/format'
import { useObjectUrl } from '@/lib/useObjectUrl'
import { usePro } from '@/features/pro/ProContext'
import {
  buildLocationMaps,
  formatLocationPath,
  resolveItemPath,
} from '@/features/containers/location'
import { isOverdue, returnItem } from './lending'
import type { Item } from '@/types'

/** Lending Ledger (Pro): everything that's out of the house, by person. */
export function LendingPage() {
  const navigate = useNavigate()
  const { isPro, openPaywall } = usePro()

  const items = useLiveQuery(() => db.items.toArray(), [])
  const containers = useLiveQuery(() => db.boxes.toArray(), [])
  const rooms = useLiveQuery(() => db.rooms.toArray(), [])
  const buildings = useLiveQuery(() => db.buildings.toArray(), [])

  const maps = useMemo(
    () =>
      containers && rooms && buildings
        ? buildLocationMaps(containers, rooms, buildings)
        : null,
    [containers, rooms, buildings],
  )

  const lent = useMemo(
    () =>
      (items ?? [])
        .filter((i) => i.lentTo)
        .sort(
          (a, b) =>
            (a.lentDueAt ? Date.parse(a.lentDueAt) : Infinity) -
            (b.lentDueAt ? Date.parse(b.lentDueAt) : Infinity),
        ),
    [items],
  )

  const byPerson = useMemo(() => {
    const map = new Map<string, Item[]>()
    for (const item of lent) {
      const key = item.lentTo!.trim()
      const list = map.get(key)
      if (list) list.push(item)
      else map.set(key, [item])
    }
    return map
  }, [lent])

  if (!items || !maps) return <PageLoader />

  if (!isPro) {
    return (
      <>
        <TopBar title="Lending Ledger" back />
        <div className="p-4">
          <Card className="flex flex-col items-center gap-3 p-8 text-center">
            <span className="text-5xl">📤</span>
            <h2 className="text-lg font-bold text-slate-900">
              Never lose track of lent stuff again
            </h2>
            <p className="max-w-xs text-sm text-slate-500">
              Mark any item as lent out, set a due date, and get a reminder when
              it's time to get it back. One list shows who has what.
            </p>
            <Button block size="lg" onClick={() => openPaywall('lending')}>
              Unlock the Lending Ledger
            </Button>
          </Card>
        </div>
      </>
    )
  }

  return (
    <>
      <TopBar
        title="Lending Ledger"
        subtitle={
          lent.length === 0
            ? 'Nothing lent out'
            : `${lent.length} item${lent.length === 1 ? '' : 's'} out`
        }
        back
      />
      <div className="flex flex-col gap-4 p-4 pb-8">
        {lent.length === 0 ? (
          <Card className="flex flex-col items-center gap-2 p-8 text-center">
            <span className="text-4xl">🤝</span>
            <p className="text-sm font-medium text-slate-700">
              Everything is home right now
            </p>
            <p className="max-w-xs text-xs text-slate-400">
              When you lend something out, open the item and tap{' '}
              <strong>Lend out</strong> — it'll show up here with a due-date
              reminder.
            </p>
          </Card>
        ) : (
          [...byPerson.entries()].map(([person, personItems]) => (
            <section key={person} className="flex flex-col gap-2">
              <h2 className="px-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
                🧍 {person}{' '}
                <span className="text-slate-400">({personItems.length})</span>
              </h2>
              <Card className="divide-y divide-border overflow-hidden">
                {personItems.map((item) => (
                  <LentRow
                    key={item.id}
                    item={item}
                    location={formatLocationPath(resolveItemPath(item.boxId, maps))}
                    onOpen={() => navigate(`/containers/${item.boxId}`)}
                  />
                ))}
              </Card>
            </section>
          ))
        )}

        <p className="text-center text-[11px] text-slate-400">
          Tip: lend items from their editor — open any item and tap{' '}
          <Link to="/containers" className="font-semibold text-brand-600">
            Lend out
          </Link>
          .
        </p>
      </div>
    </>
  )
}

function LentRow({
  item,
  location,
  onOpen,
}: {
  item: Item
  location: string
  onOpen: () => void
}) {
  const url = useObjectUrl(item.photo)
  const overdue = isOverdue(item)

  return (
    <div className="flex items-center gap-3 p-3">
      <button
        type="button"
        onClick={onOpen}
        className="flex min-w-0 flex-1 items-center gap-3 text-left"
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
          <span className="block truncate font-medium text-slate-900">
            {item.name}
          </span>
          <span className="block truncate text-xs text-slate-500">
            Home: {location || 'no location'}
          </span>
          <span
            className={
              overdue
                ? 'text-xs font-semibold text-red-600'
                : 'text-xs text-slate-400'
            }
          >
            {item.lentDueAt
              ? `${overdue ? '⚠️ Overdue — was due' : 'Due'} ${formatDate(item.lentDueAt)}`
              : item.lentAt
                ? `Out since ${formatDate(item.lentAt)}`
                : 'No due date'}
          </span>
        </span>
      </button>
      <Button size="sm" variant="secondary" onClick={() => void returnItem(item)}>
        ↩ Returned
      </Button>
    </div>
  )
}
