import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/Button'
import { Spinner } from '@/components/ui/Spinner'
import { LockIcon, RotateIcon } from '@/components/ui/Icon'
import { usePro } from '@/features/pro/ProContext'
import {
  cropImage,
  removeImageBackground,
  rotateImageClockwise,
  type ImageCrop,
} from '@/lib/photo'
import { useObjectUrl } from '@/lib/useObjectUrl'
import { cn } from '@/lib/cn'

type Handle = 'move' | 'nw' | 'ne' | 'sw' | 'se'

interface DragState {
  handle: Handle
  startX: number
  startY: number
  crop: ImageCrop
}

/**
 * Full-screen crop / rotate / background-removal editor for item and
 * container photos. Crop is preview-only until Done; rotate and remove-bg
 * apply immediately to the working image.
 */
export function PhotoEditor({
  open,
  blob,
  onClose,
  onSave,
  title = 'Edit photo',
}: {
  open: boolean
  blob: Blob | null
  onClose: () => void
  onSave: (blob: Blob) => void
  title?: string
}) {
  const { isPro, openPaywall } = usePro()
  const [working, setWorking] = useState<Blob | null>(null)
  const [crop, setCrop] = useState<ImageCrop>({ x: 0, y: 0, w: 1, h: 1 })
  const [natural, setNatural] = useState({ w: 1, h: 1 })
  const [square, setSquare] = useState(false)
  const [busy, setBusy] = useState<null | 'bg' | 'rotate' | 'save'>(null)
  const [error, setError] = useState<string>()
  const [layout, setLayout] = useState(0)
  const imgRef = useRef<HTMLImageElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<DragState | null>(null)
  const url = useObjectUrl(working)

  useEffect(() => {
    if (!open) return
    setWorking(blob)
    setSquare(false)
    setError(undefined)
    setBusy(null)
  }, [open, blob])

  useEffect(() => {
    if (!open) return
    const bump = () => setLayout((n) => n + 1)
    window.addEventListener('resize', bump)
    return () => window.removeEventListener('resize', bump)
  }, [open])

  const fitCrop = useCallback(
    (nw: number, nh: number, asSquare: boolean) => {
      if (asSquare) {
        const side = Math.min(nw, nh)
        return {
          x: (nw - side) / 2,
          y: (nh - side) / 2,
          w: side,
          h: side,
        }
      }
      const insetX = nw * 0.05
      const insetY = nh * 0.05
      return {
        x: insetX,
        y: insetY,
        w: nw - insetX * 2,
        h: nh - insetY * 2,
      }
    },
    [],
  )

  const onImageLoad = (el: HTMLImageElement) => {
    const nw = el.naturalWidth
    const nh = el.naturalHeight
    setNatural({ w: nw, h: nh })
    setCrop(fitCrop(nw, nh, square))
    requestAnimationFrame(() => setLayout((n) => n + 1))
  }

  const contentBox = (): {
    left: number
    top: number
    width: number
    height: number
    scale: number
  } | null => {
    const img = imgRef.current
    const stage = stageRef.current
    if (!img || !stage || !img.naturalWidth) return null
    const scale = Math.min(
      img.clientWidth / img.naturalWidth,
      img.clientHeight / img.naturalHeight,
    )
    const width = img.naturalWidth * scale
    const height = img.naturalHeight * scale
    const imgRect = img.getBoundingClientRect()
    const stageRect = stage.getBoundingClientRect()
    return {
      left: imgRect.left - stageRect.left + (img.clientWidth - width) / 2,
      top: imgRect.top - stageRect.top + (img.clientHeight - height) / 2,
      width,
      height,
      scale,
    }
  }

  const clampCrop = (next: ImageCrop, asSquare: boolean): ImageCrop => {
    const min = Math.max(24, Math.min(natural.w, natural.h) * 0.08)
    let { x, y, w, h } = next
    w = Math.max(min, Math.min(w, natural.w))
    h = Math.max(min, Math.min(h, natural.h))
    if (asSquare) {
      const side = Math.max(min, Math.min(w, h, natural.w, natural.h))
      w = side
      h = side
    }
    x = Math.max(0, Math.min(x, natural.w - w))
    y = Math.max(0, Math.min(y, natural.h - h))
    return { x, y, w, h }
  }

  const onPointerDown = (handle: Handle, e: React.PointerEvent) => {
    e.preventDefault()
    e.stopPropagation()
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    const box = contentBox()
    if (!box) return
    dragRef.current = {
      handle,
      startX: (e.clientX - (stageRef.current?.getBoundingClientRect().left ?? 0) - box.left) / box.scale,
      startY: (e.clientY - (stageRef.current?.getBoundingClientRect().top ?? 0) - box.top) / box.scale,
      crop: { ...crop },
    }
  }

  const onPointerMove = (e: React.PointerEvent) => {
    const drag = dragRef.current
    const box = contentBox()
    if (!drag || !box) return
    const x =
      (e.clientX - (stageRef.current?.getBoundingClientRect().left ?? 0) - box.left) / box.scale
    const y =
      (e.clientY - (stageRef.current?.getBoundingClientRect().top ?? 0) - box.top) / box.scale
    const dx = x - drag.startX
    const dy = y - drag.startY
    const c = drag.crop
    let next: ImageCrop
    if (drag.handle === 'move') {
      next = { ...c, x: c.x + dx, y: c.y + dy }
    } else {
      let nx = c.x
      let ny = c.y
      let nw = c.w
      let nh = c.h
      if (drag.handle.includes('w')) {
        nx = c.x + dx
        nw = c.w - dx
      }
      if (drag.handle.includes('e')) nw = c.w + dx
      if (drag.handle.includes('n')) {
        ny = c.y + dy
        nh = c.h - dy
      }
      if (drag.handle.includes('s')) nh = c.h + dy
      if (square) {
        const side = Math.max(nw, nh)
        if (drag.handle.includes('w')) nx = c.x + c.w - side
        if (drag.handle.includes('n')) ny = c.y + c.h - side
        nw = side
        nh = side
      }
      next = { x: nx, y: ny, w: nw, h: nh }
    }
    setCrop(clampCrop(next, square))
  }

  const onPointerUp = () => {
    dragRef.current = null
  }

  const toggleSquare = () => {
    const next = !square
    setSquare(next)
    setCrop(fitCrop(natural.w, natural.h, next))
  }

  const rotate = async () => {
    if (!working) return
    setBusy('rotate')
    setError(undefined)
    try {
      const out = await rotateImageClockwise(working)
      setWorking(out)
    } catch {
      setError('Could not rotate this photo.')
    } finally {
      setBusy(null)
    }
  }

  const removeBg = async () => {
    if (!working) return
    if (!isPro) {
      openPaywall('background-removal')
      return
    }
    setBusy('bg')
    setError(undefined)
    try {
      const out = await removeImageBackground(working)
      setWorking(out)
    } catch {
      setError('Background removal failed. The photo was kept unchanged.')
    } finally {
      setBusy(null)
    }
  }

  const save = async () => {
    if (!working) return
    setBusy('save')
    setError(undefined)
    try {
      const out = await cropImage(working, crop)
      onSave(out)
      onClose()
    } catch {
      setError('Could not crop this photo.')
    } finally {
      setBusy(null)
    }
  }

  if (!open || !working) return null

  // `layout` invalidates overlay coords after load / rotate / resize.
  const box = layout >= 0 ? contentBox() : null
  const cropStyle =
    box != null
      ? {
          left: box.left + crop.x * box.scale,
          top: box.top + crop.y * box.scale,
          width: crop.w * box.scale,
          height: crop.h * box.scale,
        }
      : null

  return (
    <div className="fixed inset-0 z-[70] flex flex-col bg-slate-950 text-white">
      <div
        className="flex items-center justify-between gap-2 px-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2"
      >
        <button
          type="button"
          className="h-10 px-2 text-sm font-semibold text-slate-300"
          disabled={busy !== null}
          onClick={onClose}
        >
          Cancel
        </button>
        <h2 className="text-sm font-semibold">{title}</h2>
        <Button size="sm" disabled={busy !== null} onClick={() => void save()}>
          {busy === 'save' ? 'Saving…' : 'Done'}
        </Button>
      </div>

      <div
        ref={stageRef}
        className="relative min-h-0 flex-1 touch-none overflow-hidden"
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        {url && (
          <img
            ref={imgRef}
            src={url}
            alt=""
            className="h-full w-full object-contain"
            draggable={false}
            onLoad={(e) => onImageLoad(e.currentTarget)}
          />
        )}
        {cropStyle && (
          <div
            className="absolute cursor-move border-2 border-white"
            style={{
              ...cropStyle,
              boxShadow: '0 0 0 9999px rgba(0,0,0,0.55)',
            }}
            onPointerDown={(e) => onPointerDown('move', e)}
          >
            {(['nw', 'ne', 'sw', 'se'] as const).map((handle) => (
              <span
                key={handle}
                className={cn(
                  'absolute h-4 w-4 rounded-sm border-2 border-slate-900 bg-white',
                  handle === 'nw' && '-left-2 -top-2 cursor-nwse-resize',
                  handle === 'ne' && '-right-2 -top-2 cursor-nesw-resize',
                  handle === 'sw' && '-bottom-2 -left-2 cursor-nesw-resize',
                  handle === 'se' && '-bottom-2 -right-2 cursor-nwse-resize',
                )}
                onPointerDown={(e) => onPointerDown(handle, e)}
              />
            ))}
          </div>
        )}
        {busy && (
          <div className="absolute inset-0 flex items-center justify-center bg-slate-950/40">
            <Spinner className="h-8 w-8 text-white" />
          </div>
        )}
      </div>

      <div className="flex flex-col gap-2 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
        {error && <p className="text-center text-xs text-red-300">{error}</p>}
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            disabled={busy !== null}
            onClick={() => void rotate()}
            leftIcon={<RotateIcon width={16} height={16} />}
          >
            Rotate
          </Button>
          <Button
            size="sm"
            variant={square ? 'primary' : 'secondary'}
            disabled={busy !== null}
            onClick={toggleSquare}
          >
            {square ? 'Square' : 'Free crop'}
          </Button>
          <Button size="sm" variant="secondary" disabled={busy !== null} onClick={() => void removeBg()}>
            <span className="flex items-center gap-1.5">
              {!isPro && <LockIcon width={14} height={14} />}
              {busy === 'bg' ? 'Removing…' : 'Remove background'}
            </span>
          </Button>
        </div>
        <p className="text-center text-[11px] text-slate-400">
          Drag the box to crop · pinch isn&apos;t needed — drag the corners
        </p>
      </div>
    </div>
  )
}
