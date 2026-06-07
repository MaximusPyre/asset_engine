import { useCallback, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { itemsRepo } from '@/db/repositories'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { cn } from '@/lib/cn'
import { formatCurrency } from '@/lib/format'
import { useObjectUrl } from '@/lib/useObjectUrl'
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  CheckIcon,
} from '@/components/ui/Icon'
import { containerEmoji } from './containerTypes'
import { summarizeItems } from './transferUtils'
import type { Container, Id, Item } from '@/types'

export interface InventoryTransferPanelProps {
  locationTitle: string
  bag: Container
  stashContainerId: Id | null
  stashOptions: Container[]
  onStashChange: (id: Id) => void
  /** Called after items move with count moved this action. */
  onMoved?: (count: number) => void
  /** Fill remaining viewport — only item columns scroll. Used on TransferPage. */
  fillHeight?: boolean
  compact?: boolean
}

export function InventoryTransferPanel({
  locationTitle,
  bag,
  stashContainerId,
  stashOptions,
  onStashChange,
  onMoved,
  fillHeight,
  compact,
}: InventoryTransferPanelProps) {
  const [selLeft, setSelLeft] = useState<Set<Id>>(new Set())
  const [selRight, setSelRight] = useState<Set<Id>>(new Set())
  const [busy, setBusy] = useState(false)
  const [flash, setFlash] = useState<string>()
  const [dragItemId, setDragItemId] = useState<Id | null>(null)

  const leftItems = useLiveQuery(
    () => (stashContainerId ? itemsRepo.listByBox(stashContainerId) : []),
    [stashContainerId],
  )
  const rightItems = useLiveQuery(() => itemsRepo.listByBox(bag.id), [bag.id])

  const leftSummary = useMemo(
    () => summarizeItems(leftItems ?? []),
    [leftItems],
  )
  const rightSummary = useMemo(
    () => summarizeItems(rightItems ?? []),
    [rightItems],
  )

  const stash = stashOptions.find((c) => c.id === stashContainerId)

  const pulse = useCallback((msg: string, count: number) => {
    setFlash(msg)
    window.setTimeout(() => setFlash(undefined), 1400)
    onMoved?.(count)
  }, [onMoved])

  const moveItems = async (ids: Id[], targetBoxId: Id, direction: 'toLocation' | 'toBag') => {
    if (ids.length === 0 || busy) return
    setBusy(true)
    try {
      await itemsRepo.moveMany(ids, targetBoxId)
      setSelLeft(new Set())
      setSelRight(new Set())
      pulse(
        direction === 'toLocation'
          ? `Moved ${ids.length} to ${locationTitle}`
          : `Moved ${ids.length} to ${bag.label}`,
        ids.length,
      )
    } finally {
      setBusy(false)
    }
  }

  const toggle = (side: 'left' | 'right', id: Id) => {
    const setter = side === 'left' ? setSelLeft : setSelRight
    setter((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const selectAll = (side: 'left' | 'right') => {
    const items = side === 'left' ? leftItems : rightItems
    const ids = new Set((items ?? []).map((it) => it.id))
    if (side === 'left') setSelLeft(ids)
    else setSelRight(ids)
  }

  const clearSel = (side: 'left' | 'right') => {
    if (side === 'left') setSelLeft(new Set())
    else setSelRight(new Set())
  }

  const onDrop = (target: 'left' | 'right', itemId: Id) => {
    if (!stashContainerId) return
    const fromLeft = (leftItems ?? []).some((it) => it.id === itemId)
    const fromRight = (rightItems ?? []).some((it) => it.id === itemId)
    if (target === 'left' && fromRight && stashContainerId) {
      void moveItems([itemId], stashContainerId, 'toLocation')
    } else if (target === 'right' && fromLeft) {
      void moveItems([itemId], bag.id, 'toBag')
    }
    setDragItemId(null)
  }

  return (
    <div
      className={cn(
        'flex flex-col',
        fillHeight ? 'min-h-0 flex-1 overflow-hidden gap-2' : compact ? 'gap-2' : 'gap-3',
      )}
    >
      <div className="flex shrink-0 items-center justify-center gap-2 text-center">
        <span className="truncate text-sm font-bold text-slate-800">{locationTitle}</span>
        <span className="text-lg text-brand-500">←→</span>
        <span className="flex items-center gap-1 truncate text-sm font-bold text-slate-800">
          <span>{containerEmoji(bag.containerType)}</span>
          {bag.label}
        </span>
      </div>

      {stashOptions.length > 1 && (
        <div className="flex shrink-0 gap-1.5 overflow-x-auto pb-0.5">
          {stashOptions.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => {
                onStashChange(c.id)
                setSelLeft(new Set())
              }}
              className={cn(
                'shrink-0 rounded-full border px-2.5 py-1 text-xs font-medium',
                c.id === stashContainerId
                  ? 'border-brand-500 bg-brand-50 text-brand-700'
                  : 'border-border bg-white text-slate-600',
              )}
            >
              {c.label}
            </button>
          ))}
        </div>
      )}

      {!stashContainerId ? (
        <p className="rounded-xl bg-amber-50 px-3 py-3 text-sm text-amber-800">
          Add a container at {locationTitle} to transfer items into.
        </p>
      ) : (
        <div
          className={cn(
            'flex min-h-0 flex-col',
            fillHeight ? 'flex-1 overflow-hidden gap-2' : 'gap-2',
          )}
        >
          <div
            className={cn(
              'grid min-h-0 grid-cols-2 gap-2 overflow-hidden',
              fillHeight
                ? 'flex-1'
                : compact
                  ? 'h-[min(32vh,14rem)]'
                  : 'h-[min(40vh,18rem)]',
            )}
          >
            <SideColumn
              title={stash?.label ?? locationTitle}
              summary={leftSummary}
              items={leftItems ?? []}
              selected={selLeft}
              onToggle={(id) => toggle('left', id)}
              dropHighlight={dragItemId != null && (rightItems ?? []).some((it) => it.id === dragItemId)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => dragItemId && onDrop('left', dragItemId)}
              draggable
              onItemDragStart={setDragItemId}
              onItemDragEnd={() => setDragItemId(null)}
            />
            <SideColumn
              title={bag.label}
              summary={rightSummary}
              items={rightItems ?? []}
              selected={selRight}
              onToggle={(id) => toggle('right', id)}
              dropHighlight={dragItemId != null && (leftItems ?? []).some((it) => it.id === dragItemId)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => dragItemId && onDrop('right', dragItemId)}
              draggable
              onItemDragStart={setDragItemId}
              onItemDragEnd={() => setDragItemId(null)}
            />
          </div>

          <TransferActionBar
            staticBar={fillHeight}
            busy={busy}
            flash={flash}
            locationTitle={locationTitle}
            bagLabel={bag.label}
            stashContainerId={stashContainerId}
            selLeft={selLeft}
            selRight={selRight}
            leftCount={leftItems?.length ?? 0}
            rightCount={rightItems?.length ?? 0}
            onSelectAllLeft={() => selectAll('left')}
            onClearLeft={() => clearSel('left')}
            onSelectAllRight={() => selectAll('right')}
            onClearRight={() => clearSel('right')}
            onMoveRightToLocation={() =>
              stashContainerId &&
              moveItems([...selRight], stashContainerId, 'toLocation')
            }
            onMoveLeftToBag={() => moveItems([...selLeft], bag.id, 'toBag')}
            onMoveAllToLocation={() =>
              stashContainerId &&
              moveItems(
                (rightItems ?? []).map((it) => it.id),
                stashContainerId,
                'toLocation',
              )
            }
            onMoveAllToBag={() =>
              moveItems((leftItems ?? []).map((it) => it.id), bag.id, 'toBag')
            }
          />
        </div>
      )}

      {flash && !stashContainerId && (
        <p className="animate-pulse rounded-xl bg-emerald-50 px-3 py-2 text-center text-sm font-medium text-emerald-700">
          {flash}
        </p>
      )}
    </div>
  )
}

