import { useNavigate } from 'react-router-dom'
import { TopBar } from '@/components/layout/TopBar'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { cn } from '@/lib/cn'
import { formatCurrency } from '@/lib/format'
import { ProfileAvatar } from '@/features/profile/ProfileAvatar'
import { useGame } from './useGame'
import type { AchievementState } from './useGame'
import { collectionStates, type CollectionState } from './collections'
import { claimSetReward, rerollQuests, spendDiamonds } from './wallet'
import { confirmDiamondSpend } from './diamondConfirm'

/**
 * The Progress hub: level + prestige, daily quests, streak, wealth tier,
 * collection sets, and the full badge wall.
 */
export function AchievementsPage() {
  const game = useGame()
  const navigate = useNavigate()

  const unlocked = game.achievements.filter((a) => a.unlocked)
  const locked = game.achievements.filter((a) => !a.unlocked)
  const collections = collectionStates(game.stats)

  return (
    <>
      <TopBar
        title="Progress"
        subtitle={`${game.unlockedCount} of ${game.achievements.length} badges earned`}
        back
      />
      <div className="flex flex-col gap-4 p-4 pb-8">
        {/* Profile + level summary */}
        <Card className="overflow-hidden bg-gradient-to-br from-violet-600 via-indigo-600 to-indigo-800 p-5 text-white shadow-md">
          <div className="flex flex-col items-center gap-2 text-center">
            <ProfileAvatar size="xl" editable />
            <p className="text-2xl font-extrabold">Level {game.level.level}</p>
            <p className="text-sm font-medium text-indigo-200">{game.title}</p>
          </div>

          <div className="mt-4 flex items-baseline justify-between">
            <p className="text-xs font-semibold uppercase tracking-wide text-indigo-100">
              Progress to level {game.level.level + 1}
            </p>
            <p className="text-sm font-semibold text-indigo-100">
              🪙 {game.coins.toLocaleString()} · 💎 {game.diamonds.toLocaleString()}
            </p>
          </div>
          <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-white/20">
            <div
              className="h-full rounded-full bg-gradient-to-r from-amber-300 to-amber-400 transition-all duration-700"
              style={{ width: `${Math.max(game.level.progress * 100, 3)}%` }}
            />
          </div>
          <p className="mt-1.5 text-[11px] font-medium text-indigo-100">
            {game.level.current.toLocaleString()} / {game.level.needed.toLocaleString()} XP ·{' '}
            {game.xp.toLocaleString()} XP total
          </p>

          {/* Prestige strip */}
          <div className="mt-3 rounded-xl bg-white/10 p-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold uppercase tracking-wider text-amber-300">
                {game.prestige.name ?? 'Prestige'}
              </p>
              <p className="text-[11px] text-indigo-100">
                next: {game.prestige.nextName}
              </p>
            </div>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/15">
              <div
                className="h-full rounded-full bg-amber-300"
                style={{ width: `${Math.max(game.prestige.progress * 100, 2)}%` }}
              />
            </div>
            <p className="mt-1 text-[11px] text-indigo-100">
              {game.stats.totalQuantity.toLocaleString()} items catalogued ·{' '}
              {(game.prestige.target - game.prestige.current).toLocaleString()} to go
            </p>
          </div>

          <Button
            size="sm"
            className="mt-3 w-full border border-white/20 bg-white/10 text-white hover:bg-white/20 active:bg-white/25"
            onClick={() => navigate('/game/store')}
          >
            🛒 Open the Coin Store
          </Button>
        </Card>

        {/* Streak */}
        <Card className="flex items-center gap-3.5 p-4">
          <span className="text-3xl">🔥</span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-slate-800">
              {game.streak.current > 0
                ? `${game.streak.current}-day streak`
                : 'No streak yet'}
            </p>
            <p className="text-xs text-slate-500">
              {game.streak.activeToday
                ? 'Today is locked in. Keep it rolling tomorrow!'
                : 'Catalogue anything today to keep your streak alive.'}{' '}
              Daily streak bonuses pay up to 50 🪙.
            </p>
          </div>
          <div className="text-right">
            <p className="text-lg font-extrabold text-slate-800">{game.streak.best}</p>
            <p className="text-[10px] font-medium uppercase tracking-wide text-slate-400">
              best
            </p>
          </div>
        </Card>

        {/* Daily quests */}
        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-sm font-bold text-slate-700">
              📜 Daily quests <span className="font-normal text-slate-400">— reset at midnight</span>
            </h2>
            <button
              type="button"
              disabled={game.diamonds < 1}
              onClick={() => {
                void (async () => {
                  if (!(await confirmDiamondSpend(1, 'Reroll today’s quest board'))) return
                  if (spendDiamonds(1)) rerollQuests()
                })()
              }}
              className={cn(
                'rounded-full border px-2.5 py-1 text-[11px] font-bold',
                game.diamonds >= 1
                  ? 'border-sky-300 bg-sky-50 text-sky-700 active:bg-sky-100'
                  : 'border-border bg-surface-muted text-slate-300',
              )}
            >
              🎲 Reroll · 1 💎
            </button>
          </div>
          {game.quests.map((q) => (
            <Card key={q.def.id} className="flex items-center gap-3 p-3.5">
              <span className="text-2xl">{q.def.emoji}</span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-slate-800">{q.def.title}</p>
                <div className="mt-1 flex items-center gap-2">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-muted">
                    <div
                      className={cn(
                        'h-full rounded-full transition-all duration-500',
                        q.done ? 'bg-emerald-500' : 'bg-brand-500',
                      )}
                      style={{
                        width: `${Math.max((q.current / q.def.amount) * 100, 3)}%`,
                      }}
                    />
                  </div>
                  <span className="text-[11px] font-medium text-slate-400">
                    {q.current}/{q.def.amount}
                  </span>
                </div>
              </div>
              {q.claimed ? (
                <span className="shrink-0 text-xs font-bold text-emerald-600">✓ Claimed</span>
              ) : q.done ? (
                <Button size="sm" onClick={() => game.claimQuest(q.def.id)}>
                  Claim {q.def.coins}🪙{q.def.diamonds > 0 ? ` +${q.def.diamonds}💎` : ''}
                </Button>
              ) : (
                <span className="shrink-0 text-xs font-semibold text-slate-400">
                  {q.def.coins}🪙{q.def.diamonds > 0 ? ` +${q.def.diamonds}💎` : ''}
                </span>
              )}
            </Card>
          ))}
        </section>

        {/* Wealth tier */}
        <Card className="flex items-center gap-3.5 p-4">
          <span className="text-3xl">{game.wealth.tier?.emoji ?? '🪙'}</span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-slate-800">
              {game.wealth.tier?.name ?? 'Unranked wealth'}
            </p>
            <p className="text-xs text-slate-500">
              {formatCurrency(game.stats.totalValue)} tracked
              {game.wealth.next &&
                ` · ${game.wealth.next.emoji} ${game.wealth.next.name} at ${formatCurrency(game.wealth.next.threshold)}`}
            </p>
            {game.wealth.next && (
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-muted">
                <div
                  className="h-full rounded-full bg-emerald-500 transition-all duration-500"
                  style={{ width: `${Math.max(game.wealth.progress * 100, 2)}%` }}
                />
              </div>
            )}
          </div>
        </Card>

        {/* Collection sets */}
        <section className="flex flex-col gap-2">
          <h2 className="px-1 text-sm font-bold text-slate-700">🗂️ Collection sets</h2>
          {collections.map((c) => (
            <CollectionCard
              key={c.set.id}
              state={c}
              claimed={game.wallet.claimedSets.includes(c.set.id)}
            />
          ))}
        </section>

        {/* Badges */}
        {unlocked.length > 0 && (
          <section className="flex flex-col gap-2">
            <h2 className="px-1 text-sm font-bold text-slate-700">🏅 Earned badges</h2>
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

function CollectionCard({
  state,
  claimed,
}: {
  state: CollectionState
  claimed: boolean
}) {
  const { set, collectedKeys, collected, total, complete } = state
  return (
    <Card className="flex flex-col gap-2 p-3.5">
      <div className="flex items-center gap-2.5">
        <span className="text-2xl">{set.emoji}</span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-slate-800">{set.name}</p>
          <p className="text-[11px] text-slate-500">{set.description}</p>
        </div>
        {complete && !claimed ? (
          <Button size="sm" onClick={() => claimSetReward(set.id, set.rewardCoins)}>
            Claim {set.rewardCoins}🪙
          </Button>
        ) : (
          <span
            className={cn(
              'shrink-0 text-xs font-bold',
              complete ? 'text-emerald-600' : 'text-slate-400',
            )}
          >
            {complete ? '✓ Complete' : `${collected}/${total}`}
          </span>
        )}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {set.entries.map((e) => {
          const has = collectedKeys.has(e.key)
          return (
            <span
              key={e.key}
              title={e.label}
              className={cn(
                'flex h-8 w-8 items-center justify-center rounded-lg border text-base',
                has
                  ? 'border-emerald-300 bg-emerald-50'
                  : 'border-border bg-surface-muted grayscale opacity-40',
              )}
            >
              {e.emoji}
            </span>
          )
        })}
      </div>
    </Card>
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
