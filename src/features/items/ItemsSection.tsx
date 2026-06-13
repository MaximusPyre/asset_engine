import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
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
import { SpinCaptureModal } from '@/features/scan3d/SpinCaptureModal'
import { Model3DViewer } from '@/features/scan3d/Model3DViewer'
import { createMesh3DTask, Mesh3DError } from '@/features/scan3d/mesh3d'
import { useItemMeshTasks } from '@/features/scan3d/useItemMesh'
import { emitLoot } from '@/features/game/wallet'
import { captureReceipt, isReceiptScanSupported } from './receiptOcr'
import { STATUS_BADGE, isOwned, markItemStatus, netGain } from './provenance'
import { ReceiptImportSheet } from './ReceiptImportSheet'
import { receiptImportEnabled } from './receiptImport'
import type { ItemStatus } from '@/types'

interface ItemsSectionProps {
  boxId: string
  /** Open the "Add item" editor immediately (e.g. from a dashboard shortcut). */
  autoAddItem?: boolean | number
  /** Open a specific item's editor (deep link from Insurance Readiness). */
  editItemId?: string
}

export function ItemsSection({ boxId, autoAddItem, editItemId }: ItemsSectionProps) {
  const navigate = useNavigate()
  const items = useLiveQuery(() => itemsRepo.listByBox(boxId), [boxId])
  const [editing, setEditing] = useState<Item | 'new' | null>(null)
  const [importing, setImporting] = useState(false)
  const [consumedDeepLink, setConsumedDeepLink] = useState(false)
  // Finishes any in-flight item 3D scans (AI mesh builds) for this container.
  useItemMeshTasks(items)

  useEffect(() => {
    if (autoAddItem) setEditing('new')
  }, [autoAddItem])

  useEffect(() => {
    if (!editItemId || consumedDeepLink || !items) return
    const target = items.find((it) => it.id === editItemId)
    if (target) {
      navigate(`/items/${target.id}`)
      setConsumedDeepLink(true)
    }
  }, [editItemId, items, consumedDeepLink, navigate])

  const total = useMemo(
    () =>
      (items ?? []).reduce(
        (sum, i) =>
          i.status != null && i.status !== 'owned'
            ? sum
            : sum + (i.value ?? 0) * (i.quantity ?? 1),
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
        <div className="flex items-center gap-2">
          {receiptImportEnabled() && (
            <Button size="sm" variant="secondary" onClick={() => setImporting(true)}>
              🧾 Receipt
            </Button>
          )}
          <Button
            size="sm"
            variant="secondary"
            leftIcon={<PlusIcon width={16} height={16} />}
            onClick={() => setEditing('new')}
          >
            Add item
          </Button>
        </div>
      </div>

      {items && items.length === 0 ? (
        <Card className="p-5 text-center text-sm text-slate-500">
          No items recorded in this container yet.
        </Card>
      ) : (
        <div className="grid grid-cols-3 gap-2.5">
          {(items ?? []).map((item) => (
            <ItemTile key={item.id} item={item} onClick={() => navigate(`/items/${item.id}`)} />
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
      <ReceiptImportSheet
        boxId={boxId}
        open={importing}
        onClose={() => setImporting(false)}
      />
    </section>
  )
}

function ItemTile({ item, onClick }: { item: Item; onClick: () => void }) {
  // The scan cutout beats the raw photo as a thumbnail (clean background).
  const url = useObjectUrl(item.modelIcon ?? item.photo)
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
        {item.model3d != null && (
          <span className="absolute left-1.5 top-1.5 rounded-md bg-violet-600/90 px-1.5 py-0.5 text-[10px] font-bold text-white">
            🧊 3D
          </span>
        )}
        {item.model3dTaskId && (
          <span className="absolute left-1.5 top-1.5 animate-pulse rounded-md bg-violet-500/90 px-1.5 py-0.5 text-[10px] font-bold text-white">
            ✨ building…
          </span>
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
        {item.status && item.status !== 'owned' && (
          <span className="absolute inset-x-0 bottom-0 bg-slate-900/75 py-1 text-center text-[10px] font-bold tracking-wide text-white uppercase">
            {STATUS_BADGE[item.status]}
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
  /** Focus name field on open (off on read-only detail pages). */
  autoFocus?: boolean
  /** Hide link when already on the full item page. */
  hideFullPageLink?: boolean
}

/** The full item editor — shared by the container modal and the item detail page. */
export function ItemForm({
  boxId,
  item,
  onDone,
  autoFocus = true,
  hideFullPageLink = false,
}: ItemFormProps) {
  const navigate = useNavigate()
  const { isPro, openPaywall } = usePro()
  const [name, setName] = useState(item?.name ?? '')
  const [quantity, setQuantity] = useState(String(item?.quantity ?? 1))
  const [value, setValue] = useState(item?.value != null ? String(item.value) : '')
  const [notes, setNotes] = useState(item?.notes ?? '')
  const [photo, setPhoto] = useState<Blob | null>(item?.photo ?? null)
  const [busy, setBusy] = useState<null | 'photo' | 'bg' | 'receipt' | 'save'>(null)
  const [error, setError] = useState<string>()
  const [lendOpen, setLendOpen] = useState(false)
  const [lendTo, setLendTo] = useState('')
  const [lendDue, setLendDue] = useState('')
  // Provenance: the paper trail that makes the insurance ledger real.
  const [purchaseDate, setPurchaseDate] = useState(item?.purchaseDate ?? '')
  const [purchaseCost, setPurchaseCost] = useState(
    item?.purchaseCost != null ? String(item.purchaseCost) : '',
  )
  const [receipt, setReceipt] = useState<Blob | null>(item?.receipt ?? null)
  const [receiptMsg, setReceiptMsg] = useState<string>()
  const [sellOpen, setSellOpen] = useState(false)
  const [sellPrice, setSellPrice] = useState('')
  const [sellFees, setSellFees] = useState('')
  // Item 3D scan (Pro): orbit capture → AI mesh, like containers & furniture.
  const [scan3dOpen, setScan3dOpen] = useState(false)
  const [show3d, setShow3d] = useState(false)
  const [scanMsg, setScanMsg] = useState<string | null>(null)

  const photoUrl = useObjectUrl(photo)
  const receiptUrl = useObjectUrl(receipt)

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

  const scanReceipt = async () => {
    setBusy('receipt')
    setError(undefined)
    setReceiptMsg(undefined)
    try {
      const scan = await captureReceipt()
      if (!scan) return
      setReceipt(scan.receipt)
      const found: string[] = []
      if (scan.purchaseDate) {
        setPurchaseDate(scan.purchaseDate)
        found.push(`date ${scan.purchaseDate}`)
      }
      if (scan.purchaseCost != null) {
        setPurchaseCost(String(scan.purchaseCost))
        found.push(`total ${formatCurrency(scan.purchaseCost)}`)
      }
      setReceiptMsg(
        found.length > 0
          ? `🧾 Receipt saved — auto-filled ${found.join(' and ')}. Double-check before saving.`
          : '🧾 Receipt saved. Couldn\u2019t auto-read the date/total — fill them in below.',
      )
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Receipt scan failed.')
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
    const parsedCost = purchaseCost.trim() === '' ? undefined : Number(purchaseCost)
    const payload = {
      name: name.trim(),
      quantity: qty,
      value:
        parsedValue != null && Number.isFinite(parsedValue) && parsedValue >= 0
          ? parsedValue
          : undefined,
      notes: notes.trim() || undefined,
      photo: photo ?? undefined,
      purchaseDate: purchaseDate || undefined,
      purchaseCost:
        parsedCost != null && Number.isFinite(parsedCost) && parsedCost >= 0
          ? parsedCost
          : undefined,
      receipt: receipt ?? undefined,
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
      {item && !hideFullPageLink && (
        <button
          type="button"
          onClick={() => {
            onDone()
            navigate(`/items/${item.id}`)
          }}
          className="rounded-xl border border-brand-200 bg-brand-50 px-3 py-2 text-xs font-semibold text-brand-700"
        >
          Open full item page →
        </button>
      )}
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

      {/* 3D scan (Pro) — saved items only (the scan attaches to the record). */}
      {item && (
        <div className="flex flex-col gap-2">
          {item.model3dTaskId ? (
            <p className="rounded-xl bg-violet-50 px-3 py-2 text-xs font-semibold text-violet-700">
              ✨ Building this item's 3D model… it attaches automatically
              (1–5 min). You can close this.
            </p>
          ) : (
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  if (!isPro) return openPaywall('item-3d')
                  setScanMsg(null)
                  setScan3dOpen(true)
                }}
                className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-violet-300 bg-violet-50 px-3 py-2 text-xs font-semibold text-violet-700"
              >
                {!isPro && <LockIcon width={14} height={14} />}
                🧊 {item.model3d ? 'Rescan in 3D' : '3D scan this item'}
              </button>
              {item.model3d && (
                <button
                  type="button"
                  onClick={() => setShow3d((v) => !v)}
                  className="rounded-xl border border-violet-300 bg-white px-3 py-2 text-xs font-semibold text-violet-700"
                >
                  {show3d ? 'Hide 3D' : 'View 3D'}
                </button>
              )}
            </div>
          )}
          {show3d && item.model3d && <Model3DViewer glb={item.model3d} />}
          {scanMsg && (
            <p className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">{scanMsg}</p>
          )}
        </div>
      )}

      <TextField
        label="Item name"
        placeholder="e.g. Cordless drill"
        value={name}
        onChange={(e) => {
          setName(e.target.value)
          setError(undefined)
        }}
        autoFocus={autoFocus}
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

      {/* Provenance: receipt + purchase record. This is the insurance ledger. */}
      <div className="flex flex-col gap-2.5 rounded-xl border border-border bg-surface-muted p-3">
        <div className="flex items-center justify-between">
          <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
            🧾 Proof of purchase
          </p>
          {receipt && (
            <button
              type="button"
              className="text-xs font-medium text-red-600"
              onClick={() => setReceipt(null)}
            >
              Remove
            </button>
          )}
        </div>
        <div className="flex items-center gap-3">
          {receiptUrl && (
            <img
              src={receiptUrl}
              alt="Receipt"
              className="h-14 w-14 shrink-0 rounded-lg border border-border object-cover"
            />
          )}
          {isReceiptScanSupported() && (
            <Button
              size="sm"
              variant="secondary"
              block
              disabled={busy !== null}
              onClick={scanReceipt}
            >
              {busy === 'receipt' ? (
                <span className="flex items-center gap-1.5">
                  <Spinner className="h-4 w-4" /> Reading…
                </span>
              ) : receipt ? (
                'Replace receipt'
              ) : (
                'Add receipt — auto-fills date & cost'
              )}
            </Button>
          )}
        </div>
        {receiptMsg && <p className="text-xs text-emerald-700">{receiptMsg}</p>}
        <div className="grid grid-cols-2 gap-3">
          <TextField
            label="Purchased on"
            type="date"
            value={purchaseDate}
            onChange={(e) => setPurchaseDate(e.target.value)}
          />
          <TextField
            label="Paid (each)"
            type="number"
            inputMode="decimal"
            min={0}
            step="0.01"
            placeholder="0.00"
            value={purchaseCost}
            onChange={(e) => setPurchaseCost(e.target.value)}
          />
        </div>
      </div>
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

      {/* Lifecycle: sold/lost/stolen/donated — items never leave the ledger. */}
      {item && !isOwned(item) ? (
        <div className="flex flex-col gap-2 rounded-xl border border-slate-300 bg-slate-100 p-3">
          <p className="text-sm font-semibold text-slate-700">
            {STATUS_BADGE[item.status as Exclude<ItemStatus, 'owned'>]}
            {item.status === 'sold' && item.soldAt ? ` · ${formatDate(item.soldAt)}` : ''}
          </p>
          {item.status === 'sold' && item.soldPrice != null && (
            <p className="text-xs text-slate-500">
              Sold for {formatCurrency(item.soldPrice)}
              {item.soldFees ? ` − ${formatCurrency(item.soldFees)} fees` : ''}
              {netGain(item) != null && (
                <span className={netGain(item)! >= 0 ? 'font-semibold text-emerald-600' : 'font-semibold text-red-600'}>
                  {' '}· net {netGain(item)! >= 0 ? '+' : ''}{formatCurrency(netGain(item)!)}
                </span>
              )}
            </p>
          )}
          <p className="text-[11px] text-slate-400">
            Kept in your ledger for provenance & insurance history.
          </p>
          <Button
            size="sm"
            variant="secondary"
            onClick={async () => {
              await markItemStatus(item, 'owned')
              onDone()
            }}
          >
            ↩ I own this again
          </Button>
        </div>
      ) : item && sellOpen ? (
        <div className="flex flex-col gap-2 rounded-xl border border-border bg-surface-muted p-3">
          <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
            💰 Record sale
          </p>
          <div className="grid grid-cols-2 gap-3">
            <TextField
              label="Sold for (each)"
              type="number"
              inputMode="decimal"
              min={0}
              step="0.01"
              placeholder="0.00"
              value={sellPrice}
              onChange={(e) => setSellPrice(e.target.value)}
            />
            <TextField
              label="Fees (each)"
              type="number"
              inputMode="decimal"
              min={0}
              step="0.01"
              placeholder="0.00"
              value={sellFees}
              onChange={(e) => setSellFees(e.target.value)}
            />
          </div>
          {item.purchaseCost != null && sellPrice.trim() !== '' && (
            <p className="text-xs text-slate-500">
              Net gain after fees:{' '}
              <span className="font-semibold">
                {formatCurrency(
                  (Number(sellPrice) - (Number(sellFees) || 0) - item.purchaseCost) *
                    (item.quantity ?? 1),
                )}
              </span>
            </p>
          )}
          <div className="flex gap-2">
            <Button size="sm" variant="ghost" onClick={() => setSellOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              block
              disabled={sellPrice.trim() === '' || !Number.isFinite(Number(sellPrice))}
              onClick={async () => {
                await markItemStatus(item, 'sold', {
                  soldPrice: Number(sellPrice),
                  soldFees: sellFees.trim() === '' ? undefined : Number(sellFees),
                })
                onDone()
              }}
            >
              💰 Mark sold
            </Button>
          </div>
        </div>
      ) : item ? (
        <div className="flex gap-2">
          <Button size="sm" variant="ghost" block onClick={() => setSellOpen(true)}>
            💰 Sold…
          </Button>
          <Button
            size="sm"
            variant="ghost"
            block
            onClick={async () => {
              await markItemStatus(item, 'lost')
              onDone()
            }}
          >
            ❓ Lost
          </Button>
          <Button
            size="sm"
            variant="ghost"
            block
            onClick={async () => {
              await markItemStatus(item, 'stolen')
              onDone()
            }}
          >
            🚨 Stolen
          </Button>
        </div>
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

      <SpinCaptureModal
        open={scan3dOpen}
        subject="item"
        onClose={() => setScan3dOpen(false)}
        onComplete={async (frames, icon) => {
          if (!item) return
          try {
            const taskId = await createMesh3DTask(frames)
            await itemsRepo.update(item.id, {
              model3dTaskId: taskId,
              modelIcon: icon ?? undefined,
            })
            emitLoot('✨ 3D model building — check back in a few minutes!')
            onDone()
          } catch (err) {
            setScanMsg(
              err instanceof Mesh3DError
                ? err.message
                : 'Could not start the 3D build. Check the ⚙️ 3D provider settings.',
            )
          }
        }}
      />
    </div>
  )
}
