import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Spinner } from '@/components/ui/Spinner'
import { LABEL_SIZES, formatDims } from '@/lib/labels'
import { labelsPdfBlob, printLabelsBatch, shareOrDownload, type LabelContent } from '@/lib/labelRender'
import {
  fetchPrintPack,
  printStationCloudEnabled,
  printStationUrl,
  PrintStationCloudError,
} from './cloud'
import type { PrintPack, PrintPackLabel } from './types'

/** PC browser: enter app code, select labels, print to wired thermal printer. */
export function PrintStationPage() {
  const [code, setCode] = useState(() => {
    try {
      return new URLSearchParams(location.hash.split('?')[1] ?? '').get('code') ?? ''
    } catch {
      return ''
    }
  })
  const [pack, setPack] = useState<PrintPack | null>(null)
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [sizeId, setSizeId] = useState('dymo-30334')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)

  const size = useMemo(
    () => LABEL_SIZES.find((s) => s.id === sizeId) ?? LABEL_SIZES[0],
    [sizeId],
  )

  const load = async () => {
    setBusy(true)
    setError(null)
    setMsg(null)
    try {
      const p = await fetchPrintPack(code)
      setPack(p)
      setSelected(new Set(p.labels.map((_, i) => i)))
    } catch (e) {
      setPack(null)
      setError(e instanceof PrintStationCloudError ? e.message : 'Could not load pack.')
    } finally {
      setBusy(false)
    }
  }

  const toggle = (i: number) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(i)) next.delete(i)
      else next.add(i)
      return next
    })
  }

  const selectedLabels = (): PrintPackLabel[] =>
    pack ? pack.labels.filter((_, i) => selected.has(i)) : []

  const toContent = (l: PrintPackLabel): LabelContent => ({
    code: l.code,
    label: l.label,
    roomName: l.roomName,
    qrPayload: l.qrPayload,
    showLabel: true,
    showCode: l.kind !== 'anchor',
    showRoom: Boolean(l.roomName),
  })

  const onPrint = async () => {
    const rows = selectedLabels()
    if (!rows.length) {
      setError('Select at least one label.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await printLabelsBatch(
        rows.map(toContent),
        size.widthMm,
        size.heightMm,
      )
      setMsg(`Sent ${rows.length} label(s) to the print dialog.`)
    } catch {
      setError('Print failed — try Download PDF instead.')
    } finally {
      setBusy(false)
    }
  }

  const onPdf = async () => {
    const rows = selectedLabels()
    if (!rows.length) {
      setError('Select at least one label.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const blob = await labelsPdfBlob(rows.map(toContent), size.widthMm, size.heightMm)
      await shareOrDownload(blob, `labels-${code || 'pack'}.pdf`, 'Manticore labels')
    } catch {
      setError('Could not build PDF.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto min-h-screen max-w-lg bg-slate-100 px-4 py-8">
      <div className="mb-6">
        <h1 className="text-xl font-bold text-slate-900">🖨️ Print Station</h1>
        <p className="mt-1 text-sm text-slate-600">
          Enter the code from your phone. Print on this PC to your wired thermal printer — no
          DroidPrint.
        </p>
        {!printStationCloudEnabled() && (
          <p className="mt-2 text-xs text-amber-800">Print station cloud is not configured yet.</p>
        )}
        <p className="mt-2 text-xs text-slate-500">
          Also at{' '}
          <a className="text-indigo-600 underline" href={printStationUrl()} target="_blank" rel="noreferrer">
            {printStationUrl()}
          </a>
        </p>
      </div>

      <Card className="mb-4 flex flex-col gap-3 p-4">
        <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          Print code
        </label>
        <input
          className="rounded-xl border border-slate-300 px-3 py-3 text-center font-mono text-2xl font-bold tracking-[0.3em] uppercase"
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          placeholder="PL8K2M"
          maxLength={8}
        />
        <Button block disabled={busy || !code.trim()} onClick={() => void load()}>
          {busy && !pack ? <Spinner className="h-5 w-5" /> : 'Load labels'}
        </Button>
        {error && !pack && <p className="text-xs text-red-700">{error}</p>}
      </Card>

      {pack && (
        <Card className="flex flex-col gap-3 p-4">
          <p className="font-semibold text-slate-900">{pack.title}</p>
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>{pack.labels.length} labels · expires in ~24 h</span>
            <button
              type="button"
              className="font-semibold text-indigo-600"
              onClick={() =>
                setSelected(
                  selected.size === pack.labels.length
                    ? new Set()
                    : new Set(pack.labels.map((_, i) => i)),
                )
              }
            >
              {selected.size === pack.labels.length ? 'Clear all' : 'Select all'}
            </button>
          </div>
          <div className="max-h-64 overflow-y-auto rounded-xl border border-slate-200">
            {pack.labels.map((l, i) => (
              <label
                key={l.qrPayload ?? `${l.code}-${i}`}
                className="flex cursor-pointer items-start gap-3 border-b border-slate-100 px-3 py-2.5 last:border-0"
              >
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={selected.has(i)}
                  onChange={() => toggle(i)}
                />
                <div>
                  <p className="text-sm font-medium text-slate-900">{l.label}</p>
                  {l.kind !== 'anchor' && (
                    <p className="font-mono text-xs text-indigo-600">{l.code}</p>
                  )}
                  {l.roomName && <p className="text-xs text-slate-500">{l.roomName}</p>}
                </div>
              </label>
            ))}
          </div>

          <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Label size
          </label>
          <select
            className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
            value={sizeId}
            onChange={(e) => setSizeId(e.target.value)}
          >
            {LABEL_SIZES.filter((s) => s.group === 'Popular' && s.id !== 'shipping-4x6').map(
              (s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                  {s.ref ? ` (${s.ref})` : ''}
                </option>
              ),
            )}
          </select>
          <p className="text-xs text-slate-500">{formatDims(size.widthMm, size.heightMm)}</p>

          <div className="flex flex-col gap-2 pt-1">
            <Button block disabled={busy} onClick={() => void onPrint()}>
              🖨️ Print selected
            </Button>
            <Button block variant="secondary" disabled={busy} onClick={() => void onPdf()}>
              ⬇️ Download PDF
            </Button>
          </div>
          {error && <p className="text-xs text-red-700">{error}</p>}
          {msg && <p className="text-xs font-medium text-emerald-700">{msg}</p>}
        </Card>
      )}

      <p className="mt-6 text-center text-xs text-slate-500">
        <Link to="/print-station/share" className="text-indigo-600 underline">
          Send labels from the app →
        </Link>
      </p>
    </div>
  )
}
