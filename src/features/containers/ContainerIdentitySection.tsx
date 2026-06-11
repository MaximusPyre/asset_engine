import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { boxQrDataUrl, encodeBoxPayload } from '@/lib/qr'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Spinner } from '@/components/ui/Spinner'
import {
  ChevronDownIcon,
  HelpIcon,
  LockIcon,
  PrinterIcon,
  QrIcon,
  ScanIcon,
} from '@/components/ui/Icon'
import { cn } from '@/lib/cn'
import { usePro } from '@/features/pro/ProContext'
import { LabelDesigner } from './LabelDesigner'

interface ContainerIdentitySectionProps {
  code: string
  label: string
  roomName?: string
}

/**
 * Shows how to mark a container in the real world — Sharpie-first, QR optional.
 * This is the main "what do I do with this code?" surface on container detail.
 */
export function ContainerIdentitySection({
  code,
  label,
  roomName,
}: ContainerIdentitySectionProps) {
  const navigate = useNavigate()
  const { isPro, openPaywall } = usePro()
  const [dataUrl, setDataUrl] = useState<string>()
  const [designerOpen, setDesignerOpen] = useState(false)
  const [qrOpen, setQrOpen] = useState(false)

  useEffect(() => {
    let active = true
    boxQrDataUrl(code).then((url) => {
      if (active) setDataUrl(url)
    })
    return () => {
      active = false
    }
  }, [code])

  const fileName = `${code}.png`

  const handleShare = async () => {
    if (!dataUrl) return
    try {
      const blob = await (await fetch(dataUrl)).blob()
      const file = new File([blob], fileName, { type: 'image/png' })
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: label,
          text: encodeBoxPayload(code),
        })
        return
      }
    } catch {
      // Fall through to download.
    }
    const link = document.createElement('a')
    link.href = dataUrl
    link.download = fileName
    link.click()
  }

  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center justify-between px-1">
        <h2 className="text-sm font-semibold tracking-wide text-slate-500 uppercase">
          Mark this container
        </h2>
        <button
          type="button"
          onClick={() => navigate('/guide')}
          className="flex items-center gap-1 text-xs font-medium text-brand-600 active:text-brand-700"
        >
          <HelpIcon width={14} height={14} />
          How it works
        </button>
      </div>

      <Card className="overflow-hidden border-brand-200 bg-gradient-to-br from-brand-50 via-white to-white">
        <div className="flex flex-col gap-4 p-5">
          <div>
            <p className="text-sm font-semibold text-slate-900">No printer? No problem.</p>
            <p className="mt-1 text-sm text-slate-600">
              Write this code on the box with a marker. Later, scan it from{' '}
              <span className="font-medium">Scan / Find</span> to open this container instantly.
            </p>
          </div>

          <div className="rounded-2xl border-2 border-dashed border-brand-300 bg-white px-4 py-5 text-center">
            <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
              Write this on the box
            </p>
            <p className="mt-2 font-mono text-3xl font-bold tracking-widest text-slate-900">
              {code}
            </p>
            <p className="mt-2 text-xs text-slate-500">{label}</p>
          </div>

          <ol className="flex flex-col gap-3 text-sm text-slate-700">
            <MarkStep n={1} icon="✏️" title="Write the code">
              Use a Sharpie or label tape. Make letters big and clear on the side of the box.
            </MarkStep>
            <MarkStep n={2} icon="📦" title="Add items below">
              Scroll down and log what is inside. Search will find them later.
            </MarkStep>
            <MarkStep n={3} icon="📷" title="Scan to open">
              <span className="font-medium">Scan / Find</span> →{' '}
              <span className="font-medium">Scan a written code</span> → point at{' '}
              <span className="font-mono font-semibold">{code}</span>
            </MarkStep>
          </ol>

          <div className="flex flex-col gap-2">
            <Button
              block
              leftIcon={<ScanIcon width={18} height={18} />}
              onClick={() => navigate('/scan')}
            >
              Try scanning a written code
            </Button>
            <Button block variant="ghost" onClick={() => navigate('/guide')}>
              Read the full quick-start guide
            </Button>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setQrOpen((v) => !v)}
          className="flex w-full items-center gap-3 border-t border-border bg-surface-muted/60 px-5 py-3.5 text-left text-sm transition-colors active:bg-surface-muted"
        >
          <QrIcon width={18} height={18} className="shrink-0 text-slate-500" />
          <span className="min-w-0 flex-1">
            <span className="block font-medium text-slate-800">Have a label printer or QR tag?</span>
            <span className="block text-xs text-slate-500">Optional — show QR code &amp; print options</span>
          </span>
          <ChevronDownIcon
            width={18}
            height={18}
            className={cn('shrink-0 text-slate-400 transition-transform', qrOpen && 'rotate-180')}
          />
        </button>

        {qrOpen && (
          <div className="flex flex-col items-center gap-4 border-t border-border bg-white p-5">
            <div className="flex h-44 w-44 items-center justify-center rounded-2xl border border-border bg-white p-3">
              {dataUrl ? (
                <img src={dataUrl} alt={`QR code for ${label}`} className="h-full w-full" />
              ) : (
                <Spinner className="h-7 w-7" />
              )}
            </div>
            <div className="flex w-full flex-col gap-2">
              <Button
                block
                variant="secondary"
                leftIcon={
                  isPro ? (
                    <PrinterIcon width={18} height={18} />
                  ) : (
                    <LockIcon width={16} height={16} />
                  )
                }
                onClick={() => (isPro ? setDesignerOpen(true) : openPaywall('label'))}
              >
                Print / export label
              </Button>
              <Button variant="ghost" block disabled={!dataUrl} onClick={handleShare}>
                Share QR only
              </Button>
            </div>
          </div>
        )}
      </Card>

      <LabelDesigner
        open={designerOpen}
        onClose={() => setDesignerOpen(false)}
        code={code}
        label={label}
        roomName={roomName}
      />
    </section>
  )
}

function MarkStep({
  n,
  icon,
  title,
  children,
}: {
  n: number
  icon: string
  title: string
  children: React.ReactNode
}) {
  return (
    <li className="flex gap-3">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-100 text-sm font-bold text-brand-700">
        {n}
      </span>
      <span className="min-w-0 flex-1 pt-0.5">
        <span className="flex items-center gap-1.5 font-medium text-slate-900">
          <span aria-hidden>{icon}</span>
          {title}
        </span>
        <span className="mt-0.5 block text-slate-600">{children}</span>
      </span>
    </li>
  )
}
