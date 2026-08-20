import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { TextField } from '@/components/ui/Field'
import { Spinner } from '@/components/ui/Spinner'
import { formatCurrency } from '@/lib/format'
import { openExternal } from '@/lib/openExternal'
import {
  copyDraft,
  EBAY_SELL_URL,
  normalizeListingUrl,
  type ListingDraft,
} from './listingDraft'
import { getEbayConnection, isEbayConnected } from './ebayAccount'
import { createEbayListing, EbayError, type EbayListingResult } from './ebayApi'

interface ResellListSheetProps {
  open: boolean
  onClose: () => void
  draft: ListingDraft
  photos?: Blob[]
  itemId?: string
  weightLb?: number
  onListed?: (result: EbayListingResult) => void | Promise<void>
}

/** List an item on eBay (API) or prep manually (copy + photo + paste URL). */
export function ResellListSheet({
  open,
  onClose,
  draft,
  photos = [],
  itemId,
  weightLb,
  onListed,
}: ResellListSheetProps) {
  const navigate = useNavigate()
  const [conn, setConn] = useState(() => getEbayConnection())
  const connected = isEbayConnected(conn)

  useEffect(() => {
    if (open) {
      setConn(getEbayConnection())
      setLiveResult(null)
      setErr(null)
      setMsg(null)
      setListingUrl('')
    }
  }, [open])

  const [copied, setCopied] = useState(false)
  const [linkCopied, setLinkCopied] = useState(false)
  const [savingPhoto, setSavingPhoto] = useState(false)
  const [listingUrl, setListingUrl] = useState('')
  const [liveResult, setLiveResult] = useState<EbayListingResult | null>(null)
  const [apiBusy, setApiBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)

  const savePhoto = async () => {
    if (photos.length === 0) return
    setSavingPhoto(true)
    try {
      const { shareOrDownload } = await import('@/lib/labelRender')
      const safe = draft.title.replace(/[^\w-]+/g, '_').slice(0, 40) || 'item'
      for (let i = 0; i < photos.length; i++) {
        await shareOrDownload(
          photos[i]!,
          `${safe}-${i + 1}.jpg`,
          `${draft.title} — photo ${i + 1}`,
        )
      }
    } finally {
      setSavingPhoto(false)
    }
  }

  const copyLiveLink = async () => {
    if (!liveResult?.listingUrl) return
    try {
      await navigator.clipboard.writeText(liveResult.listingUrl)
      setLinkCopied(true)
      setTimeout(() => setLinkCopied(false), 2000)
    } catch {
      setErr('Could not copy link — tap Open listing instead.')
    }
  }

  const listOnEbay = async () => {
    const current = getEbayConnection()
    if (!current || !itemId) return
    setApiBusy(true)
    setErr(null)
    setMsg(null)
    setLiveResult(null)
    try {
      const result = await createEbayListing({
        sku: itemId,
        draft,
        photos,
        conn: current,
        weightLb,
      })
      setConn(getEbayConnection())
      await onListed?.(result)
      setLiveResult(result)
      setListingUrl(result.listingUrl)
      setMsg(`✅ Live on eBay — ${draft.title}`)
      await openExternal(result.listingUrl)
    } catch (e) {
      setErr(e instanceof EbayError ? e.message : 'eBay listing failed.')
    } finally {
      setApiBusy(false)
    }
  }

  const saveListingUrl = async () => {
    const url = normalizeListingUrl(listingUrl)
    if (!url) {
      setErr('Paste a valid ebay.com item link.')
      return
    }
    setErr(null)
    const result: EbayListingResult = { listingUrl: url, listingId: '' }
    await onListed?.(result)
    setLiveResult(result)
    setMsg('✅ Listing linked to this item.')
  }

  return (
    <Modal open={open} onClose={onClose} title="🏷️ Sell on eBay">
      <div className="flex flex-col gap-3">
        {liveResult?.listingUrl ? (
          <div className="flex flex-col gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3">
            <p className="text-sm font-bold text-emerald-900">✅ Live on eBay!</p>
            <p className="break-all text-xs text-emerald-800">{liveResult.listingUrl}</p>
            <div className="grid grid-cols-2 gap-2">
              <Button size="sm" onClick={() => void openExternal(liveResult.listingUrl)}>
                Open listing
              </Button>
              <Button size="sm" variant="secondary" onClick={() => void copyLiveLink()}>
                {linkCopied ? '✅ Copied!' : 'Copy link'}
              </Button>
            </div>
            <Button block size="sm" variant="secondary" onClick={onClose}>
              Done
            </Button>
          </div>
        ) : (
          <>
            <div className="rounded-xl bg-slate-50 px-3 py-2.5 text-xs leading-relaxed text-slate-600">
              {connected ? (
                <>
                  <strong>eBay connected</strong>
                  {conn?.username ? ` as ${conn.username}` : ''} — policies load automatically.
                  Tap below to publish.
                </>
              ) : (
                <>
                  <strong>Connect eBay</strong> in Settings for one-tap listings via the official Sell
                  API. No connection? Copy the draft and list manually on ebay.com.
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  onClose()
                  navigate('/settings')
                }}
                className="ml-1 font-semibold text-brand-600 underline-offset-2 active:underline"
              >
                Settings →
              </button>
            </div>

            <div className="flex flex-col gap-1 rounded-xl border border-border bg-surface-muted p-3">
              <p className="text-sm font-bold text-slate-900">{draft.title}</p>
              <p className="text-[10px] text-slate-400">{draft.title.length}/80 characters · copy & edit on eBay if needed</p>
              <p className="whitespace-pre-wrap text-xs text-slate-600">{draft.description}</p>
              {draft.price != null && (
                <p className="mt-1 text-sm font-semibold text-emerald-700">
                  Suggested ask: {formatCurrency(draft.price)}
                </p>
              )}
            </div>

            {connected && itemId && (
              <Button block disabled={apiBusy || photos.length === 0 || !weightLb} onClick={() => void listOnEbay()}>
                {apiBusy ? (
                  <span className="flex items-center justify-center gap-2">
                    <Spinner className="h-4 w-4" /> Publishing to eBay…
                  </span>
                ) : photos.length === 0 ? (
                  'Add at least one photo'
                ) : !weightLb ? (
                  'Set ship weight on item first'
                ) : (
                  `🚀 List on eBay (${photos.length} photo${photos.length === 1 ? '' : 's'})`
                )}
              </Button>
            )}

            <div className="grid grid-cols-2 gap-2">
              <Button
                size="sm"
                variant="secondary"
                onClick={async () => {
                  setCopied(await copyDraft(draft))
                  setTimeout(() => setCopied(false), 2000)
                }}
              >
                {copied ? '✅ Copied!' : '📋 Copy text'}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={savingPhoto || photos.length === 0}
                onClick={() => void savePhoto()}
              >
                {savingPhoto ? 'Saving…' : `🖼️ Save photo${photos.length > 1 ? 's' : ''}`}
              </Button>
            </div>

            <Button block variant="secondary" onClick={() => void openExternal(EBAY_SELL_URL)}>
              Open eBay sell page →
            </Button>

            {onListed && (
              <div className="flex flex-col gap-2 border-t border-border pt-3">
                <p className="text-xs font-semibold text-slate-500">
                  Listed manually? Paste the eBay item link here:
                </p>
                <TextField
                  label="eBay listing URL"
                  placeholder="https://www.ebay.com/itm/…"
                  value={listingUrl}
                  onChange={(e) => {
                    setListingUrl(e.target.value)
                    setErr(null)
                  }}
                />
                <Button block size="sm" onClick={() => void saveListingUrl()}>
                  💾 Link listing to item
                </Button>
              </div>
            )}
          </>
        )}

        {msg && !liveResult && (
          <p className="rounded-xl bg-emerald-50 px-3 py-2 text-xs text-emerald-800">{msg}</p>
        )}
        {err && <p className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">{err}</p>}

        {!liveResult && (
          <p className="text-[10px] leading-relaxed text-slate-400">
            eBay has the simplest official resale API for US sellers (OAuth + Sell Inventory). When it
            sells, use <strong>💰 Sold…</strong> to record provenance.
          </p>
        )}
      </div>
    </Modal>
  )
}
