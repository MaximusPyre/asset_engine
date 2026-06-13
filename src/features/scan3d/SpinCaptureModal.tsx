import { useCallback, useEffect, useRef, useState } from 'react'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { removeImageBackground } from '@/lib/photo'
import { mesh3dDiamondCost } from '@/features/game/economy'
import {
  CLOUD_ENGINES,
  getCloudEngine,
  getMesh3DProvider,
  setCloudEngine,
  type CloudEngine,
} from './mesh3d'

/**
 * Guided 360° "3D scan" capture (Pro). Live camera preview; once started it
 * grabs a frame at a steady cadence while the user slowly orbits the object
 * (or spins it on the spot). The first frame is background-removed into a
 * clean cutout used as the container's icon and map marker.
 */

export const SPIN_FRAME_COUNT = 12
const CAPTURE_INTERVAL_MS = 800
const MAX_FRAME_SIDE = 720

interface SpinCaptureModalProps {
  open: boolean
  onClose: () => void
  onComplete: (frames: Blob[], icon: Blob | null) => void | Promise<void>
  /**
   * What's being scanned — drives the angle guidance. Field-tested:
   * small items reconstruct best from LEVEL side views; furniture (big,
   * floor-standing) reconstructs best from ~45° DOWN, which captures the
   * top surfaces the AI otherwise has to invent.
   */
  subject?: 'item' | 'furniture'
}

type Phase = 'starting' | 'ready' | 'capturing' | 'processing' | 'error'
type Mode = 'auto' | 'manual'

/**
 * Inline Manticore Cloud engine switch shown right before a scan, so users
 * can flip between Hunyuan3D and Meshy without digging into settings.
 * Hidden when scans run on a BYO-key provider.
 */