function TransferActionBar({
  staticBar,
  busy,
  flash,
  locationTitle,
  bagLabel,
  stashContainerId,
  selLeft,
  selRight,
  leftCount,
  rightCount,
  onSelectAllLeft,
  onClearLeft,
  onSelectAllRight,
  onClearRight,
  onMoveRightToLocation,
  onMoveLeftToBag,
  onMoveAllToLocation,
  onMoveAllToBag,
}: {
  staticBar?: boolean
  busy: boolean
  flash?: string
  locationTitle: string
  bagLabel: string
  stashContainerId: Id | null
  selLeft: Set<Id>
  selRight: Set<Id>
  leftCount: number
  rightCount: number
  onSelectAllLeft: () => void
  onClearLeft: () => void
  onSelectAllRight: () => void
  onClearRight: () => void
  onMoveRightToLocation: () => void
  onMoveLeftToBag: () => void
  onMoveAllToLocation: () => void
  onMoveAllToBag: () => void
}) {
  return (
    <div
      className={cn(
        'z-10 shrink-0 space-y-2 border-t border-border bg-canvas px-0.5 pt-2 pb-0.5',
        staticBar ? '' : 'sticky bottom-0 -mx-1 mt-1 bg-canvas/95 pt-3 backdrop-blur-sm',
      )}
    >
      {flash && (
        <p className="animate-pulse rounded-lg bg-emerald-50 px-2 py-1.5 text-center text-xs font-medium text-emerald-700">
          {flash}
        </p>
      )}

      <div className="flex flex-wrap gap-1.5">
        <MiniAction label="All ←" onClick={onSelectAllLeft} />
        <MiniAction label="Clear ←" onClick={onClearLeft} />
        <MiniAction label="All →" onClick={onSelectAllRight} />
        <MiniAction label="Clear →" onClick={onClearRight} />
      </div>

      <div className="flex gap-2">
        <Button
          block
          variant="secondary"
          size="sm"
          disabled={busy || selRight.size === 0 || !stashContainerId}
          leftIcon={<ChevronLeftIcon width={16} height={16} />}
          onClick={onMoveRightToLocation}
        >
          {selRight.size > 0 ? `Move ${selRight.size} ←` : 'Move ←'}
        </Button>
        <Button
          block
          size="sm"
          disabled={busy || selLeft.size === 0}
          onClick={onMoveLeftToBag}
        >
          {selLeft.size > 0 ? `Move ${selLeft.size} →` : 'Move →'}
          <ChevronRightIcon width={16} height={16} />
        </Button>
      </div>

      <div className="flex flex-wrap gap-1.5">
        <Button
          variant="ghost"
          size="sm"
          disabled={busy || rightCount === 0 || !stashContainerId}
          onClick={onMoveAllToLocation}
        >
          All to {locationTitle}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          disabled={busy || leftCount === 0}
          onClick={onMoveAllToBag}
        >
          All to {bagLabel}
        </Button>
      </div>
    </div>
  )
}

