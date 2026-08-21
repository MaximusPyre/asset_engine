import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { cn } from '@/lib/cn'
import { useWallet } from '@/features/game/wallet'
import { ownedPremiumFixtureKinds } from '@/features/game/cosmetics'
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
 * onto the room map ready to drag into place. Premium pieces stay locked
 * until bought in the coin store.
 */
export function FixturePalette({ onAdd }: FixturePaletteProps) {
  const [category, setCategory] = useState<FixtureCategory>('furniture')
  const navigate = useNavigate()
  const ownedKinds = ownedPremiumFixtureKinds(useWallet().owned)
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
        {specs.map((spec) => {
          const locked = Boolean(spec.premium) && !ownedKinds.has(spec.kind)
          return (
            <button
              key={spec.kind}
              type="button"
              onClick={() => (locked ? navigate('/game/store') : onAdd(spec))}
              className={cn(
                'relative flex w-16 shrink-0 flex-col items-center gap-1 rounded-xl border p-2 shadow-sm transition active:scale-95',
                locked
                  ? 'border-dashed border-slate-300 bg-white/60'
                  : 'border-border bg-white',
              )}
            >
              <span
                className={cn('text-2xl leading-none', locked && 'opacity-40 grayscale')}
              >
                {spec.emoji}
              </span>
              <span className="w-full truncate text-center text-[10px] font-medium text-slate-600">
                {spec.label}
              </span>
              {locked && (
                <span className="absolute -right-1 -top-1 rounded-full bg-slate-900 px-1.5 py-0.5 text-[9px] font-bold text-white">
                  🔒
                </span>
              )}
            </button>
          )
        })}
      </div>
      <p className="px-1 text-[11px] text-amber-700">
        {category === 'special'
          ? 'Special pieces are coin-store exclusives — tap a locked one to shop.'
          : 'Tap to drop into the room, then drag it into place. Select it — drag the ↻ handle or use ↺/↻ to rotate, corner handle to resize.'}
      </p>
    </div>
  )
}
