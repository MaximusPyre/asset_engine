import { useState } from 'react'
import { cn } from '@/lib/cn'
import {
  FIXTURE_CATALOG,
  FIXTURE_CATEGORIES,
  type FixtureCategory,
  type FixtureSpec,
} from './fixtureCatalog'

interface FixturePaletteProps {
  onAdd: (spec: FixtureSpec) => void
}

/**
 * The build tray: pick a category, tap a piece of furniture, and it drops
 * onto the room map ready to drag into place.
 */
export function FixturePalette({ onAdd }: FixturePaletteProps) {
  const [category, setCategory] = useState<FixtureCategory>('furniture')
  const specs = FIXTURE_CATALOG.filter((s) => s.category === category)

  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-amber-200 bg-amber-50/60 p-3">
      <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5">
        {FIXTURE_CATEGORIES.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => setCategory(c.id)}
            className={cn(
              'shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors',
              category === c.id
                ? 'bg-slate-900 text-white'
                : 'bg-white text-slate-600 border border-border',
            )}
          >
            {c.label}
          </button>
        ))}
      </div>
      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        {specs.map((spec) => (
          <button
            key={spec.kind}
            type="button"
            onClick={() => onAdd(spec)}
            className="flex w-16 shrink-0 flex-col items-center gap-1 rounded-xl border border-border bg-white p-2 shadow-sm transition active:scale-95"
          >
            <span className="text-2xl leading-none">{spec.emoji}</span>
            <span className="w-full truncate text-center text-[10px] font-medium text-slate-600">
              {spec.label}
            </span>
          </button>
        ))}
      </div>
      <p className="px-1 text-[11px] text-amber-700">
        Tap to drop into the room, then drag it into place. Select it to
        rotate, resize, or rename.
      </p>
    </div>
  )
}