function SideColumn({
  title,
  summary,
  items,
  selected,
  onToggle,
  dropHighlight,
  onDragOver,
  onDrop,
  draggable,
  onItemDragStart,
  onItemDragEnd,
}: {
  title: string
  summary: ReturnType<typeof summarizeItems>
  items: Item[]
  selected: Set<Id>
  onToggle: (id: Id) => void
  dropHighlight?: boolean
  onDragOver?: (e: React.DragEvent) => void
  onDrop?: () => void
  draggable?: boolean
  onItemDragStart?: (id: Id) => void
  onItemDragEnd?: () => void
}) {
  return (
    <Card
      className={cn(
        'flex h-full min-h-0 flex-col overflow-hidden transition-colors',
        dropHighlight && 'ring-2 ring-brand-400 ring-offset-1',
      )}
      onDragOver={onDragOver}
      onDrop={(e) => {
        e.preventDefault()
        onDrop?.()
      }}
    >
      <div className="border-b border-border bg-surface-muted px-2.5 py-2">
        <p className="truncate text-xs font-semibold text-slate-800">{title}</p>
        <p className="text-[10px] text-slate-500">
          {summary.itemCount} item{summary.itemCount === 1 ? '' : 's'}
          {summary.value > 0 ? ` · ${formatCurrency(summary.value)}` : ''}
        </p>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1.5">
        {items.length === 0 ? (
          <p className="py-8 text-center text-[11px] text-slate-400">Empty</p>
        ) : (
          <div className="flex flex-col gap-1">
            {items.map((item) => (
            <ItemTile
              key={item.id}
              item={item}
              selected={selected.has(item.id)}
              onToggle={() => onToggle(item.id)}
              draggable={draggable}
              onDragStart={() => onItemDragStart?.(item.id)}
              onDragEnd={onItemDragEnd}
            />
          ))}
          </div>
        )}
      </div>
    </Card>
  )
}

function ItemTile({
  item,
  selected,
  onToggle,
  draggable,
  onDragStart,
  onDragEnd,
}: {
  item: Item
  selected: boolean
  onToggle: () => void
  draggable?: boolean
  onDragStart?: () => void
  onDragEnd?: () => void
}) {
  const url = useObjectUrl(item.photo)
  const lineValue = (item.value ?? 0) * (item.quantity ?? 1)

  return (
    <button
      type="button"
      draggable={draggable}
      onDragStart={(e) => {
        onDragStart?.()
        e.dataTransfer.setData('text/plain', item.id)
        e.dataTransfer.effectAllowed = 'move'
      }}
      onDragEnd={onDragEnd}
      onClick={onToggle}
      className={cn(
        'flex items-center gap-2 rounded-lg border p-1.5 text-left transition-all active:scale-[0.98]',
        selected
          ? 'border-brand-500 bg-brand-50 shadow-sm'
          : 'border-border bg-white active:bg-surface-muted',
      )}
    >
      <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-md bg-surface-muted">
        {url ? (
          <img src={url} alt="" className="h-full w-full object-cover" />
        ) : (
          <span className="text-base">🏷️</span>
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-xs font-medium text-slate-800">{item.name}</span>
        <span className="block text-[10px] text-slate-400">
          {item.quantity > 1 ? `×${item.quantity}` : '×1'}
          {lineValue > 0 ? ` · ${formatCurrency(lineValue)}` : ''}
        </span>
      </span>
      {selected && (
        <CheckIcon width={14} height={14} className="shrink-0 text-brand-600" />
      )}
    </button>
  )
}

function MiniAction({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-lg border border-border bg-white px-2 py-1 text-[10px] font-medium text-slate-600 active:bg-surface-muted"
    >
      {label}
    </button>
  )
}
