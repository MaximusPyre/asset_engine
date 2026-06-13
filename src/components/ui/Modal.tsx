import type { ReactNode } from 'react'
import { useEffect } from 'react'
import { cn } from '@/lib/cn'

interface ModalProps {
  open: boolean
  onClose: () => void
  title?: string
  children: ReactNode
  /** Render as a bottom sheet (default) or centred dialog. */
  variant?: 'sheet' | 'dialog'
}

export function Modal({
  open,
  onClose,
  title,
  children,
  variant = 'sheet',
}: ModalProps) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  return (
    <div
      className={cn(
        'animate-backdrop fixed inset-0 z-50 flex bg-slate-900/40 backdrop-blur-sm',
        variant === 'sheet' ? 'items-end' : 'items-center justify-center p-4',
      )}
      // The AdMob banner is a NATIVE overlay pinned to the bottom of the
      // screen — reserve its height so sheets/dialog buttons are never
      // hidden underneath it (e.g. the paywall's close/CTA buttons).
      style={{ paddingBottom: 'var(--ad-banner-height, 0px)' }}
      onClick={onClose}
    >
      <div
        className={cn(
          'relative w-full bg-surface shadow-xl',
          variant === 'sheet'
            ? 'animate-sheet max-h-[85vh] overflow-y-auto rounded-t-3xl pb-[env(safe-area-inset-bottom)]'
            : 'animate-dialog max-h-[85vh] max-w-md overflow-y-auto rounded-2xl',
        )}
        onClick={(e) => e.stopPropagation()}
      >
        {variant === 'sheet' && (
          <div className="flex justify-center pt-3">
            <span className="h-1.5 w-10 rounded-full bg-slate-300" />
          </div>
        )}
        {title && (
          <h2 className="px-5 pt-4 text-lg font-semibold text-slate-900">
            {title}
          </h2>
        )}
        <div className="p-5">{children}</div>
      </div>
    </div>
  )
}
