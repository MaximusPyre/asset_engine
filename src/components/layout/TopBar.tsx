import type { ReactNode } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { ChevronLeftIcon } from '@/components/ui/Icon'
import { goBack } from '@/lib/navigation'

interface TopBarProps {
  title: string
  subtitle?: string
  /**
   * Show a back chevron.
   * - `true` — smart back (history when possible, else logical parent)
   * - function — custom handler
   */
  back?: boolean | (() => void)
  /** Override the fallback path when history can't go back. */
  backTo?: string
  /** Right-aligned actions (buttons, icons). */
  actions?: ReactNode
}

export function TopBar({ title, subtitle, back, backTo, actions }: TopBarProps) {
  const navigate = useNavigate()
  const { pathname } = useLocation()

  const handleBack = () => {
    if (typeof back === 'function') back()
    else goBack(navigate, pathname, backTo)
  }

  return (
    <header className="sticky top-0 z-30 border-b border-border bg-surface/85 backdrop-blur-md">
      <div className="flex items-center gap-2 px-4 pt-[max(var(--app-top-inset),0.5rem)] pb-3">
        {back && (
          <button
            type="button"
            onClick={handleBack}
            aria-label="Go back"
            className="-ml-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-slate-600 hover:bg-slate-100 active:bg-slate-200"
          >
            <ChevronLeftIcon />
          </button>
        )}
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-lg font-semibold tracking-tight text-slate-900">
            {title}
          </h1>
          {subtitle && (
            <p className="truncate text-xs text-slate-500">{subtitle}</p>
          )}
        </div>
        {actions && <div className="flex items-center gap-1.5">{actions}</div>}
      </div>
    </header>
  )
}
