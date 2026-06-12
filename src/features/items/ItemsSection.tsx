import { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { itemsRepo } from '@/db/repositories'
import type { Item } from '@/types'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { TextField, TextAreaField } from '@/components/ui/Field'
import { Spinner } from '@/components/ui/Spinner'
import { ExternalLinkIcon, LockIcon, PlusIcon, TrashIcon } from '@/components/ui/Icon'
import { formatCurrency, formatDate } from '@/lib/format'
import { useObjectUrl } from '@/lib/useObjectUrl'
import { captureItemPhoto, removeImageBackground } from '@/lib/photo'
import { openExternal } from '@/lib/openExternal'
import { usePro } from '@/features/pro/ProContext'
import { isOverdue, lendItem, returnItem } from '@/features/lending/lending'

interface ItemsSectionProps {
  boxId: string
  /** Open the "Add item" editor immediately (e.g. from a dashboard shortcut). */
  autoAddItem?: boolean | number
}

export function ItemsSection({ boxId, autoAddItem }: ItemsSectionProps) {
  const items = useLiveQuery(() => itemsRepo.listByBox(boxId), [boxId])
  const [editing, setEditing] = useState<Item | 'new' | null>(null)

  useEffect(() => {
    if (autoAddItem) setEditing('new')
  }, [autoAddItem])

  const total = useMemo(
    () =>
      (items ?? []).reduce(
        (sum, i) => sum + (i.value ?? 0) * (i.quantity ?? 1),
        0,
      ),
    [items],
  )

  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold tracking-wide text-slate-500 uppercase">
          Contents{items ? ` (${items.length})` : ''}
        </h2>
        <Button
          size="sm"
          variant="secondary"
          leftIcon={<PlusIcon width={16} height={16} />}
          onClick={() => setEditing('new')}
        >
          Add item
        </Button>
      </div>

      {items && items.length === 0 ? (
        <Card className="p-5 text-center text-sm text-slate-500">
          No items recorded in this container yet.
        </Card>
      ) : (
        <div className="grid grid-cols-3 gap-2.5">
          {(items ?? []).map((item) => (
            <ItemTile key={item.id} item={item} onClick={() => setEditing(item)} />
          ))}
        </div>
      )}

      {total > 0 && (
        <div className="flex items-center justify-between rounded-xl bg-surface-muted px-4 py-2.5 text-sm">
          <span className="text-slate-500">Container value</span>
          <span className="font-semibold text-slate-900">
            {formatCurrency(total)}
          </span>
        </div>
      )}

      <ItemEditor
        boxId={boxId}
        editing={editing}
        onClose={() => setEditing(null)}
      />
    </section>
  )
}

function ItemTile({ item, onClick }: { item: Item; onClick: () => void }) {
  const url = useObjectUrl(item.photo)
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex flex-col gap-1.5 text-left"
    >
      <div className="relative aspect-square overflow-hidden rounded-xl border border-border bg-surface-muted">
        {url ? (
          <img src={url} alt={item.name} className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-slate-100 to-slate-200 text-2xl font-bold text-slate-400">
            {item.name.charAt(0).toUpperCase()}
          </div>
        )}
        {item.quantity > 1 && (
          <span className="absolute right-1.5 top-1.5 rounded-md bg-slate-900/80 px-1.5 py-0.5 text-xs font-semibold text-white">
            ×{item.quantity}
          </span>
        )}
        {item.lentTo && (
          <span className="absolute bottom-1.5 left-1.5 rounded-md bg-amber-500/95 px-1.5 py-0.5 text-[10px] font-bold text-white">
            📤 lent
          </span>
        )}
      </div>
      <div className="px-0.5">
        <p className="truncate text-sm font-medium text-slate-800">{item.name}</p>
        {item.value != null && (
          <p className="text-xs text-slate-400">{formatCurrency(item.value)}</p>
        )}
      </div>
    </button>
  )
}

