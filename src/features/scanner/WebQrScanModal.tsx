import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/Button'
import { hasWebQrScan, hasWebCamera } from '@/lib/platform'

interface WebQrScanModalProps {
  open: boolean
  onClose: () => void
  onResult: (raw: string) => void
}

/**
 * Browser QR scanner — webcam + BarcodeDetector (Chrome/Edge desktop) or
 * upload a photo of a QR code.
 */
export function WebQrScanModal({ open, onClose, onResult }: WebQrScanModalProps) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return

    setError(null)
    let raf = 0
    let stopped = false
    let detector: BarcodeDetector | null = null

    const stop = () => {
      stopped = true
      cancelAnimationFrame(raf)
      streamRef.current?.getTracks().forEach((t) => t.stop())
      streamRef.current = null
      if (videoRef.current) videoRef.current.srcObject = null
    }

    const tick = async () => {
      if (stopped || !videoRef.current || !detector) return
      const video = videoRef.current
      if (video.readyState >= HTMLMediaElement.HAVE_ENOUGH_DATA) {
        try {
          const codes = await detector.detect(video)
          const raw = codes[0]?.rawValue
          if (raw) {
            stop()
            onResult(raw)
            return
          }
        } catch {
          // ignore frame errors
        }
      }
      raf = requestAnimationFrame(() => {
        void tick()
      })
    }

    const start = async () => {
      if (!hasWebCamera()) {
        setError('No camera found. Upload a QR photo instead, or enter the code manually.')
        return
      }
      if (!hasWebQrScan()) {
        setError(
          'Live QR scan needs Chrome or Edge. Upload a QR photo below, or enter the code manually.',
        )
        return
      }
      try {
        detector = new BarcodeDetector({ formats: ['qr_code'] })
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        })
        if (stopped) {
          stream.getTracks().forEach((t) => t.stop())
          return
        }
        streamRef.current = stream
        const video = videoRef.current
        if (!video) return
        video.srcObject = stream
        await video.play()
        void tick()
      } catch {
        setError('Camera permission denied. Upload a QR photo or enter the code manually.')
      }
    }

    void start()
    return stop
  }, [open, onResult])

  const decodeFile = async (file: File) => {
    if (!hasWebQrScan()) {
      setError('This browser cannot read QR codes from images. Enter the code manually.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const bitmap = await createImageBitmap(file)
      const detector = new BarcodeDetector({ formats: ['qr_code'] })
      const codes = await detector.detect(bitmap)
      bitmap.close()
      const raw = codes[0]?.rawValue
      if (!raw) {
        setError('No QR code found in that image.')
        return
      }
      onResult(raw)
    } catch {
      setError('Could not read that image.')
    } finally {
      setBusy(false)
    }
  }

  if (!open) return null

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
      <div className="flex w-full max-w-lg flex-col gap-3 rounded-2xl bg-white p-4 shadow-2xl">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-900">Scan QR code</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-2 py-1 text-sm font-semibold text-slate-500 hover:bg-slate-100"
          >
            Close
          </button>
        </div>

        <div className="relative aspect-[4/3] overflow-hidden rounded-xl bg-slate-900">
          <video ref={videoRef} className="h-full w-full object-cover" playsInline muted />
          <div className="pointer-events-none absolute inset-8 rounded-xl border-2 border-dashed border-white/50" />
        </div>

        {error && (
          <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">{error}</p>
        )}

        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-slate-500">Upload QR photo</span>
          <input
            type="file"
            accept="image/*"
            disabled={busy}
            className="block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-brand-50 file:px-3 file:py-2 file:text-sm file:font-semibold file:text-brand-700"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) void decodeFile(file)
              e.target.value = ''
            }}
          />
        </label>

        <Button variant="secondary" block onClick={onClose}>
          Cancel
        </Button>
      </div>
    </div>
  )
}
