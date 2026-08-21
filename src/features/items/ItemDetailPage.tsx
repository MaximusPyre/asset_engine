import { useMemo, useState } from 'react'
import { useNavigate, useParams, Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '@/db/database'
import { TopBar } from '@/components/layout/TopBar'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { PageLoader, Spinner } from '@/components/ui/Spinner'
import { formatCurrency, formatDate } from '@/lib/format'
import { useObjectUrl } from '@/lib/useObjectUrl'
import {
  buildLocationMaps,
  formatLocationPath,
  resolveItemPath,
} from '@/features/containers/location'
import { usePro } from '@/features/pro/ProContext'
import { DiamondAdSheet } from '@/features/pro/CapacityLimitSheet'
import { isSurfaceEnabled } from '@/features/product/surface'
import { useWallet, diamondBalance } from '@/features/game/wallet'
import { appraiseDiamondCost } from '@/features/game/economy'
import {
  AppraiseError,
  appraiseItems,
  appraiserMode,
} from '@/features/valuation/aiAppraise'
import { Model3DViewer } from '@/features/scan3d/Model3DViewer'
import { useItemMeshTasks } from '@/features/scan3d/useItemMesh'
import { ItemForm } from './ItemsSection'
import { STATUS_BADGE } from './provenance'
import { buildListingDraft } from '@/features/resell/listingDraft'
import { buildingWorldWalkPath } from '@/features/buildings/worldWalkNav'
import { ResellListSheet } from '@/features/resell/ResellListSheet'
import { getEbayConnection, isEbayConnected } from '@/features/resell/ebayAccount'
import { delistEbayListing, EbayError } from '@/features/resell/ebayApi'
import { itemsRepo } from '@/db/repositories/items'
import { openExternal } from '@/lib/openExternal'
import { displayItemPhoto, itemPhotoList, MAX_ITEM_PHOTOS } from '@/features/items/itemPhotos'
import { itemKindLabel, isImageMime } from '@/features/documents/documentScanner'
import { FileBlobThumb } from '@/features/documents/FileBlobThumb'
import { shareOrDownload } from '@/lib/labelRender'
import type { ItemEvent } from '@/types'

/**
 * The dedicated item page (`/items/:itemId`) — everything about one item in
 * one place, like the container page but for a single asset: photo, 3D
 * model, full editor, single-item AI appraisal, eBay listing,
 * textured-model export, and the provenance timeline.
 */
export function ItemDetailPage() {
  const { itemId } = useParams()
  const navigate = useNavigate()
  const { isPro } = usePro()
  const wallet = useWallet()

  const item = useLiveQuery(
    () => (itemId ? db.items.get(itemId) : undefined),
    [itemId],
  )
  const containers = useLiveQuery(() => db.boxes.toArray(), [])
  const rooms = useLiveQuery(() => db.rooms.toArray(), [])
  const buildings = useLiveQuery(() => db.buildings.toArray(), [])
  useItemMeshTasks(useMemo(() => (item ? [item] : []), [item]))

  const [appraising, setAppraising] = useState(false)
  const [appraiseMsg, setAppraiseMsg] = useState<string | null>(null)
  const [resellOpen, setResellOpen] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [delisting, setDelisting] = useState(false)
  const [delistMsg, setDelistMsg] = useState<string | null>(null)
  const [diamondOpen, setDiamondOpen] = useState(false)

  const photoUrl = useObjectUrl(item ? displayItemPhoto(item) : undefined)
  const gallery = itemPhotoList(item)
  const docUrl = useObjectUrl(item?.fileBlob ?? item?.photo)

  const maps = useMemo(
    () =>
      containers && rooms && buildings
        ? buildLocationMaps(containers, rooms, buildings)
        : null,
    [containers, rooms, buildings],
  )

  if (item === undefined || !maps) return <PageLoader />
  if (item === null) {
    return (
      <>
        <TopBar title="Item" back />
        <Card className="m-4 p-6 text-center text-sm text-slate-500">
          This item no longer exists.
        </Card>
      </>
    )
  }

  const room = item.roomId ? rooms?.find((r) => r.id === item.roomId) : undefined
  const path = item.roomId
    ? `${room?.name ?? 'Room'} · placed loose`
    : formatLocationPath(resolveItemPath(item.boxId, maps), ' › ') || 'Unplaced'

  const cost = appraiserMode() === 'manticore' ? appraiseDiamondCost(1, isPro) : 0
  const balance = diamondBalance(wallet)

  const openFindIn3D = () => {
    const walkRoomId =
      item.roomId ??
      resolveItemPath(item.boxId, maps).find((n) => n.type === 'room')?.id
    if (!walkRoomId) {
      if (item.boxId) navigate(`/containers/${item.boxId}`)
      return
    }
    const walkRoom = maps.rooms.get(walkRoomId)
    if (walkRoom?.buildingId) {
      navigate(buildingWorldWalkPath(walkRoom.buildingId), {
        state: { spawn: { roomId: walkRoomId, find: item.id } },
      })
    } else {
      navigate(`/rooms/${walkRoomId}/walk?find=${item.id}`)
    }
  }

  const appraiseOne = async () => {
    setAppraising(true)
    setAppraiseMsg(null)
    try {
      const res = await appraiseItems([item], () => {}, isPro)
      const updated = await db.items.get(item.id)
      const unit = res.appraised > 0 ? res.totalValue / (item.quantity ?? 1) : 0
      setAppraiseMsg(
        res.appraised > 0
          ? `✅ Appraised at ${formatCurrency(unit)} each${
              updated?.weightLb ? ` · ship weight ${updated.weightLb} lb` : ''
            }${isSurfaceEnabled('ebay') && res.ebaySynced > 0 ? ' · eBay price synced' : ''}.`
          : 'The AI couldn\u2019t price this one — add a brand/model to the name and retry.',
      )
    } catch (err) {
      const msg =
        err instanceof AppraiseError ? err.message : 'Appraisal failed — try again.'
      setAppraiseMsg(msg)
      if (msg.includes('💎')) setDiamondOpen(true)
    } finally {
      setAppraising(false)
    }
  }

  const exportModel = async () => {
    if (!item.model3d) return
    setExporting(true)
    try {
      const { shareOrDownload } = await import('@/lib/labelRender')
      const safe = item.name.replace(/[^\w-]+/g, '_').slice(0, 40) || 'item'
      await shareOrDownload(
        item.model3d,
        `${safe}.glb`,
        `${item.name} — textured 3D model`,
      )
    } finally {
      setExporting(false)
    }
  }

  const delistFromEbay = async () => {
    const conn = getEbayConnection()
    if (!conn || !item.resaleListingUrl) return
    setDelisting(true)
    setDelistMsg(null)
    try {
      await delistEbayListing({
        conn,
        sku: item.resaleListingSku || item.id,
        listingUrl: item.resaleListingUrl,
      })
      await itemsRepo.clearResaleListing(item.id)
      setDelistMsg('✅ Ended on eBay — listing removed.')
    } catch (e) {
      setDelistMsg(e instanceof EbayError ? e.message : 'Could not end listing — try on ebay.com.')
    } finally {
      setDelisting(false)
    }
  }

  return (
    <>
      <TopBar title={item.name} back />
      <div className="flex flex-col gap-4 p-4">
        {/* Hero: photo / 3D */}
        <Card className="overflow-hidden">
          {item.model3d ? (
            <Model3DViewer
              glb={item.model3d}
              onUseAsPhoto={async (blob) => {
                const next = [blob, ...gallery.filter((b) => b !== blob)].slice(
                  0,
                  MAX_ITEM_PHOTOS,
                )
                await itemsRepo.update(item.id, {
                  photo: blob,
                  photos: next,
                  modelIcon: blob,
                })
              }}
            />
          ) : photoUrl ? (
            <img src={photoUrl} alt={item.name} className="max-h-64 w-full object-contain" />
          ) : (
            <button
              type="button"
              onClick={() => setEditOpen(true)}
              className="flex h-32 w-full flex-col items-center justify-center gap-1 bg-gradient-to-br from-brand-50 to-slate-100 text-brand-800 active:bg-brand-100"
            >
              <span className="text-3xl">📷</span>
              <span className="text-sm font-bold">Add photo</span>
            </button>
          )}
          {gallery.length > 1 && (
            <div className="flex gap-2 overflow-x-auto border-t border-border p-2">
              {gallery.map((blob, i) => (
                <ItemDetailPhotoThumb key={`${i}-${blob.size}`} blob={blob} lead={i === 0} />
              ))}
            </div>
          )}
          <div className="flex flex-col gap-1 p-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-lg font-bold text-slate-900">{item.name}</p>
              {item.status && item.status !== 'owned' && (
                <span className="rounded-md bg-slate-900/80 px-2 py-0.5 text-[10px] font-bold tracking-wide text-white uppercase">
                  {STATUS_BADGE[item.status]}
                </span>
              )}
            </div>
            <button
              type="button"
              className="text-left text-xs text-slate-500 underline-offset-2 active:underline"
              onClick={() => {
                if (isSurfaceEnabled('world')) openFindIn3D()
                else if (item.boxId) navigate(`/containers/${item.boxId}`)
              }}
            >
              📍 {path}
            </button>
            <div className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-sm">
              <span className="text-slate-500">
                Qty <strong className="text-slate-800">{item.quantity ?? 1}</strong>
              </span>
              {item.value != null && (
                <span className="text-slate-500">
                  Value{' '}
                  <strong className="text-slate-800">{formatCurrency(item.value)}</strong>
                  {(item.quantity ?? 1) > 1 ? ' each' : ''}
                </span>
              )}
              {item.purchaseCost != null && (
                <span className="text-slate-500">
                  Paid{' '}
                  <strong className="text-slate-800">
                    {formatCurrency(item.purchaseCost)}
                  </strong>
                </span>
              )}
            </div>
          </div>
        </Card>

        {(item.itemKind === 'document' ||
          item.itemKind === 'digital' ||
          item.fileBlob ||
          item.ocrText) && (
          <Card className="flex flex-col gap-3 p-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-semibold text-slate-900">
                {itemKindLabel(item.itemKind) || '📄 Document'}
              </p>
              {isSurfaceEnabled('filesNav') && (
                <Link to="/files" className="text-xs font-semibold text-brand-600">
                  Open vault →
                </Link>
              )}
            </div>
            {docUrl && isImageMime(item.mimeType ?? item.fileBlob?.type) ? (
              <img src={docUrl} alt="" className="max-h-48 w-full rounded-lg object-contain" />
            ) : (
              item.fileBlob && (
                <FileBlobThumb
                  blob={item.fileBlob}
                  mimeType={item.mimeType}
                  className="mx-auto h-20 w-20 rounded-xl"
                />
              )
            )}
            {item.fileName && <p className="text-xs text-slate-500">{item.fileName}</p>}
            {item.fileBlob && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => void shareOrDownload(item.fileBlob!, item.fileName ?? `${item.name}.bin`, item.name)}
              >
                Open / download file
              </Button>
            )}
            {item.ocrText && (
              <p className="max-h-32 overflow-y-auto rounded-lg bg-slate-50 p-3 text-xs leading-relaxed text-slate-600">
                {item.ocrText}
              </p>
            )}
          </Card>
        )}

        {/* Locate / quick actions */}
        <div className="grid grid-cols-2 gap-2">
          {(item.roomId || item.boxId) && (
            <Button
              variant="secondary"
              onClick={() => {
                if (isSurfaceEnabled('world')) openFindIn3D()
                else if (item.boxId) navigate(`/containers/${item.boxId}`)
                else navigate('/find')
              }}
            >
              🔎 Find it
            </Button>
          )}
          {isSurfaceEnabled('ebay') && (
            <Button variant="secondary" onClick={() => setResellOpen(true)}>
              🏷️ Sell on eBay
            </Button>
          )}
          {isSurfaceEnabled('ebay') && item.resaleListingUrl && (
            <>
              <Button
                variant="secondary"
                onClick={() => void openExternal(item.resaleListingUrl!)}
              >
                🔗 View listing
              </Button>
              {isEbayConnected(getEbayConnection()) && (
                <Button
                  variant="ghost"
                  disabled={delisting}
                  onClick={() => void delistFromEbay()}
                >
                  {delisting ? 'Ending…' : '⏹️ End eBay listing'}
                </Button>
              )}
            </>
          )}
          {isSurfaceEnabled('world') && item.model3d && (
            <Button variant="secondary" disabled={exporting} onClick={() => void exportModel()}>
              {exporting ? 'Exporting…' : '🧊 Export 3D model'}
            </Button>
          )}
        </div>

        {delistMsg && (
          <p className="rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-700">{delistMsg}</p>
        )}

        {/* AI appraiser — this one item. */}
        <Card className="flex flex-col gap-2.5 p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
            🤖 AI Appraiser
          </p>
          <p className="text-sm text-slate-600">
            {item.value != null
              ? `Currently valued at ${formatCurrency(item.value)} — re-appraise to refresh from live web prices.`
              : 'No value yet. The AI searches eBay, Mercari, and similar sites, then estimates fair used resale per unit.'}
          </p>
          <Button
            size="sm"
            disabled={appraising}
            onClick={() => void appraiseOne()}
          >
            {appraising ? (
              <span className="flex items-center gap-1.5">
                <Spinner className="h-4 w-4" /> Appraising…
              </span>
            ) : (
              `🤖 Appraise this item${cost > 0 ? ` · ${cost} 💎` : ''}`
            )}
          </Button>
          {cost > 0 && balance < cost && (
            <button
              type="button"
              className="text-left text-xs font-semibold text-amber-700"
              onClick={() => setDiamondOpen(true)}
            >
              You have {balance} 💎 — need {cost} 💎. Watch ads →
            </button>
          )}
          {appraiseMsg && (
            <p className="rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-700">
              {appraiseMsg}
            </p>
          )}
        </Card>

        <Button variant="secondary" onClick={() => setEditOpen(true)}>
          ✏️ Edit item
        </Button>

        {/* Provenance timeline */}
        {item.history && item.history.length > 0 && (
          <Card className="flex flex-col gap-2 p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
              📜 Provenance
            </p>
            <div className="flex flex-col gap-1.5">
              {[...item.history].reverse().slice(0, 20).map((ev, i) => (
                <HistoryRow key={i} ev={ev} />
              ))}
            </div>
          </Card>
        )}
      </div>

      <Modal open={editOpen} onClose={() => setEditOpen(false)} title="Edit item">
        <ItemForm
          key={item.id}
          boxId={item.boxId}
          item={item}
          hideFullPageLink
          autoFocus
          onDone={() => setEditOpen(false)}
        />
      </Modal>

      {isSurfaceEnabled('ebay') && (
      <ResellListSheet
        open={resellOpen}
        onClose={() => setResellOpen(false)}
        draft={buildListingDraft(item)}
        photos={gallery}
        itemId={item.id}
        weightLb={item.weightLb}
        onListed={async (result) => {
          await itemsRepo.update(item.id, {
            resaleListingUrl: result.listingUrl,
            ...(result.sku ? { resaleListingSku: result.sku } : {}),
          })
        }}
      />
      )}
      <DiamondAdSheet open={diamondOpen} onClose={() => setDiamondOpen(false)} need={cost} />
    </>
  )
}

const EVENT_EMOJI: Record<ItemEvent['type'], string> = {
  acquired: '🌱',
  moved: '📦',
  lent: '📤',
  returned: '↩️',
  sold: '💰',
  lost: '❓',
  stolen: '🚨',
  donated: '🎁',
  consumed: '🍽️',
  restored: '🔄',
}

function HistoryRow({ ev }: { ev: ItemEvent }) {
  return (
    <div className="flex items-start gap-2 text-xs">
      <span>{EVENT_EMOJI[ev.type]}</span>
      <span className="flex-1 text-slate-600">
        <span className="font-semibold capitalize text-slate-800">{ev.type}</span>
        {ev.note ? ` — ${ev.note}` : ''}
      </span>
      <span className="shrink-0 text-slate-400">{formatDate(ev.at)}</span>
    </div>
  )
}

function ItemDetailPhotoThumb({ blob, lead }: { blob: Blob; lead: boolean }) {
  const url = useObjectUrl(blob)
  return (
    <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-lg border border-border">
      {url && <img src={url} alt="" className="h-full w-full object-cover" />}
      {lead && (
        <span className="absolute bottom-0 left-0 right-0 bg-black/50 text-center text-[8px] text-white">
          Lead
        </span>
      )}
    </div>
  )
}