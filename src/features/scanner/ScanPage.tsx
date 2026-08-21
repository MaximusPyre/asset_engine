import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { containersRepo, tagsRepo } from '@/db/repositories'
import { db } from '@/db/database'
import { parseScanPayload } from '@/lib/qr'
import { isNativePlatform, hasWebCamera, hasWebQrScan } from '@/lib/platform'
import { TopBar } from '@/components/layout/TopBar'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { TextField } from '@/components/ui/Field'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { ChevronRightIcon, EditIcon, HelpIcon, ScanIcon, SearchIcon, TagIcon } from '@/components/ui/Icon'
import { isNfcSupported, readNfcTag, NfcError } from '@/features/tags/nfc'
import { scanQrCode, ScanError } from './scanner'
import { isOcrSupported, scanWrittenCode, OcrError } from './ocr'
import { WebQrScanModal } from './WebQrScanModal'

type Status =
  | { kind: 'idle' }
  | { kind: 'scanning' }
  | { kind: 'nfc' }
  | { kind: 'ocr' }
  | { kind: 'error'; message: string }

interface CorrectionPrompt {
  code: string
  rawText: string
}

export function ScanPage() {
  const navigate = useNavigate()
  const native = isNativePlatform()
  const webScanSupported = hasWebCamera() || hasWebQrScan()
  const [status, setStatus] = useState<Status>({ kind: 'idle' })
  const [manualCode, setManualCode] = useState('')
  const [search, setSearch] = useState('')
  const [nfcSupported, setNfcSupported] = useState(false)
  const [correction, setCorrection] = useState<CorrectionPrompt | null>(null)
  const [webScanOpen, setWebScanOpen] = useState(false)
  const ocrSupported = isOcrSupported()

  useEffect(() => {
    void isNfcSupported().then(setNfcSupported)
  }, [])

  const busy =
    status.kind === 'scanning' || status.kind === 'nfc' || status.kind === 'ocr'

  const runSearch = () => {
    const q = search.trim()
    navigate(q ? `/find?q=${encodeURIComponent(q)}` : '/find')
  }

  const resolveBoxCode = async (code: string) => {
    const container = await containersRepo.getByCode(code.toUpperCase())
    if (container) {
      navigate(`/containers/${container.id}`)
    } else {
      setStatus({
        kind: 'error',
        message: `No container found for code "${code}".`,
      })
    }
  }

  const resolveTagCode = async (code: string) => {
    const tag = await tagsRepo.getByCode(code)
    if (!tag || tag.status === 'disabled') {
      // Unknown (or disabled) tag → start the claim flow.
      navigate(`/tags/claim?code=${encodeURIComponent(code)}`)
      return
    }
    if (tag.targetType === 'item') {
      const item = await db.items.get(tag.targetId)
      if (item) {
        navigate(`/containers/${item.boxId}`)
        return
      }
    } else {
      const container = await containersRepo.get(tag.targetId)
      if (container) {
        navigate(`/containers/${container.id}`)
        return
      }
    }
    // Bound to something that no longer exists — let the user re-claim.
    navigate(`/tags/claim?code=${encodeURIComponent(code)}`)
  }

  const resolveRaw = async (raw: string) => {
    const result = parseScanPayload(raw)
    if (!result) {
      setStatus({
        kind: 'error',
        message: 'That QR code is not a Manticore container or tag code.',
      })
      return
    }
    if (result.kind === 'anchor') {
      // Origin-point marker: outside the guided-find flow it just opens the
      // room it belongs to.
      navigate(`/rooms/${result.roomId}`)
      return
    }
    if (result.kind === 'tag') await resolveTagCode(result.code)
    else await resolveBoxCode(result.code)
  }

  const handleScan = async () => {
    setStatus({ kind: 'scanning' })
    try {
      const raw = await scanQrCode()
      if (raw == null) {
        setStatus({ kind: 'idle' })
        return
      }
      await resolveRaw(raw)
    } catch (err) {
      setStatus({
        kind: 'error',
        message:
          err instanceof ScanError
            ? err.message
            : 'Scanning failed. Please try again.',
      })
    }
  }

  const handleNfc = async () => {
    setStatus({ kind: 'nfc' })
    try {
      const raw = await readNfcTag()
      if (raw == null) {
        setStatus({ kind: 'idle' })
        return
      }
      await resolveRaw(raw)
    } catch (err) {
      setStatus({
        kind: 'error',
        message: err instanceof NfcError ? err.message : 'NFC read failed. Please try again.',
      })
    }
  }

  const handleOcr = async () => {
    setStatus({ kind: 'ocr' })
    try {
      // Match what the camera reads against codes that actually exist so that
      // handwriting misreads (e.g. G read as E) get auto-corrected.
      const [boxes, tags] = await Promise.all([db.boxes.toArray(), db.tags.toArray()])
      const knownCodes = [...boxes.map((b) => b.code), ...tags.map((t) => t.code)]

      const match = await scanWrittenCode(knownCodes)
      if (match == null) {
        setStatus({ kind: 'idle' })
        return
      }

      if (match.known && !match.exact) {
        // Corrected a misread — confirm before opening so we never silently
        // open the wrong container.
        setStatus({ kind: 'idle' })
        setCorrection({ code: match.code, rawText: match.rawText })
        return
      }

      await resolveRaw(match.code)
    } catch (err) {
      setStatus({
        kind: 'error',
        message:
          err instanceof OcrError ? err.message : 'Reading the code failed. Please try again.',
      })
    }
  }

  const handleManual = async () => {
    const trimmed = manualCode.trim()
    if (!trimmed) return
    const result = parseScanPayload(trimmed)
    if (result) {
      if (result.kind === 'anchor') navigate(`/rooms/${result.roomId}`)
      else if (result.kind === 'tag') await resolveTagCode(result.code)
      else await resolveBoxCode(result.code)
    } else {
      await resolveBoxCode(trimmed.toUpperCase())
    }
  }

  return (
    <>
      <TopBar title="Scan / Find" subtitle="Search anything — or scan to jump straight there" />
      <div className="flex flex-col gap-5 p-4">
        <button
          type="button"
          onClick={() => navigate('/guide')}
          className="flex items-center gap-3 rounded-2xl border border-brand-200 bg-brand-50 px-4 py-3 text-left transition-colors active:bg-brand-100"
        >
          <HelpIcon width={20} height={20} className="shrink-0 text-brand-600" />
          <span className="min-w-0 flex-1 text-sm text-slate-700">
            <span className="font-semibold text-slate-900">New here?</span> Learn how to mark a
            box with a Sharpie and scan the code.
          </span>
          <ChevronRightIcon className="shrink-0 text-brand-400" width={18} height={18} />
        </button>

        {/* Find — the core flow, works with no tags at all. */}
        <Card className="flex flex-col gap-3 p-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Find anything</h2>
            <p className="mt-0.5 text-sm text-slate-500">
              Search items, containers and locations — no tags needed.
            </p>
          </div>
          <div className="relative">
            <SearchIcon
              width={18}
              height={18}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') runSearch()
              }}
              placeholder="e.g. charger, Red Backpack, BX-CY3M"
              className="w-full rounded-xl border border-border bg-white py-2.5 pl-10 pr-3 text-sm shadow-sm focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-100"
            />
          </div>
          <Button block onClick={runSearch} leftIcon={<SearchIcon width={18} height={18} />}>
            Search
          </Button>
        </Card>

        {status.kind === 'error' && (
          <Card className="border-red-200 bg-red-50 p-4 text-sm text-red-700">
            {status.message}
          </Card>
        )}

        {/* Fast access — optional shortcuts that open a container instantly. */}
        <section className="flex flex-col gap-2">
          <h2 className="px-1 text-xs font-semibold tracking-wide text-slate-400 uppercase">
            Fast access
          </h2>
          {native ? (
            <Card className="flex flex-col gap-2.5 p-4">
              <p className="text-sm text-slate-500">
                Wrote a code on the box? Use <span className="font-medium">Scan a written code</span>{' '}
                below. Have a QR sticker or NFC tag? Those work too.
              </p>
              <Button
                block
                disabled={busy}
                leftIcon={<ScanIcon width={18} height={18} />}
                onClick={handleScan}
              >
                {status.kind === 'scanning' ? 'Opening camera…' : 'Scan QR code'}
              </Button>
              {ocrSupported && (
                <Button
                  block
                  variant="secondary"
                  disabled={busy}
                  leftIcon={<EditIcon width={18} height={18} />}
                  onClick={handleOcr}
                >
                  {status.kind === 'ocr' ? 'Reading code…' : 'Scan a written code'}
                </Button>
              )}
              {nfcSupported && (
                <Button
                  block
                  variant="secondary"
                  disabled={busy}
                  leftIcon={<TagIcon width={18} height={18} />}
                  onClick={handleNfc}
                >
                  {status.kind === 'nfc' ? 'Hold tag to phone…' : 'Tap NFC tag'}
                </Button>
              )}
              <p className="text-xs text-slate-400">
                Write a code like <span className="font-mono">BX-CY3M</span> on the box with a
                marker, then scan it here. Fill the frame with just the code, hold steady, and
                avoid glare — the app auto-corrects small misreads against your codes. Printed
                QR &amp; NFC tags are faster.
              </p>
            </Card>
          ) : webScanSupported ? (
            <Card className="flex flex-col gap-2.5 p-4">
              <p className="text-sm text-slate-500">
                On PC, scan with your webcam or upload a photo of a QR sticker. You can also
                enter a code manually below.
              </p>
              <Button
                block
                disabled={busy}
                leftIcon={<ScanIcon width={18} height={18} />}
                onClick={() => setWebScanOpen(true)}
              >
                Scan QR code
              </Button>
            </Card>
          ) : (
            <Card className="p-4 text-sm text-slate-500">
              This browser cannot access a camera for QR scanning. Enter the container or tag
              code below.
            </Card>
          )}
        </section>

        <Card className="flex flex-col gap-4 p-5">
          <h2 className="text-sm font-semibold tracking-wide text-slate-500 uppercase">
            Enter code manually
          </h2>
          <TextField
            label="Container or tag code"
            placeholder="BX-XXXX or MT-XXXXXX"
            value={manualCode}
            onChange={(e) => setManualCode(e.target.value)}
            autoCapitalize="characters"
          />
          <Button
            variant="secondary"
            block
            disabled={!manualCode.trim()}
            onClick={handleManual}
          >
            Look up code
          </Button>
        </Card>
      </div>

      <ConfirmDialog
        open={correction != null}
        title="Is this the right container?"
        message={
          correction
            ? `The camera read "${correction.rawText}" and matched it to ${correction.code}. Open it?`
            : ''
        }
        confirmLabel="Open"
        cancelLabel="Try again"
        onConfirm={() => {
          const code = correction?.code
          setCorrection(null)
          if (code) void resolveRaw(code)
        }}
        onCancel={() => setCorrection(null)}
      />

      <WebQrScanModal
        open={webScanOpen}
        onClose={() => setWebScanOpen(false)}
        onResult={(raw) => {
          setWebScanOpen(false)
          setStatus({ kind: 'idle' })
          void resolveRaw(raw)
        }}
      />
    </>
  )
}