interface ItemEditorProps {
  boxId: string
  editing: Item | 'new' | null
  onClose: () => void
}

function ItemEditor({ boxId, editing, onClose }: ItemEditorProps) {
  const open = editing !== null
  const item = editing && editing !== 'new' ? editing : null
  return (
    <Modal open={open} onClose={onClose} title={item ? 'Edit item' : 'Add item'}>
      {open && (
        <ItemForm key={item?.id ?? 'new'} boxId={boxId} item={item} onDone={onClose} />
      )}
    </Modal>
  )
}

interface ItemFormProps {
  boxId: string
  item: Item | null
  onDone: () => void
}

function ItemForm({ boxId, item, onDone }: ItemFormProps) {
  const { isPro, openPaywall } = usePro()
  const [name, setName] = useState(item?.name ?? '')
  const [quantity, setQuantity] = useState(String(item?.quantity ?? 1))
  const [value, setValue] = useState(item?.value != null ? String(item.value) : '')
  const [notes, setNotes] = useState(item?.notes ?? '')
  const [photo, setPhoto] = useState<Blob | null>(item?.photo ?? null)
  const [busy, setBusy] = useState<null | 'photo' | 'bg' | 'save'>(null)
  const [error, setError] = useState<string>()
  const [lendOpen, setLendOpen] = useState(false)
  const [lendTo, setLendTo] = useState('')
  const [lendDue, setLendDue] = useState('')

  const photoUrl = useObjectUrl(photo)

  const choosePhoto = async () => {
    setBusy('photo')
    try {
      const blob = await captureItemPhoto()
      if (blob) setPhoto(blob)
    } finally {
      setBusy(null)
    }
  }

  const removeBg = async () => {
    if (!photo) return
    if (!isPro) {
      openPaywall('background-removal')
      return
    }
    setBusy('bg')
    setError(undefined)
    try {
      const out = await removeImageBackground(photo)
      setPhoto(out)
    } catch {
      setError('Background removal failed. The photo was kept unchanged.')
    } finally {
      setBusy(null)
    }
  }

  const save = async () => {
    if (!name.trim()) {
      setError('Please enter an item name.')
      return
    }
    setBusy('save')
    const qty = Math.max(1, Number.parseInt(quantity, 10) || 1)
    const parsedValue = value.trim() === '' ? undefined : Number(value)
    const payload = {
      name: name.trim(),
      quantity: qty,
      value:
        parsedValue != null && Number.isFinite(parsedValue) && parsedValue >= 0
          ? parsedValue
          : undefined,
      notes: notes.trim() || undefined,
      photo: photo ?? undefined,
    }
    if (item) {
      await itemsRepo.update(item.id, payload)
    } else {
      await itemsRepo.create({ boxId, ...payload })
    }
    onDone()
  }

  const remove = async () => {
    if (item) await itemsRepo.remove(item.id)
    onDone()
  }

  const searchOnline = () => {
    const term = name.trim()
    if (!term) return
    const url = `https://www.google.com/search?q=${encodeURIComponent(`${term} buy`)}`
    void openExternal(url)
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Photo */}
      <div className="flex items-center gap-4">
        <div className="h-20 w-20 shrink-0 overflow-hidden rounded-xl border border-border bg-surface-muted">
          {photoUrl ? (
            <img src={photoUrl} alt="Item" className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-xs text-slate-400">
              No photo
            </div>
          )}
        </div>
        <div className="flex flex-1 flex-col gap-2">
          <Button
            size="sm"
            variant="secondary"
            disabled={busy !== null}
            onClick={choosePhoto}
          >
            {busy === 'photo' ? 'Opening...' : photo ? 'Replace photo' : 'Add photo'}
          </Button>
          {photo && (
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="ghost"
                disabled={busy !== null}
                onClick={removeBg}
              >
                {busy === 'bg' ? (
                  <span className="flex items-center gap-1.5">
                    <Spinner className="h-4 w-4" /> Working
                  </span>
                ) : (
                  <span className="flex items-center gap-1.5">
                    {!isPro && <LockIcon width={14} height={14} />}
                    Remove background
                  </span>
                )}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="text-red-600"
                disabled={busy !== null}
                onClick={() => setPhoto(null)}
              >
                Clear
              </Button>
            </div>
          )}
        </div>
      </div>

      <TextField
        label="Item name"
        placeholder="e.g. Cordless drill"
        value={name}
        onChange={(e) => {
          setName(e.target.value)
          setError(undefined)
        }}
        autoFocus
      />
      <div className="grid grid-cols-2 gap-3">
        <TextField
          label="Quantity"
          type="number"
          inputMode="numeric"
          min={1}
          value={quantity}
          onChange={(e) => setQuantity(e.target.value)}
        />
        <TextField
          label="Value (each)"
          type="number"
          inputMode="decimal"
          min={0}
          step="0.01"
          placeholder="0.00"
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
      </div>
      <Button
        variant="ghost"
        block
        disabled={!name.trim()}
        onClick={searchOnline}
        leftIcon={<ExternalLinkIcon width={16} height={16} />}
      >
        Search in browser
      </Button>
      <TextAreaField
        label="Notes"
        hint="Optional"
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
      />

      {/* Lending Ledger (Pro) — only for items that already exist. */}
      {item && item.lentTo ? (
        <div className="flex flex-col gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3">
          <p className="text-sm font-semibold text-amber-900">
            📤 Lent to {item.lentTo}
          </p>
          <p className={isOverdue(item) ? 'text-xs font-semibold text-red-600' : 'text-xs text-amber-700'}>
            {item.lentDueAt
              ? `${isOverdue(item) ? '⚠️ Overdue — was due' : 'Due back'} ${formatDate(item.lentDueAt)}`
              : item.lentAt
                ? `Out since ${formatDate(item.lentAt)}`
                : 'No due date set'}
          </p>
          <Button
            size="sm"
            variant="secondary"
            onClick={async () => {
              await returnItem(item)
              onDone()
            }}
          >
            ↩ Mark returned
          </Button>
        </div>
      ) : item && lendOpen ? (
        <div className="flex flex-col gap-2 rounded-xl border border-border bg-surface-muted p-3">
          <TextField
            label="Lend to"
            placeholder="e.g. Dave"
            value={lendTo}
            onChange={(e) => setLendTo(e.target.value)}
          />
          <TextField
            label="Due back (optional)"
            type="date"
            value={lendDue}
            onChange={(e) => setLendDue(e.target.value)}
          />
          <div className="flex gap-2">
            <Button size="sm" variant="ghost" onClick={() => setLendOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              block
              disabled={!lendTo.trim()}
              onClick={async () => {
                const due = lendDue ? new Date(`${lendDue}T12:00:00`).getTime() : undefined
                await lendItem(item, lendTo, due)
                onDone()
              }}
            >
              📤 Lend it out
            </Button>
          </div>
        </div>
      ) : item ? (
        <Button
          variant="ghost"
          block
          onClick={() => {
            if (!isPro) {
              openPaywall('lending')
              return
            }
            setLendOpen(true)
          }}
        >
          <span className="flex items-center gap-1.5">
            {!isPro && <LockIcon width={14} height={14} />}
            📤 Lend out…
          </span>
        </Button>
      ) : null}

      {error && <p className="text-xs text-red-600">{error}</p>}

      <div className="flex gap-3">
        {item && (
          <Button
            variant="danger"
            disabled={busy !== null}
            onClick={remove}
            aria-label="Delete item"
            leftIcon={<TrashIcon width={18} height={18} />}
          >
            Delete
          </Button>
        )}
        <Button block disabled={busy !== null} onClick={save}>
          {busy === 'save' ? 'Saving...' : item ? 'Save' : 'Add item'}
        </Button>
      </div>
    </div>
  )
}
