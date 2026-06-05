import { cn } from '@/lib/cn'

export function Spinner({ className }: { className?: string }) {
  return (
    <span
      role="status"
      aria-label="Loading"
      className={cn(
        'inline-block h-5 w-5 animate-spin rounded-full border-2 border-slate-300 border-t-brand-600',
        className,
      )}
    />
  )
}

export function PageLoader() {
  return (
    <div className="flex flex-1 items-center justify-center py-20">
      <Spinner className="h-7 w-7" />
    </div>
  )
}
