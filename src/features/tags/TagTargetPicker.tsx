import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '@/db/database'
import { Modal } from '@/components/ui/Modal'
import { SearchIcon } from '@/components/ui/Icon'
import { containerEmoji } from '@/features/containers/containerTypes'
import type { Id, TagTargetType } from '@/types'

interface TagTargetPickerProps {
  open: boolean
  mode: TagTargetType
  onClose: () => void
  onPick: (targetType: TagTargetType, targetId: Id) => void
}

/** Searchable picker for attaching a tag to an existing container or item. */
export function TagTargetPicker({ open, mode, onClose, onPick }: TagTargetPickerProps) {
  const [query, setQuery] = useState('')
  const containers = useLiveQuery(() => db.boxes.orderBy('label').toArray(), [])
  const items = useLiveQuery(() => db.items.orderBy('name').toArray(), [])

  const q = query.trim().toLowerCase()

  const containerResults = useMemo(() => {
    if (mode !== 'container') return []
    const list = containers ?? []
    return (q ? list.filter((c) => c.label.toLowerCase().includes(q) || c.code.toLowerCase().includes(q)) : list).slice(0, 50)
  }, [containers, q, mode])

  const itemResults = useMemo(() => {
    if (mode !== 'item') return []
    const list = items ?? []
    return (q ? list.filter((i) => i.name.toLowerCase().includes(q)) : list).slice(0, 50)
  }, [items, q, mode])

  const containerLabelById = useMemo(
    () => new Map((containers ?? []).map((c) => [c.id, c.label])),
    [containers],
  )

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={mode === 'container' ? 'Attach to container' : 'Attach to item'}
    >
      <div className="flex flex-col gap-3">
        <div className="relative">
          <SearchIcon
            width={18}
            height={18}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
          />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={mode === 'container' ? 'Search containers…' : 'Search items…'}
            className="w-full rounded-xl border border-border bg-white py-2.5 pl-10 pr-3 text-sm focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-100"
          />
        </div>

        <div className="max-h-[50vh] overflow-y-auto">
          {mode === 'container' ? (
            containerResults.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-400">No containers found.</p>
            ) : (
              <ul className="flex flex-col gap-1">
                {containerResults.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => onPick('container', c.id)}
                      className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left active:bg-surface-muted"
                    >
                      <span className="text-xl leading-none">
                        {containerEmoji(c.containerType)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-slate-900">
                          {c.label}
                        </span>
                        <span className="block truncate text-xs text-slate-400">{c.code}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )
          ) : itemResults.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-400">No items found.</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {itemResults.map((it) => (
                <li key={it.id}>
                  <button
                    type="button"
                    onClick={() => onPick('item', it.id)}
                    className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left active:bg-surface-muted"
                  >
                    <span className="text-xl leading-none">🏷️</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-slate-900">
                        {it.name}
                      </span>
                      <span className="block truncate text-xs text-slate-400">
                        {containerLabelById.get(it.boxId) ?? 'Container'}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Modal>
  )
}
