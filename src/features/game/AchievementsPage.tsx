import { TopBar } from '@/components/layout/TopBar'
import { Card } from '@/components/ui/Card'
import { cn } from '@/lib/cn'
import { useGame } from './useGame'
import type { AchievementState } from './useGame'

/** Trophy room: level summary plus every badge, locked ones show progress. */
export function AchievementsPage() {
  const game = useGame()

  const unlocked = game.achievements.filter((a) => a.unlocked)
  const locked = game.achievements.filter((a) => !a.unlocked)

  return (
    <>
      <TopBar
        title="Achievements"
        subtitle={`${game.unlockedCount} of ${game.achievements.length} unlocked`}
        back
      />
      <div className="flex flex-col gap-4 p-4 pb-8">
        {/* Level summary */}
        <Card className="overflow-hidden bg-gradient-to-br from-violet-600 via-indigo-600 to-indigo-800 p-5 text-white shadow-md">
          <div className="flex items-baseline justify-between">
            <p className="text-2xl font-extrabold">Level {game.level.level}</p>
            <p className="text-sm font-semibold text-indigo-100">🪙 {game.coins.toLocaleString()}</p>
          </div>
          <p className="text-sm font-medium text-indigo-200">{game.title}</p>
          <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-white/20">
            <div
              className="h-full rounded-full bg-gradient-to-r from-amber-300 to-amber-400 transition-all duration-700"
              style={{ width: `${Math.max(game.level.progress * 100, 3)}%` }}
            />
          </div>
          <p className="mt-1.5 text-[11px] font-medium text-indigo-100">
            {game.level.current.toLocaleString()} / {game.level.needed.toLocaleString()} XP to
            level {game.level.level + 1} · {game.xp.toLocaleString()} XP total
          </p>
          <p className="mt-2 text-[11px] text-indigo-200">
            Everything you catalogue earns XP — items, containers, rooms,
            furniture, photos, values. Coins will be spendable in the tag store.
          </p>
        </Card>

        {unlocked.length > 0 && (
          <section className="flex flex-col gap-2">
            <h2 className="px-1 text-sm font-bold text-slate-700">Earned</h2>
            <div className="grid grid-cols-2 gap-2.5">
              {unlocked.map((a) => (
                <BadgeCard key={a.def.id} achievement={a} />
              ))}
            </div>
          </section>
        )}

        <section className="flex flex-col gap-2">
          <h2 className="px-1 text-sm font-bold text-slate-700">
            {unlocked.length > 0 ? 'Still locked' : 'Badges to earn'}
          </h2>
          <div className="grid grid-cols-2 gap-2.5">
            {locked.map((a) => (
              <BadgeCard key={a.def.id} achievement={a} />
            ))}
          </div>
        </section>
      </div>
    </>
  )
}

function BadgeCard({ achievement }: { achievement: AchievementState }) {
  const { def, unlocked, unlockedAt, current, target } = achievement
  const pct = target === 0 ? 0 : Math.round((current / target) * 100)

  return (
    <Card
      className={cn(
        'flex flex-col gap-1.5 p-3.5',
        unlocked
          ? 'border-amber-300/70 bg-gradient-to-br from-amber-50 to-orange-50'
          : 'opacity-90',
      )}
    >
      <span className={cn('text-3xl', !unlocked && 'grayscale opacity-50')}>
        {def.emoji}
      </span>
      <p className="text-sm font-bold leading-tight text-slate-800">{def.title}</p>
      <p className="text-[11px] leading-snug text-slate-500">{def.description}</p>
      {unlocked ? (
        <p className="mt-auto text-[11px] font-semibold text-amber-700">
          +{def.coins} 🪙
          {unlockedAt &&
            ` · ${new Date(unlockedAt).toLocaleDateString(undefined, {
              month: 'short',
              day: 'numeric',
            })}`}
        </p>
      ) : (
        <div className="mt-auto flex flex-col gap-1">
          <div className="h-1.5 overflow-hidden rounded-full bg-surface-muted">
            <div
              className="h-full rounded-full bg-slate-400 transition-all duration-500"
              style={{ width: `${Math.max(pct, 2)}%` }}
            />
          </div>
          <p className="text-[10px] font-medium text-slate-400">
            {current.toLocaleString()} / {target.toLocaleString()}
          </p>
        </div>
      )}
    </Card>
  )
}
