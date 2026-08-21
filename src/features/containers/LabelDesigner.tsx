import { useEffect, useMemo, useState } from 'react'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { Spinner } from '@/components/ui/Spinner'
import { cn } from '@/lib/cn'
import {
  LABEL_SIZES,
  LABEL_GROUPS,
  formatDims,
  inToMm,
  resolveCupsMediaId,
  resolveIppMediaKeyword,
  type Unit,
} from '@/lib/labels'
import {
  renderLabelCanvas,
  canvasToBlob,
  labelPdfBlob,
  printLabel,
  shareLabelPdf,
  shareOrDownload,
  type LabelContent,
} from '@/lib/labelRender'
import { isNativePlatform } from '@/lib/platform'
import {
  DownloadIcon,
  PrinterIcon,
  RotateIcon,
} from '@/components/ui/Icon'

interface LabelDesignerProps {
  open: boolean
  onClose: () => void
  code: string
  label: string
  roomName?: string
}

export function LabelDesigner({
  open,
  onClose,
  code,
  label,
  roomName,
}: LabelDesignerProps) {
  return (
    <Modal open={open} onClose={onClose} title="Print label">
      {open && (
        <LabelDesignerBody code={code} label={label} roomName={roomName} />
      )}
    </Modal>
  )
}

function LabelDesignerBody({
  code,
  label,
  roomName,
}: {
  code: string
  label: string
  roomName?: string
}) {
  const [sizeId, setSizeId] = useState<string>('dymo-30334')
  const [rotated, setRotated] = useState(false)
  const [unit, setUnit] = useState<Unit>('mm')
  const [customW, setCustomW] = useState('50')
  const [customH, setCustomH] = useState('30')
  const [showLabel, setShowLabel] = useState(true)
  const [showCode, setShowCode] = useState(true)
  const [showRoom, setShowRoom] = useState(Boolean(roomName))

  const [previewUrl, setPreviewUrl] = useState<string>()
  const [busy, setBusy] = useState<null | 'print' | 'png' | 'pdf' | 'share'>(null)

  const dims = useMemo(() => {
    let widthMm: number
    let heightMm: number
    if (sizeId === 'custom') {
      const w = Number(customW) || 0
      const h = Number(customH) || 0
      widthMm = unit === 'in' ? inToMm(w) : w
      heightMm = unit === 'in' ? inToMm(h) : h
    } else {
      const size = LABEL_SIZES.find((s) => s.id === sizeId) ?? LABEL_SIZES[0]
      widthMm = size.widthMm
      heightMm = size.heightMm
    }
    if (rotated) [widthMm, heightMm] = [heightMm, widthMm]
    return { widthMm: Math.max(5, widthMm), heightMm: Math.max(5, heightMm) }
  }, [sizeId, customW, customH, unit, rotated])

  const cupsMediaId = useMemo(
    () => resolveCupsMediaId(dims.widthMm, dims.heightMm, sizeId),
    [dims.widthMm, dims.heightMm, sizeId],
  )
  const ippMediaKeyword = useMemo(
    () => resolveIppMediaKeyword(dims.widthMm, dims.heightMm, sizeId),
    [dims.widthMm, dims.heightMm, sizeId],
  )

  const content: LabelContent = useMemo(
    () => ({ code, label, roomName, showLabel, showCode, showRoom }),
    [code, label, roomName, showLabel, showCode, showRoom],
  )

  // Live preview (lower DPI for speed).
  useEffect(() => {
    let active = true
    renderLabelCanvas({ ...content, ...dims, dpi: 200 })
      .then((canvas) => {
        if (active) setPreviewUrl(canvas.toDataURL('image/png'))
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [content, dims])

  const buildCanvas = () =>
    renderLabelCanvas({ ...content, ...dims, dpi: 300 })

  const onPrint = async () => {
    setBusy('print')
    try {
      const canvas = await buildCanvas()
      await printLabel(
        canvas,
        dims.widthMm,
        dims.heightMm,
        label || code,
        cupsMediaId,
        ippMediaKeyword,
      )
    } finally {
      setBusy(null)
    }
  }
  const onSharePdf = async () => {
    setBusy('share')
    try {
      const canvas = await buildCanvas()
      await shareLabelPdf(
        canvas,
        dims.widthMm,
        dims.heightMm,
        `${code}-label.pdf`,
        label || code,
      )
    } finally {
      setBusy(null)
    }
  }
  const onPng = async () => {
    setBusy('png')
    try {
      const blob = await canvasToBlob(await buildCanvas())
      await shareOrDownload(blob, `${code}-label.png`, label)
    } finally {
      setBusy(null)
    }
  }
  const onPdf = async () => {
    setBusy('pdf')
    try {
      const blob = await labelPdfBlob(await buildCanvas(), dims.widthMm, dims.heightMm)
      await shareOrDownload(blob, `${code}-label.pdf`, label)
    } finally {
      setBusy(null)
    }
  }

  const previewAspect = dims.widthMm / dims.heightMm

  return (
    <div className="flex flex-col gap-5">
      {/* Preview */}
      <div className="flex flex-col items-center gap-2 rounded-2xl bg-canvas p-4">
        <div
          className="flex items-center justify-center"
          style={{ width: '100%', maxWidth: 280, height: 150 }}
        >
          {previewUrl ? (
            <img
              src={previewUrl}
              alt="Label preview"
              className="rounded-md border border-border bg-white shadow-md"
              style={
                previewAspect >= 280 / 150
                  ? { width: '100%', height: 'auto' }
                  : { height: '100%', width: 'auto' }
              }
            />
          ) : (
            <Spinner className="h-6 w-6" />
          )}
        </div>
        <p className="text-xs text-slate-500">
          {formatDims(dims.widthMm, dims.heightMm)}
          {isNativePlatform() && (
            <span className="block font-mono text-[10px] text-slate-400">
              IPP media: {ippMediaKeyword}
            </span>
          )}
        </p>
      </div>

      {isNativePlatform() && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2.5 text-xs leading-relaxed text-indigo-950">
          <strong>Printing on PC?</strong> Use{' '}
          <strong>Send to PC print station</strong> (Pro) to get a code, then open the print
          station in your computer&apos;s browser — no DroidPrint needed.
        </div>
      )}

      {/* Content toggles */}
      <div className="flex flex-wrap gap-2">
        <Toggle active={showLabel} onClick={() => setShowLabel((v) => !v)}>
          Name
        </Toggle>
        <Toggle active={showCode} onClick={() => setShowCode((v) => !v)}>
          Code
        </Toggle>
        <Toggle
          active={showRoom}
          disabled={!roomName}
          onClick={() => setShowRoom((v) => !v)}
        >
          Room
        </Toggle>
        <button
          type="button"
          onClick={() => setRotated((v) => !v)}
          className="ml-auto flex items-center gap-1.5 rounded-full border border-border bg-white px-3 py-1.5 text-sm font-medium text-slate-600 active:bg-surface-muted"
        >
          <RotateIcon width={15} height={15} />
          Rotate
        </button>
      </div>

      {/* Size picker */}
      <div className="flex flex-col gap-3">
        {LABEL_GROUPS.map((group) => (
          <div key={group} className="flex flex-col gap-2">
            <p className="text-xs font-semibold tracking-wide text-slate-400 uppercase">
              {group}
            </p>
            <div className="grid grid-cols-2 gap-2">
              {LABEL_SIZES.filter((s) => s.group === group).map((s) => (
                <SizeCard
                  key={s.id}
                  active={sizeId === s.id}
                  widthMm={s.widthMm}
                  heightMm={s.heightMm}
                  name={s.name}
                  sub={s.ref}
                  onClick={() => setSizeId(s.id)}
                />
              ))}
            </div>
          </div>
        ))}

        {/* Custom */}
        <div className="flex flex-col gap-2">
          <p className="text-xs font-semibold tracking-wide text-slate-400 uppercase">
            Custom
          </p>
          <SizeCard
            active={sizeId === 'custom'}
            widthMm={unit === 'in' ? inToMm(Number(customW) || 0) : Number(customW) || 0}
            heightMm={unit === 'in' ? inToMm(Number(customH) || 0) : Number(customH) || 0}
            name="Custom size"
            onClick={() => setSizeId('custom')}
          />
          {sizeId === 'custom' && (
            <div className="flex items-end gap-2">
              <label className="flex flex-1 flex-col gap-1 text-xs text-slate-500">
                Width
                <input
                  type="number"
                  inputMode="decimal"
                  value={customW}
                  onChange={(e) => setCustomW(e.target.value)}
                  className="rounded-lg border border-border px-3 py-2 text-sm focus:border-brand-400 focus:outline-none"
                />
              </label>
              <span className="pb-2.5 text-slate-400">×</span>
              <label className="flex flex-1 flex-col gap-1 text-xs text-slate-500">
                Height
                <input
                  type="number"
                  inputMode="decimal"
                  value={customH}
                  onChange={(e) => setCustomH(e.target.value)}
                  className="rounded-lg border border-border px-3 py-2 text-sm focus:border-brand-400 focus:outline-none"
                />
              </label>
              <div className="flex overflow-hidden rounded-lg border border-border">
                {(['mm', 'in'] as const).map((u) => (
                  <button
                    key={u}
                    type="button"
                    onClick={() => switchUnit(u, unit, customW, customH, setUnit, setCustomW, setCustomH)}
                    className={cn(
                      'px-3 py-2 text-sm',
                      unit === u ? 'bg-brand-50 text-brand-600' : 'text-slate-500',
                    )}
                  >
                    {u}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Actions */}
      <div className="sticky bottom-0 flex flex-col gap-2 bg-surface pt-1">
        <div className="flex gap-2">
          <Button
            block
            disabled={busy !== null}
            onClick={() => void onPrint()}
            leftIcon={<PrinterIcon width={18} height={18} />}
          >
            {busy === 'print' ? 'Printing…' : 'Print'}
          </Button>
          {isNativePlatform() && (
            <Button
              variant="secondary"
              disabled={busy !== null}
              onClick={() => void onSharePdf()}
            >
              {busy === 'share' ? '…' : 'Share PDF'}
            </Button>
          )}
        </div>
        <div className="flex gap-2">
          <Button
            variant="secondary"
            disabled={busy !== null}
            onClick={() => void onPng()}
            leftIcon={<DownloadIcon width={18} height={18} />}
          >
            {busy === 'png' ? '…' : 'PNG'}
          </Button>
          <Button
            variant="secondary"
            disabled={busy !== null}
            onClick={() => void onPdf()}
            leftIcon={<DownloadIcon width={18} height={18} />}
          >
            {busy === 'pdf' ? '…' : 'Save PDF'}
          </Button>
        </div>
      </div>
    </div>
  )
}

function switchUnit(
  to: Unit,
  from: Unit,
  w: string,
  h: string,
  setUnit: (u: Unit) => void,
  setW: (s: string) => void,
  setH: (s: string) => void,
) {
  if (to === from) return
  const conv = (v: string) => {
    const n = Number(v) || 0
    const mm = to === 'in' ? n / 25.4 : n * 25.4
    return String(Math.round(mm * 100) / 100)
  }
  setW(conv(w))
  setH(conv(h))
  setUnit(to)
}

function Toggle({
  active,
  disabled,
  onClick,
  children,
}: {
  active: boolean
  disabled?: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'rounded-full border px-3 py-1.5 text-sm font-medium transition-colors',
        disabled
          ? 'cursor-not-allowed border-border bg-surface-muted text-slate-300'
          : active
            ? 'border-brand-500 bg-brand-50 text-brand-700'
            : 'border-border bg-white text-slate-500',
      )}
    >
      {children}
    </button>
  )
}

function SizeCard({
  active,
  widthMm,
  heightMm,
  name,
  sub,
  onClick,
}: {
  active: boolean
  widthMm: number
  heightMm: number
  name: string
  sub?: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex items-center gap-3 rounded-xl border-2 p-2.5 text-left transition-colors',
        active ? 'border-brand-500 bg-brand-50' : 'border-border bg-white',
      )}
    >
      <AspectIcon widthMm={widthMm} heightMm={heightMm} />
      <div className="min-w-0">
        <p className="truncate text-sm font-medium text-slate-800">{name}</p>
        {sub && <p className="truncate text-xs text-slate-400">{sub}</p>}
      </div>
    </button>
  )
}

/** A little rectangle with the label's real aspect ratio, shadow + border. */
function AspectIcon({ widthMm, heightMm }: { widthMm: number; heightMm: number }) {
  const box = 30
  const aspect = widthMm > 0 && heightMm > 0 ? widthMm / heightMm : 1
  let w = box
  let h = box
  if (aspect >= 1) h = Math.max(8, box / aspect)
  else w = Math.max(8, box * aspect)
  return (
    <span className="flex h-9 w-9 shrink-0 items-center justify-center">
      <span
        className="rounded-[3px] border border-slate-300 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.25)]"
        style={{ width: w, height: h }}
      />
    </span>
  )
}
