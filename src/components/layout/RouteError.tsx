import { useRouteError } from 'react-router-dom'
import { Button } from '@/components/ui/Button'

/**
 * Friendly fallback shown when a route throws. Keeps users in a recoverable
 * state (reload / go home) instead of exposing a raw error overlay.
 */
export function RouteError() {
  const error = useRouteError()
  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : 'An unexpected error occurred.'

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-5 bg-canvas p-8 text-center">
      <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-red-50 text-3xl">
        ⚠️
      </div>
      <div className="flex flex-col gap-1">
        <h1 className="text-lg font-semibold text-slate-900">Something went wrong</h1>
        <p className="max-w-xs text-sm text-slate-500">
          The app hit an unexpected error. Your data is safe on this device — try
          reloading.
        </p>
      </div>
      <details className="max-w-xs text-left">
        <summary className="cursor-pointer text-xs text-slate-400">
          Technical details
        </summary>
        <pre className="mt-2 max-h-40 overflow-auto rounded-lg bg-surface-muted p-3 text-[11px] leading-relaxed break-words whitespace-pre-wrap text-slate-600">
          {message}
        </pre>
      </details>
      <div className="flex w-full max-w-xs flex-col gap-2">
        <Button block onClick={() => window.location.reload()}>
          Reload app
        </Button>
        <Button
          variant="secondary"
          block
          onClick={() => {
            window.location.hash = '#/buildings'
            window.location.reload()
          }}
        >
          Go to home
        </Button>
      </div>
    </div>
  )
}
