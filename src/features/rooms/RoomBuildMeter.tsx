import { cn } from '@/lib/cn'

interface RoomBuildMeterProps {
  fixtureCount: number
  placedCount: number
  totalContainers: number
}

const FURNISH_TARGET = 3

interface Rank {
  emoji: string
  label: string
  bar: string
}

function rankFor(progress: number): Rank {
  if (progress >= 0.999)
    return { emoji: '🏆', label: 'Fully mapped', bar: 'from-emerald-400 to-emerald-600' }
  if (progress >= 0.6)
    return { emoji: '📦', label: 'Taking shape', bar: 'from-sky-400 to-indigo-500' }
  if (progress >= 0.3)
    return { emoji: '🪑', label: 'Furnishing', bar: 'from-amber-400 to-orange-500' }
  return { emoji: '📐', label: 'Blueprint', bar: 'from-slate-300 to-slate-400' }
}

/**
 * Gamified room completeness: furnish the map with fixtures and place every
 * container to reach "Fully mapped".
 */
export function RoomBuildMeter({
  fixtureCount,
  placedCount,
  totalContainers,
}: RoomBuildMeterProps) {
  const furnishScore = Math.min(fixtureCount / FURNISH_TARGET, 1)
  const placeScore = totalContainers === 0 ? 0 : placedCount / totalContainers
  const progress = Math.min(0.15 + 0.45 * furnishScore + 0.4 * placeScore, 1)
  const rank = rankFor(progress)

  const hints: string[] = []
  if (fixtureCount < FURNISH_TARGET) {
    const left = FURNISH_TARGET - fixtureCount
    hints.push(`add ${left} furnishing${left === 1 ? '' : 's'}`)
  }
  if (totalContainers > 0 && placedCount < totalContainers) {
    const left = totalContainers - placedCount
    hints.push(`place ${left} container${left === 1 ? '' : 's'}`)
  }

  return (
    <div className="flex flex-col gap-1.5 rounded-2xl border border-border bg-surface p-3.5 shadow-sm">
      <div className="flex items-center justify-between">
        <span className="text-sm font-semibold text-slate-800">
          {rank.emoji} {rank.label}
        </span>
        <span className="text-xs font-medium text-slate-400">
          {Math.round(progress * 100)}%
        </span>
      </div>
      <div className="h-2.5 overflow-hidden rounded-full bg-surface-muted">
        <div
          className={cn('h-full rounded-full bg-gradient-to-r transition-all duration-500', rank.bar)}
          style={{ width: `${Math.max(progress * 100, 4)}%` }}
        />
      </div>
      {hints.length > 0 ? (
        <p className="text-xs text-slate-500">
          Next: {hints.join(' · ')}
        </p>
      ) : (
        <p className="text-xs text-emerald-600">
          This room reads like the real thing. Finding stuff here will be easy.
        </p>
      )}
    </div>
  )
}
