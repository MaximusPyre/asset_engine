import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { itemsRepo } from '@/db/repositories'
import type { Item, ItemKind } from '@/types'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { TextField, TextAreaField } from '@/components/ui/Field'
import { Spinner } from '@/components/ui/Spinner'
import { ExternalLinkIcon, LockIcon, PlusIcon, TrashIcon } from '@/components/ui/Icon'
import { formatCurrency, formatDate } from '@/lib/format'
import { useObjectUrl } from '@/lib/useObjectUrl'
import { PhotoEditor } from '@/components/PhotoEditor'
import { captureItemPhoto, removeImageBackground } from '@/lib/photo'
import { openExternal } from '@/lib/openExternal'
import { usePro } from '@/features/pro/ProContext'
import { useCapacity } from '@/features/pro/useCapacity'
import { CapacityLimitSheet, DiamondAdSheet } from '@/features/pro/CapacityLimitSheet'
import { maybeShowInterstitial } from '@/features/ads/interstitial'
import { isSurfaceEnabled } from '@/features/product/surface'
import { appraiseDiamondCost } from '@/features/game/economy'
import { AppraiseError, appraiseItems, appraiserMode } from '@/features/valuation/aiAppraise'
import { isOverdue, lendItem, returnItem } from '@/features/lending/lending'
import { SpinCaptureModal } from '@/features/scan3d/SpinCaptureModal'
import { Model3DViewer } from '@/features/scan3d/Model3DViewer'
import { createMesh3DTask, Mesh3DError } from '@/features/scan3d/mesh3d'
import { useItemMeshTasks } from '@/features/scan3d/useItemMesh'
import { emitLoot } from '@/features/game/wallet'
import { captureReceipt, isReceiptScanSupported } from './receiptOcr'
import { scanDocumentPage } from '@/features/documents/documentScanner'
import { displayNameFromFile, pickLocalFiles, pickedFileToScanResult } from '@/features/documents/filePicker'
import { FileBlobThumb } from '@/features/documents/FileBlobThumb'
import { isNativePlatform } from '@/lib/platform'
import { STATUS_BADGE, isOwned, markItemStatus, netGain } from './provenance'
import { ReceiptImportSheet } from './ReceiptImportSheet'
import { receiptImportEnabled } from './receiptImport'
import { identifyItemEnabled, identifyItemFromPhoto, IdentifyError } from './aiIdentify'
import { identifyItemDiamondCost } from '@/features/game/economy'
import { syncEbayListingPriceForItem, syncEbayListingPhotosForItem, EbayError } from '@/features/resell/ebayApi'
import { displayItemPhoto, itemPhotoList, MAX_ITEM_PHOTOS } from './itemPhotos'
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
  const { atLimit } = useCapacity()
  const items = useLiveQuery(() => itemsRepo.listByBox(boxId), [boxId])
  const [editing, setEditing] = useState<Item | 'new' | null>(null)
  const [importing, setImporting] = useState(false)
  const [consumedDeepLink, setConsumedDeepLink] = useState(false)
  const [capacityOpen, setCapacityOpen] = useState(false)
  // Finishes any in-flight item 3D scans (AI mesh builds) for this container.
  useItemMeshTasks(items)

  const openNewItem = () => {
    if (atLimit('items')) {
      setCapacityOpen(true)
      return
    }
    setEditing('new')
  }

  useEffect(() => {
    if (autoAddItem) openNewItem()
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
            onClick={openNewItem}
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
      <CapacityLimitSheet
        open={capacityOpen}
        entity="items"
        onClose={() => setCapacityOpen(false)}
      />
    </section>
  )
}

