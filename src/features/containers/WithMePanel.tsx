import { useLiveQuery } from 'dexie-react-hooks'
import { containersRepo } from '@/db/repositories'
import { Card } from '@/components/ui/Card'
import { cn } from '@/lib/cn'
import { CheckIcon } from '@/components/ui/Icon'
import { containerEmoji } from './containerTypes'
import { useCarrying } from './carrying'

/**
 * Tap-to-toggle list of mobile containers you're carrying right now.
 * Shown on the Containers tab so "what's on me?" is obvious before you leave.
 */
export function WithMePanel() {
  const mobile = useLiveQuery(() => containersRepo.listMobile(), [])
  const { carryingIds, toggleCarrying } = useCarrying()

  if (!mobile || mobile.length === 0) return null

  const count = mobile.filter((c) => carryingIds.has(c.id)).length

  return (
    <Card className="flex flex-col gap-3 border-brand-200 bg-gradient-to-br from-brand-50/80 to-white p-4">
      <div>
        <p className="text-sm font-semibold text-slate-900">
          With me now{count > 0 ? ` (${count})` : ''}
        </p>
        <p className="mt-0.5 text-xs text-slate-500">
          Tap what you're carrying before you leave. These are pre-selected when
          you tap &ldquo;I arrived&rdquo; or GPS detects a location.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {mobile.map((c) => {
          const on = carryingIds.has(c.id)
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => toggleCarrying(c.id)}
              className={cn(
                'flex items-center gap-2 rounded-full border-2 px-3 py-2 text-sm font-medium transition-colors',
                on
                  ? 'border-brand-500 bg-brand-500 text-white shadow-sm'
                  : 'border-border bg-white text-slate-700 active:bg-surface-muted',
              )}
            >
              <span className="text-base leading-none">{containerEmoji(c.containerType)}</span>
              <span className="max-w-[8rem] truncate">{c.label}</span>
              {on && <CheckIcon width={14} height={14} className="shrink-0" />}
            </button>
          )
        })}
      </div>
    </Card>
  )
}
