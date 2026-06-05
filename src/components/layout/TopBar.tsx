import type { ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { ChevronLeftIcon } from '@/components/ui/Icon'

interface TopBarProps {
  title: string
  subtitle?: string
  /** Show a back chevron; defaults to navigating to the previous route. */
  back?: boolean | (() => void)
  /** Right-aligned actions (buttons, icons). */
  actions?: ReactNode
}

export function TopBar({ title, subtitle, back, actions }: TopBarProps) {
  const navigate = useNavigate()

  const handleBack = () => {
    if (typeof back === 'function') back()
    else navigate(-1)
  }

  return (
    <header className="sticky top-0 z-30 border-b border-border bg-surface/85 backdrop-blur-md">
      <div className="flex items-center gap-2 px-4 pt-[max(env(safe-area-inset-top),0.5rem)] pb-3">
        {back && (
          <button
            type="button"
            onClick={handleBack}
            aria-label="Go back"
            className="-ml-2 flex h-10 w-10 items-center justify-center rounded-full text-slate-600 hover:bg-slate-100 active:bg-slate-200"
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