function EnginePicker() {
  const [engine, setEngine] = useState<CloudEngine>(getCloudEngine)
  if (getMesh3DProvider() !== 'manticore') return null
  return (
    <div className="flex items-center gap-1.5">
      <span className="text-[11px] font-semibold text-slate-400">AI engine:</span>
      <div className="flex gap-1">
        {CLOUD_ENGINES.map((e) => (
          <button
            key={e.id}
            type="button"
            onClick={() => {
              setEngine(e.id)
              setCloudEngine(e.id)
            }}
            className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
              engine === e.id
                ? 'border-violet-400 bg-violet-50 text-violet-700'
                : 'border-slate-200 bg-white text-slate-500'
            }`}
          >
            {e.name} · {mesh3dDiamondCost(undefined, e.id)} 💎
          </button>
        ))}
      </div>
    </div>
  )
}

/** Minimum angles for a usable manual capture (enough for an AI mesh). */
const MIN_MANUAL_FRAMES = 4

/** Per-subject camera-pitch sweet spot (° relative to level; down = negative). */
const PITCH_TARGETS = {
  item: { center: 0, tolerance: 12, label: 'level — aim straight at it' },
  furniture: { center: -45, tolerance: 18, label: '45° down — like photographing a table' },
} as const

/**
 * Live camera pitch from device orientation. 0 = camera pointing straight
 * ahead (level with the object); negative = tilted down.
 */
function useCameraPitch(active: boolean): number | null {
  const [pitch, setPitch] = useState<number | null>(null)
  useEffect(() => {
    if (!active) return
    const onOrientation = (e: DeviceOrientationEvent) => {
      // Portrait, phone upright, camera level → beta ≈ 90.
      if (e.beta != null) setPitch(e.beta - 90)
    }
    window.addEventListener('deviceorientation', onOrientation)
    return () => window.removeEventListener('deviceorientation', onOrientation)
  }, [active])
  return pitch
}

export function SpinCaptureModal({
  open,
  onClose,
  onComplete,
  subject = 'item',
}: SpinCaptureModalProps) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const framesRef = useRef<Blob[]>([])
  const timerRef = useRef<number | null>(null)
  const [phase, setPhase] = useState<Phase>('starting')
  const [mode, setMode] = useState<Mode>('auto')
  const [count, setCount] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const pitch = useCameraPitch(open && (phase === 'ready' || phase === 'capturing'))
  const target = PITCH_TARGETS[subject]
  const offTarget = pitch != null && Math.abs(pitch - target.center) > target.tolerance

  const stopStream = useCallback(() => {
    if (timerRef.current != null) {
      clearInterval(timerRef.current)
      timerRef.current = null
    }
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
  }, [])

  // Open/close the camera with the modal.
  useEffect(() => {
    if (!open) return
    let cancelled = false
    framesRef.current = []
    setCount(0)
    setError(null)
    setPhase('starting')

    void (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment', width: { ideal: 1280 } },
          audio: false,
        })
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop())
          return
        }
        streamRef.current = stream
        if (videoRef.current) {
          videoRef.current.srcObject = stream
          await videoRef.current.play()
        }
        setPhase('ready')
      } catch (err) {
        console.error('[scan3d] camera failed', err)
        setError('Camera unavailable. Check camera permission for the app.')
        setPhase('error')
      }
    })()

    return () => {
      cancelled = true
      stopStream()
    }
  }, [open, stopStream])

  const grabFrame = useCallback(async (): Promise<Blob | null> => {
    const video = videoRef.current
    if (!video || video.videoWidth === 0) return null
    const scale = Math.min(1, MAX_FRAME_SIDE / Math.max(video.videoWidth, video.videoHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(video.videoWidth * scale)
    canvas.height = Math.round(video.videoHeight * scale)
    canvas.getContext('2d')!.drawImage(video, 0, 0, canvas.width, canvas.height)
    return new Promise((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.85),
    )
  }, [])

  const finalize = useCallback(async () => {
    if (timerRef.current != null) clearInterval(timerRef.current)
    timerRef.current = null
    stopStream()
    setPhase('processing')
    // Cut the subject out of the first frame for the icon/marker.
    let icon: Blob | null = null
    try {
      icon = await removeImageBackground(framesRef.current[0]!)
    } catch (err) {
      console.warn('[scan3d] background removal failed, using raw frame', err)
      icon = framesRef.current[0]!
    }
    await onComplete([...framesRef.current], icon)
    onClose()
  }, [onClose, onComplete, stopStream])

  const startCapture = useCallback(() => {
    setPhase('capturing')
    timerRef.current = window.setInterval(() => {
      void (async () => {
        const frame = await grabFrame()
        if (!frame) return
        framesRef.current.push(frame)
        const n = framesRef.current.length
        setCount(n)
        if (n >= SPIN_FRAME_COUNT) await finalize()
      })()
    }, CAPTURE_INTERVAL_MS)
  }, [grabFrame, finalize])

  // Manual mode: one tap = one angle, at the user's own pace.
  const snapManual = useCallback(async () => {
    const frame = await grabFrame()
    if (!frame) return
    framesRef.current.push(frame)
    const n = framesRef.current.length
    setCount(n)
    if (n >= SPIN_FRAME_COUNT) await finalize()
  }, [grabFrame, finalize])

  const handleClose = () => {
    stopStream()
    onClose()
  }

  const progress = count / SPIN_FRAME_COUNT

  return (
    <Modal open={open} onClose={handleClose} title="3D scan">
      <div className="flex flex-col gap-3">
        <div className="relative overflow-hidden rounded-2xl bg-slate-950">
          <video
            ref={videoRef}
            playsInline
            muted
            className="aspect-[3/4] w-full object-cover"
          />
          {/* Capture progress ring */}
          {(phase === 'capturing' || phase === 'processing') && (
            <div className="absolute inset-x-0 top-3 flex justify-center">
              <span className="rounded-full bg-slate-900/80 px-3 py-1 text-sm font-bold text-white">
                {phase === 'processing'
                  ? '✨ Building your model…'
                  : `📸 ${count} / ${SPIN_FRAME_COUNT} angles`}
              </span>
            </div>
          )}
          {phase === 'capturing' && (
            <div className="absolute inset-x-4 bottom-3 h-1.5 overflow-hidden rounded-full bg-white/25">
              <div
                className="h-full rounded-full bg-emerald-400 transition-all duration-300"
                style={{ width: `${progress * 100}%` }}
              />
            </div>
          )}
          {phase === 'starting' && (
            <p className="absolute inset-0 flex items-center justify-center text-sm text-slate-400">
              Starting camera…
            </p>
          )}
          {/* Live angle meter — the sweet spot depends on what's being scanned. */}
          {(phase === 'ready' || phase === 'capturing') && pitch != null && (
            <div className="absolute inset-x-0 bottom-8 flex justify-center">
              <span
                className={`flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold transition-colors ${
                  offTarget
                    ? 'bg-amber-500/95 text-white'
                    : 'bg-emerald-500/90 text-white'
                }`}
              >
                {offTarget
                  ? pitch < target.center
                    ? `📐 Tilt UP a bit — aim ${target.label}`
                    : `📐 Tilt DOWN a bit — aim ${target.label}`
                  : `✅ Perfect angle (${target.label.split(' — ')[0]})`}
              </span>
            </div>
          )}
        </div>

        {phase === 'error' ? (
          <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>
        ) : mode === 'auto' ? (
          <p className="text-xs leading-relaxed text-slate-500">
            <strong>
              {subject === 'furniture'
                ? 'Aim about 45° down at it'
                : 'Get level with the object'}
            </strong>{' '}
            (the meter on screen keeps you honest). Clear background, object
            filling most of the frame. Tap start, then{' '}
            <strong>walk slowly around it</strong> keeping the same height and
            angle — one full circle in about{' '}
            {Math.round((SPIN_FRAME_COUNT * CAPTURE_INTERVAL_MS) / 1000)} seconds.
          </p>
        ) : (
          <p className="text-xs leading-relaxed text-slate-500">
            <strong>Cramped space? This mode is for you.</strong> Keep the
            camera{' '}
            <strong>
              {subject === 'furniture' ? 'about 45° down' : 'level with the object'}
            </strong>{' '}
            (watch the meter) and tap the shutter from every side you can
            reach — even {MIN_MANUAL_FRAMES} angles makes a usable model; more
            sides, better model. Can't get behind it? Shots from the front
            corners beat nothing.
          </p>
        )}

        {phase === 'ready' && (
          <>
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
              {(
                [
                  ['auto', '🚶 Timed walk'],
                  ['manual', '📸 Tap each angle'],
                ] as const
              ).map(([m, label]) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMode(m)}
                  className={`rounded-lg px-2 py-1.5 text-xs font-semibold transition-colors ${
                    mode === m ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <EnginePicker />
            <Button
              block
              size="lg"
              onClick={() => (mode === 'auto' ? startCapture() : setPhase('capturing'))}
            >
              🧊 Start 3D scan
            </Button>
          </>
        )}
        {phase === 'capturing' && mode === 'manual' && (
          <div className="flex items-center gap-2">
            <Button block size="lg" onClick={() => void snapManual()}>
              📸 Snap angle {Math.min(count + 1, SPIN_FRAME_COUNT)}
            </Button>
            <Button
              variant="secondary"
              size="lg"
              disabled={count < MIN_MANUAL_FRAMES}
              onClick={() => void finalize()}
            >
              ✅ Done
            </Button>
          </div>
        )}
        {phase === 'capturing' && (
          <Button block variant="secondary" onClick={handleClose}>
            Cancel
          </Button>
        )}
        {phase === 'processing' && (
          <Button block disabled>
            Cutting out the background…
          </Button>
        )}
        {phase === 'error' && (
          <Button block variant="secondary" onClick={handleClose}>
            Close
          </Button>
        )}
      </div>
    </Modal>
  )
}