function ItemTile({ item, onClick }: { item: Item; onClick: () => void }) {
  // The scan cutout beats the raw photo as a thumbnail (clean background).
  const url = useObjectUrl(displayItemPhoto(item))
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
  const { atLimit } = useCapacity()
  const [diamondOpen, setDiamondOpen] = useState(false)
  const [capacityOpen, setCapacityOpen] = useState(false)
  const [appraising, setAppraising] = useState(false)
  const [appraiseMsg, setAppraiseMsg] = useState<string>()
  const [name, setName] = useState(item?.name ?? '')
  const [itemKind, setItemKind] = useState<ItemKind>(item?.itemKind ?? 'general')
  const [quantity, setQuantity] = useState(String(item?.quantity ?? 1))
  const [servingsTotal, setServingsTotal] = useState(
    String(item?.servingsTotal ?? item?.quantity ?? 1),
  )
  const [value, setValue] = useState(item?.value != null ? String(item.value) : '')
  const [notes, setNotes] = useState(item?.notes ?? '')
  const [photos, setPhotos] = useState<Blob[]>(() => itemPhotoList(item))
  const [busy, setBusy] = useState<null | 'photo' | 'bg' | 'receipt' | 'document' | 'identify' | 'scan3d' | 'save'>(null)
  const [error, setError] = useState<string>()
  /** New-item flow: auto-saved record so 3D scan can attach before "Add item". */
  const [savedDraft, setSavedDraft] = useState<Item | null>(null)
  const [identifyMsg, setIdentifyMsg] = useState<string>()
  const [lendOpen, setLendOpen] = useState(false)
  const [lendTo, setLendTo] = useState('')
  const [lendDue, setLendDue] = useState('')
  // Provenance: the paper trail that makes the insurance ledger real.
  const [purchaseDate, setPurchaseDate] = useState(item?.purchaseDate ?? '')
  const [purchaseCost, setPurchaseCost] = useState(
    item?.purchaseCost != null ? String(item.purchaseCost) : '',
  )
  const [weightLb, setWeightLb] = useState(item?.weightLb != null ? String(item.weightLb) : '')
  const [receipt, setReceipt] = useState<Blob | null>(item?.receipt ?? null)
  const [fileBlob, setFileBlob] = useState<Blob | null>(item?.fileBlob ?? null)
  const [fileName, setFileName] = useState(item?.fileName ?? '')
  const [ocrText, setOcrText] = useState(item?.ocrText ?? '')
  const [receiptMsg, setReceiptMsg] = useState<string>()
  const [sellOpen, setSellOpen] = useState(false)
  const [ebaySyncMsg, setEbaySyncMsg] = useState<string | null>(null)
  const [sellPrice, setSellPrice] = useState('')
  const [sellFees, setSellFees] = useState('')
  // Item 3D scan (Pro): orbit capture → AI mesh, like containers & furniture.
  const [scan3dOpen, setScan3dOpen] = useState(false)
  const [show3d, setShow3d] = useState(false)
  const [scanMsg, setScanMsg] = useState<string | null>(null)
  const [editingPhoto, setEditingPhoto] = useState<{ blob: Blob; index: number | 'new' } | null>(
    null,
  )

  const leadPhoto = photos[0] ?? null
  const receiptUrl = useObjectUrl(receipt)
  const activeItem = item ?? savedDraft
  const identifyCost = identifyItemDiamondCost(isPro)

  const buildPayload = (itemName: string) => {
    const qty = Math.max(1, Number.parseInt(quantity, 10) || 1)
    const parsedServings =
      itemKind === 'food'
        ? Math.max(qty, Number.parseInt(servingsTotal, 10) || qty)
        : undefined
    const parsedValue = value.trim() === '' ? undefined : Number(value)
    const parsedCost = purchaseCost.trim() === '' ? undefined : Number(purchaseCost)
    const parsedWeight = weightLb.trim() === '' ? undefined : Number(weightLb)
    const isDoc = itemKind === 'document' || itemKind === 'digital'
    return {
      name: itemName.trim(),
      itemKind: itemKind === 'general' ? undefined : itemKind,
      assetMedium:
        itemKind === 'digital' ? ('digital' as const) : itemKind === 'document' ? ('physical' as const) : undefined,
      quantity: qty,
      servingsTotal: parsedServings,
      value:
        parsedValue != null && Number.isFinite(parsedValue) && parsedValue >= 0
          ? parsedValue
          : undefined,
      notes: notes.trim() || undefined,
      photos: photos.length ? photos : undefined,
      photo: photos[0] ?? (isDoc ? fileBlob ?? undefined : undefined),
      purchaseDate: purchaseDate || undefined,
      purchaseCost:
        parsedCost != null && Number.isFinite(parsedCost) && parsedCost >= 0
          ? parsedCost
          : undefined,
      weightLb:
        parsedWeight != null && Number.isFinite(parsedWeight) && parsedWeight > 0
          ? Math.min(parsedWeight, 150)
          : undefined,
      receipt: receipt ?? undefined,
      fileBlob: isDoc ? fileBlob ?? undefined : undefined,
      fileName: isDoc && fileName.trim() ? fileName.trim() : undefined,
      mimeType: isDoc && fileBlob?.type ? fileBlob.type : undefined,
      pageCount: isDoc && fileBlob ? 1 : undefined,
      ocrText: isDoc && ocrText.trim() ? ocrText.trim() : undefined,
    }
  }

  const ensureSaved = async (): Promise<Item | null> => {
    if (activeItem) return activeItem
    const draftName = name.trim() || 'Untitled item'
    if (!name.trim()) setName(draftName)
    const created = await itemsRepo.create({ boxId, ...buildPayload(draftName) })
    setSavedDraft(created)
    return created
  }

  const choosePhoto = async () => {
    setBusy('photo')
    try {
      const blob = await captureItemPhoto()
      if (blob) setEditingPhoto({ blob, index: 'new' })
    } finally {
      setBusy(null)
    }
  }

  const applyEditedPhoto = (out: Blob) => {
    if (!editingPhoto) return
    if (editingPhoto.index === 'new') {
      setPhotos((prev) => [...prev, out].slice(0, MAX_ITEM_PHOTOS))
    } else {
      const idx = editingPhoto.index
      setPhotos((prev) => prev.map((b, i) => (i === idx ? out : b)))
    }
  }

  const use3dAsLead = (blob: Blob) => {
    setPhotos((prev) => [blob, ...prev.filter((b) => b !== blob)].slice(0, MAX_ITEM_PHOTOS))
  }

  const removeBg = async () => {
    if (!leadPhoto) return
    if (!isPro) {
      openPaywall('background-removal')
      return
    }
    setBusy('bg')
    setError(undefined)
    try {
      const out = await removeImageBackground(leadPhoto)
      setPhotos((prev) => [out, ...prev.slice(1)])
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

  const scanDocument = async () => {
    setBusy('document')
    setError(undefined)
    try {
      const scan = await scanDocumentPage(1, name.trim() || 'Document')
      if (!scan) return
      setFileBlob(scan.blob)
      setFileName(scan.fileName)
      if (scan.ocrText) setOcrText(scan.ocrText)
      if (!name.trim()) setName(displayNameFromFile(scan))
      if (!photos.length && scan.mimeType.startsWith('image/')) setPhotos([scan.blob])
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Document scan failed.')
    } finally {
      setBusy(null)
    }
  }

  const uploadDocument = async () => {
    setBusy('document')
    setError(undefined)
    try {
      const picked = await pickLocalFiles({ multiple: false })
      const file = picked[0]
      if (!file) return
      const scan = await pickedFileToScanResult(file)
      setFileBlob(scan.blob)
      setFileName(scan.fileName)
      if (scan.ocrText) setOcrText(scan.ocrText)
      if (!name.trim()) setName(displayNameFromFile(scan))
      if (!photos.length && scan.mimeType.startsWith('image/')) setPhotos([scan.blob])
    } catch (e) {
      setError(e instanceof Error ? e.message : 'File upload failed.')
    } finally {
      setBusy(null)
    }
  }

  const runIdentify = async () => {
    if (!leadPhoto) {
      setError('Add a photo first, then tap AI Identify.')
      return
    }
    setBusy('identify')
    setError(undefined)
    setIdentifyMsg(undefined)
    try {
      const result = await identifyItemFromPhoto(leadPhoto)
      setName(result.name)
      if (result.notes) setNotes((prev) => (prev.trim() ? prev : result.notes!))
      if (result.value != null) setValue(String(result.value))
      if (result.itemKind) setItemKind(result.itemKind)
      setIdentifyMsg(
        `🔍 Identified as “${result.name}”` +
          (result.diamondsCharged > 0 ? ` · ${result.diamondsCharged} 💎` : '') +
          ' — review and save.',
      )
    } catch (e) {
      const msg = e instanceof IdentifyError ? e.message : 'AI Identify failed.'
      setError(msg)
      if (msg.includes('💎') && msg.toLowerCase().includes('have')) {
        setDiamondOpen(true)
      }
    } finally {
      setBusy(null)
    }
  }

  const runAppraise = async () => {
    if (!name.trim()) {
      setError('Name the item first (or run AI Identify).')
      return
    }
    if (!activeItem && atLimit('items')) {
      setCapacityOpen(true)
      return
    }
    setAppraising(true)
    setError(undefined)
    setAppraiseMsg(undefined)
    try {
      const rec = await ensureSaved()
      if (!rec) throw new AppraiseError('Could not save item before appraisal.')
      await itemsRepo.update(rec.id, buildPayload(name.trim()))
      const { db } = await import('@/db/database')
      const fresh = (await db.items.get(rec.id)) ?? rec
      const res = await appraiseItems([fresh], () => {}, isPro)
      const updated = await db.items.get(rec.id)
      if (updated?.value != null) setValue(String(updated.value))
      if (updated?.weightLb != null) setWeightLb(String(updated.weightLb))
      setAppraiseMsg(
        res.appraised > 0
          ? `Appraised · ${res.diamondsSpent > 0 ? `${res.diamondsSpent} 💎` : 'done'} — edit if needed.`
          : 'Could not price this one — tweak the name and retry.',
      )
    } catch (e) {
      const msg = e instanceof AppraiseError ? e.message : 'Appraisal failed.'
      setError(msg)
      if (msg.includes('💎')) setDiamondOpen(true)
    } finally {
      setAppraising(false)
    }
  }

  const save = async () => {
    if (!name.trim()) {
      setError('Please enter an item name.')
      return
    }
    if (!activeItem && atLimit('items')) {
      setCapacityOpen(true)
      return
    }
    setBusy('save')
    setEbaySyncMsg(null)
    const payload = buildPayload(name.trim())
    const prevValue = activeItem?.value
    const parts: string[] = []
    if (activeItem) {
      await itemsRepo.update(activeItem.id, payload)
      if (
        isSurfaceEnabled('ebay') &&
        activeItem.resaleListingUrl &&
        payload.value != null &&
        payload.value > 0 &&
        payload.value !== prevValue
      ) {
        try {
          const synced = await syncEbayListingPriceForItem({ ...activeItem, ...payload })
          if (synced) parts.push('price updated')
        } catch (e) {
          parts.push(
            e instanceof EbayError ? `price sync failed: ${e.message}` : 'price sync failed',
          )
        }
      }
      if (isSurfaceEnabled('ebay') && activeItem.resaleListingUrl && payload.photos?.length) {
        try {
          const synced = await syncEbayListingPhotosForItem({ ...activeItem, ...payload })
          if (synced) parts.push(`${payload.photos.length} photo(s) synced`)
        } catch (e) {
          parts.push(
            e instanceof EbayError ? `photo sync failed: ${e.message}` : 'photo sync failed',
          )
        }
      }
      if (parts.length) {
        const failed = parts.some((p) => p.includes('failed'))
        setEbaySyncMsg(
          failed
            ? `Saved — eBay: ${parts.join(' · ')}`
            : `✅ eBay listing ${parts.join(' · ')}`,
        )
        await new Promise((r) => setTimeout(r, failed ? 2000 : 1200))
      }
    } else {
      await itemsRepo.create({ boxId, ...payload })
      void maybeShowInterstitial(isPro)
    }
    onDone()
  }

  const remove = async () => {
    if (activeItem) await itemsRepo.remove(activeItem.id)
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
      {/* Photos — gallery (first = eBay lead image) */}
      <div className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between">
          <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
            Photos {photos.length > 0 ? `(${photos.length}/${MAX_ITEM_PHOTOS})` : ''}
          </p>
          {photos.length > 0 && isSurfaceEnabled('ebay') && (
            <p className="text-[10px] text-slate-400">First photo = eBay main image</p>
          )}
        </div>
        {/* Empty gallery must stay visible when editing — receipt imports have no photos. */}
        {photos.length === 0 && (
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void choosePhoto()}
            className="flex w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-brand-300 bg-brand-50/60 px-4 py-8 text-center active:bg-brand-50"
          >
            {busy === 'photo' ? (
              <Spinner className="h-6 w-6" />
            ) : (
              <>
                <span className="text-3xl">📷</span>
                <span className="text-sm font-bold text-brand-800">
                  {item ? 'Add photo' : 'Take a photo'}
                </span>
                <span className="text-xs text-brand-700/80">
                  {item
                    ? 'Crop, rotate, or remove the background after you pick one'
                    : 'Then crop / remove background → AI Identify → save'}
                </span>
              </>
            )}
          </button>
        )}
        <div className="flex flex-wrap gap-2">
          {photos.map((blob, idx) => (
            <ItemPhotoThumb
              key={`${idx}-${blob.size}`}
              blob={blob}
              lead={idx === 0}
              onEdit={() => setEditingPhoto({ blob, index: idx })}
              onRemove={() => setPhotos((prev) => prev.filter((_, i) => i !== idx))}
            />
          ))}
          {photos.length > 0 && photos.length < MAX_ITEM_PHOTOS && (
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void choosePhoto()}
              className="flex h-20 w-20 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-border bg-surface-muted text-xs text-slate-500 active:bg-slate-100"
            >
              {busy === 'photo' ? <Spinner className="h-4 w-4" /> : '+ Add'}
            </button>
          )}
        </div>
        {activeItem?.modelIcon && (
          <Button
            size="sm"
            variant="ghost"
            disabled={busy !== null}
            onClick={() => use3dAsLead(activeItem.modelIcon!)}
          >
            🧊 Use 3D view as lead photo
          </Button>
        )}
        {leadPhoto && (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="ghost"
                disabled={busy !== null}
                onClick={() => setEditingPhoto({ blob: leadPhoto, index: 0 })}
              >
                Crop / edit
              </Button>
              <Button size="sm" variant="ghost" disabled={busy !== null} onClick={removeBg}>
                {busy === 'bg' ? (
                  <span className="flex items-center gap-1.5">
                    <Spinner className="h-4 w-4" /> Working
                  </span>
                ) : (
                  <span className="flex items-center gap-1.5">
                    {!isPro && <LockIcon width={14} height={14} />}
                    Remove background (lead)
                  </span>
                )}
              </Button>
              {identifyItemEnabled() && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy !== null}
                  onClick={() => void runIdentify()}
                >
                  {busy === 'identify' ? (
                    <span className="flex items-center gap-1.5">
                      <Spinner className="h-4 w-4" /> Identifying…
                    </span>
                  ) : (
                    <span className="flex items-center gap-1.5">
                      🔍 AI Identify
                      {identifyCost > 0 ? ` · ${identifyCost} 💎` : ''}
                    </span>
                  )}
                </Button>
              )}
            </div>
            {identifyMsg && (
              <p className="rounded-xl bg-brand-50 px-3 py-2 text-xs text-brand-800">
                {identifyMsg}
              </p>
            )}
            {isSurfaceEnabled('ai') && name.trim() && (
              <Button
                size="sm"
                variant="secondary"
                disabled={busy !== null || appraising}
                onClick={() => void runAppraise()}
              >
                {appraising ? (
                  <span className="flex items-center gap-1.5">
                    <Spinner className="h-4 w-4" /> Appraising…
                  </span>
                ) : (
                  `🤖 Appraise${
                    appraiserMode() === 'manticore'
                      ? ` · ${appraiseDiamondCost(1, isPro)} 💎`
                      : ''
                  }`
                )}
              </Button>
            )}
            {appraiseMsg && (
              <p className="rounded-xl bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                {appraiseMsg}
              </p>
            )}
          </div>
        )}
      </div>

      {/* 3D scan (Pro) — archived with world surface. */}
      {isSurfaceEnabled('world') && (
      <div className="flex flex-col gap-2">
        {activeItem?.model3dTaskId ? (
          <p className="rounded-xl bg-violet-50 px-3 py-2 text-xs font-semibold text-violet-700">
            ✨ Building this item's 3D model… it attaches automatically
            (1–5 min). You can close this.
          </p>
        ) : (
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy !== null}
              onClick={async () => {
                if (!isPro) return openPaywall('item-3d')
                setScanMsg(null)
                setBusy('scan3d')
                try {
                  await ensureSaved()
                  setScan3dOpen(true)
                } catch {
                  setScanMsg('Could not save this item — fill in a name and try again.')
                } finally {
                  setBusy(null)
                }
              }}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-violet-300 bg-violet-50 px-3 py-2 text-xs font-semibold text-violet-700 disabled:opacity-50"
            >
              {!isPro && <LockIcon width={14} height={14} />}
              {busy === 'scan3d' ? (
                <span className="flex items-center gap-1.5">
                  <Spinner className="h-4 w-4" /> Saving…
                </span>
              ) : (
                <>🧊 {activeItem?.model3d ? 'Rescan in 3D' : '3D scan this item'}</>
              )}
            </button>
            {activeItem?.model3d && (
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
        {!activeItem && (
          <p className="text-[11px] leading-relaxed text-slate-500">
            New item? 3D scan saves a draft first, then starts the orbit capture.
          </p>
        )}
        {show3d && activeItem?.model3d && (
          <Model3DViewer glb={activeItem.model3d} onUseAsPhoto={use3dAsLead} />
        )}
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

      <div className="flex flex-col gap-2 rounded-xl border border-border bg-surface-muted p-3">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          Item type
        </p>
        <div className="grid grid-cols-2 gap-2">
          {(
            [
              ['general', '📦 General'],
              ['food', '🍎 Food'],
              ['document', '📄 Document'],
              ['digital', '☁️ Digital'],
            ] as const
          ).map(([kind, label]) => (
            <button
              key={kind}
              type="button"
              onClick={() => setItemKind(kind)}
              className={`rounded-xl px-3 py-2 text-xs font-semibold transition-colors ${
                itemKind === kind
                  ? 'bg-brand-600 text-white'
                  : 'bg-white text-slate-600 ring-1 ring-border'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        {itemKind === 'food' && (
          <p className="text-[11px] leading-relaxed text-slate-500">
            Quantity = servings left. Each bite in the 3D walkthrough logs a provenance event.
          </p>
        )}
        {(itemKind === 'document' || itemKind === 'digital') && (
          <p className="text-[11px] leading-relaxed text-slate-500">
            {itemKind === 'document'
              ? 'Physical paper — scan pages or attach a photo. Store in filing cabinets, binders, or file boxes.'
              : 'Digital-only record — scanned PDF/image stored as the asset itself.'}
          </p>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <TextField
          label={itemKind === 'food' ? 'Servings left' : 'Quantity'}
          type="number"
          inputMode="numeric"
          min={1}
          value={quantity}
          onChange={(e) => setQuantity(e.target.value)}
        />
        {itemKind === 'food' ? (
          <TextField
            label="Original servings"
            type="number"
            inputMode="numeric"
            min={1}
            value={servingsTotal}
            onChange={(e) => setServingsTotal(e.target.value)}
          />
        ) : (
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
        )}
      </div>
      {itemKind === 'food' && (
        <TextField
          label="Value (per serving)"
          type="number"
          inputMode="decimal"
          min={0}
          step="0.01"
          placeholder="0.00"
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
      )}
      <Button
        variant="ghost"
        block
        disabled={!name.trim()}
        onClick={searchOnline}
        leftIcon={<ExternalLinkIcon width={16} height={16} />}
      >
        Search in browser
      </Button>

      {(itemKind === 'document' || itemKind === 'digital') && (
        <div className="flex flex-col gap-2.5 rounded-xl border border-border bg-surface-muted p-3">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
              {itemKind === 'document' ? '📄 Document scan' : '☁️ Digital file'}
            </p>
            {fileBlob && (
              <button
                type="button"
                className="text-xs font-medium text-red-600"
                onClick={() => {
                  setFileBlob(null)
                  setFileName('')
                  setOcrText('')
                }}
              >
                Remove
              </button>
            )}
          </div>
          <div className="flex items-center gap-3">
            {fileBlob && (
              <FileBlobThumb blob={fileBlob} mimeType={fileBlob.type} />
            )}
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <Button
                size="sm"
                variant="secondary"
                block
                disabled={busy !== null}
                onClick={uploadDocument}
              >
                {busy === 'document' ? (
                  <span className="flex items-center gap-1.5">
                    <Spinner className="h-4 w-4" /> Working…
                  </span>
                ) : fileBlob ? (
                  'Replace file'
                ) : (
                  '📤 Upload file'
                )}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                block
                disabled={busy !== null}
                onClick={scanDocument}
              >
                {isNativePlatform() ? '📷 Scan page' : '📷 Add photo'}
              </Button>
            </div>
          </div>
          {fileName && <p className="text-xs text-slate-500">{fileName}</p>}
          {ocrText && (
            <TextAreaField
              label="OCR text"
              hint="Searchable text extracted from the scan"
              value={ocrText}
              onChange={(e) => setOcrText(e.target.value)}
            />
          )}
        </div>
      )}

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
        <TextField
          label="Ship weight (lb)"
          hint={
            isSurfaceEnabled('ebay')
              ? 'Required for eBay listings — package weight in pounds'
              : 'Optional package weight in pounds'
          }
          type="number"
          inputMode="decimal"
          min={0.1}
          max={150}
          step="0.1"
          placeholder="e.g. 2"
          value={weightLb}
          onChange={(e) => setWeightLb(e.target.value)}
        />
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
      {ebaySyncMsg && <p className="text-xs text-emerald-700">{ebaySyncMsg}</p>}

      <div className="flex gap-3">
        {activeItem && (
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

      {isSurfaceEnabled('world') && (
        <SpinCaptureModal
          open={scan3dOpen}
          subject="item"
          onClose={() => setScan3dOpen(false)}
          onComplete={async (frames, icon) => {
            const rec = item ?? savedDraft
            if (!rec) return
            try {
              const taskId = await createMesh3DTask(frames)
              await itemsRepo.update(rec.id, {
                model3dTaskId: taskId,
                modelIcon: icon ?? undefined,
                ...(icon && !itemPhotoList(rec).length
                  ? { photo: icon, photos: [icon] }
                  : {}),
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
      )}
      <DiamondAdSheet
        open={diamondOpen}
        onClose={() => setDiamondOpen(false)}
        need={Math.max(identifyCost, appraiseDiamondCost(1, isPro))}
      />
      <CapacityLimitSheet
        open={capacityOpen}
        entity="items"
        onClose={() => setCapacityOpen(false)}
      />
      <PhotoEditor
        open={editingPhoto !== null}
        blob={editingPhoto?.blob ?? null}
        onClose={() => setEditingPhoto(null)}
        onSave={applyEditedPhoto}
      />
    </div>
  )
}

function ItemPhotoThumb({
  blob,
  lead,
  onEdit,
  onRemove,
}: {
  blob: Blob
  lead: boolean
  onEdit: () => void
  onRemove: () => void
}) {
  const url = useObjectUrl(blob)
  return (
    <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl border border-border bg-surface-muted">
      {url ? (
        <button type="button" onClick={onEdit} className="h-full w-full" aria-label="Edit photo">
          <img src={url} alt="" className="h-full w-full object-cover" />
        </button>
      ) : (
        <div className="flex h-full w-full items-center justify-center text-xs text-slate-400">…</div>
      )}
      {lead && (
        <span className="absolute bottom-0 left-0 right-0 bg-black/50 py-0.5 text-center text-[9px] font-semibold text-white">
          Lead
        </span>
      )}
      <button
        type="button"
        aria-label="Remove photo"
        onClick={onRemove}
        className="absolute right-0.5 top-0.5 rounded-md bg-black/55 p-1 text-white"
      >
        <TrashIcon width={12} height={12} />
      </button>
    </div>
  )
}
