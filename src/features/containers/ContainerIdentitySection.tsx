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
  StoreIcon,
} from '@/components/ui/Icon'
import { cn } from '@/lib/cn'
import { usePro } from '@/features/pro/ProContext'
import { LabelDesigner } from './LabelDesigner'

interface ContainerIdentitySectionProps {
  containerId?: string
  code: string
  label: string
  roomName?: string
}

/**
 * Shows how to mark a container in the real world — Sharpie-first, QR optional.
 * This is the main "what do I do with this code?" surface on container detail.
 */
export function ContainerIdentitySection({
  containerId,
  code,
  label,
  roomName,
}: ContainerIdentitySectionProps) {
  const navigate = useNavigate()
  const { isPro, openPaywall } = usePro()
  const [dataUrl, setDataUrl] = useState<string>()
  const [designerOpen, setDesignerOpen] = useState(false)
  const [qrOpen, setQrOpen] = useState(false)
  const [tipsHidden, setTipsHidden] = useState<boolean>(() => {
    try {
      return localStorage.getItem('mae.container.markingTips.hidden.v1') === '1'
    } catch {
      return false
    }
  })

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

  const setTipsVisibility = (hidden: boolean) => {
    setTipsHidden(hidden)
    try {
      localStorage.setItem('mae.container.markingTips.hidden.v1', hidden ? '1' : '0')
    } catch {
      // Ignore storage availability errors.
    }
  }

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
        <div className="flex flex-col gap-3 p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-slate-900">Container identity</p>
              <p className="mt-0.5 text-xs text-slate-500">
                Works for marker-only, QR/printing, and store-bought tags.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setTipsVisibility(!tipsHidden)}
              className="rounded-lg border border-border bg-white px-2.5 py-1.5 text-xs font-medium text-slate-500 active:bg-slate-50"
            >
              {tipsHidden ? 'Show tips' : 'Hide tips'}
            </button>
          </div>

          <div className="rounded-xl border border-dashed border-brand-300 bg-white px-3.5 py-3 text-center">
            <p className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
              Code
            </p>
            <p className="mt-1.5 font-mono text-2xl font-bold tracking-widest text-slate-900">
              {code}
            </p>
            <p className="mt-1 text-xs text-slate-500">{label}</p>
          </div>

          {!tipsHidden && (
            <>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <div className="rounded-xl border border-border bg-white p-3">
                  <p className="text-xs font-semibold text-slate-800">✏️ No printer</p>
                  <p className="mt-1 text-xs text-slate-500">
                    Write the code on the container.
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-white p-3">
                  <p className="text-xs font-semibold text-slate-800">🖨️ Have printer</p>
                  <p className="mt-1 text-xs text-slate-500">
                    Print/export a QR label.
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-white p-3">
                  <p className="text-xs font-semibold text-slate-800">🏷️ Want ready tags</p>
                  <p className="mt-1 text-xs text-slate-500">
                    Buy reusable QR/NFC tags.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <Button
                  size="sm"
                  variant="secondary"
                  leftIcon={<ScanIcon width={16} height={16} />}
                  onClick={() => navigate('/scan')}
                >
                  Scan written code
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  leftIcon={<PrinterIcon width={16} height={16} />}
                  onClick={() => setQrOpen(true)}
                >
                  Show QR options
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  leftIcon={<StoreIcon width={16} height={16} />}
                  onClick={() => navigate('/store')}
                >
                  Get tags
                </Button>
              </div>
            </>
          )}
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
              {containerId && (
                <Button
                  block
                  variant="secondary"
                  leftIcon={isPro ? undefined : <LockIcon width={16} height={16} />}
                  onClick={() =>
                    isPro
                      ? navigate(
                          `/print-station/share?pick=${encodeURIComponent(containerId)}`,
                        )
                      : openPaywall('label')
                  }
                >
                  Send to PC print station
                </Button>
              )}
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

