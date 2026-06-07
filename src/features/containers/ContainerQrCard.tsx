import { useEffect, useState } from 'react'
import { boxQrDataUrl, encodeBoxPayload } from '@/lib/qr'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Spinner } from '@/components/ui/Spinner'
import { LockIcon, PrinterIcon, QrIcon } from '@/components/ui/Icon'
import { usePro } from '@/features/pro/ProContext'
import { LabelDesigner } from './LabelDesigner'

interface ContainerQrCardProps {
  code: string
  label: string
  roomName?: string
}

/** Renders a container's QR code with options to share or download it. */
export function ContainerQrCard({ code, label, roomName }: ContainerQrCardProps) {
  const { isPro, openPaywall } = usePro()
  const [dataUrl, setDataUrl] = useState<string>()
  const [designerOpen, setDesignerOpen] = useState(false)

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
    <Card className="flex flex-col items-center gap-4 p-5">
      <div className="flex items-center gap-2 self-start text-sm font-semibold tracking-wide text-slate-500 uppercase">
        <QrIcon width={16} height={16} />
        QR code
      </div>
      <div className="flex h-52 w-52 items-center justify-center rounded-2xl border border-border bg-white p-3">
        {dataUrl ? (
          <img src={dataUrl} alt={`QR code for ${label}`} className="h-full w-full" />
        ) : (
          <Spinner className="h-7 w-7" />
        )}
      </div>
      <p className="font-mono text-sm tracking-wide text-slate-500">{code}</p>
      <div className="flex w-full flex-col gap-2">
        <Button
          block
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
      <LabelDesigner
        open={designerOpen}
        onClose={() => setDesignerOpen(false)}
        code={code}
        label={label}
        roomName={roomName}
      />
    </Card>
  )
}
