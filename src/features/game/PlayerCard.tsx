import { useNavigate } from 'react-router-dom'
import { Card } from '@/components/ui/Card'
import { ChevronRightIcon } from '@/components/ui/Icon'
import { useGame } from './useGame'
import { cosmetic } from './cosmetics'
import { boostDef, boostTimeLeft } from './boosts'
import { activeBoosts, freeSpinAvailable } from './wallet'

/**
 * Dashboard player progress card: level, prestige, XP bar, streak, wallet,
 * and today's quest count. Tapping opens the Progress page; the cart button
 * jumps straight to the coin store.
 */
export function PlayerCard() {
  const game = useGame()
  const navigate = useNavigate()
  if (!game.ready) return null

  const pct = Math.round(game.level.progress * 100)
  const badge = game.wallet.equipped.badge
    ? cosmetic(game.wallet.equipped.badge)
    : null
  const questsDone = game.quests.filter((q) => q.done).length
  const questsClaimable = game.quests.filter((q) => q.done && !q.claimed).length
  const boosts = activeBoosts(game.wallet)
  const spinReady = freeSpinAvailable(game.wallet) || game.wallet.spins > 0

  return (
    <Card
      role="button"
      tabIndex={0}
      onClick={() => navigate('/achievements')}
      className="cursor-pointer overflow-hidden bg-gradient-to-br from-violet-600 via-indigo-600 to-indigo-800 p-4 text-white shadow-md transition active:scale-[0.99]"
    >
      <div className="flex items-center gap-3.5">
        <div className="relative flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-white/15 ring-2 ring-white/40">
          <span className="text-[10px] font-semibold uppercase tracking-wide text-indigo-100">
            LVL
          </span>
          <span className="absolute inset-0 flex items-center justify-center pt-3 text-xl font-extrabold">
            {game.level.level}
          </span>
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <p className="truncate text-sm font-bold">
              {badge && <span className="mr-1">{badge.emoji}</span>}
              {game.prestige.name ?? game.title}
            </p>
            <ChevronRightIcon width={16} height={16} className="shrink-0 text-indigo-200" />
          </div>
          <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-white/20">
            <div
              className="h-full rounded-full bg-gradient-to-r from-amber-300 to-amber-400 transition-all duration-700"
              style={{ width: `${Math.max(pct, 3)}%` }}
            />
          </div>
          <div className="mt-1 flex items-center justify-between text-[11px] font-medium text-indigo-100">
            <span>
              {game.streak.current > 0 && (
                <span className={game.streak.activeToday ? '' : 'opacity-60'}>
                  🔥 {game.streak.current}d{' '}
                </span>
              )}
              🪙 {game.coins.toLocaleString()} · 💎 {game.diamonds.toLocaleString()}
            </span>
            <span>
              {questsClaimable > 0 ? (
                <span className="rounded-full bg-amber-400/90 px-1.5 py-0.5 font-bold text-amber-950">
                  🎁 {questsClaimable} to claim
                </span>
              ) : (
                <span>
                  📜 {questsDone}/{game.quests.length} quests
                </span>
              )}
            </span>
          </div>
        </div>
      </div>

      {(boosts.length > 0 || spinReady) && (
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          {boosts.map((b) => {
            const def = boostDef(b.kind)
            return (
              <span
                key={b.kind}
                className="rounded-full bg-emerald-400/20 px-2 py-0.5 text-[10px] font-bold text-emerald-200 ring-1 ring-emerald-300/40"
              >
                ⚡ {def.name} · {boostTimeLeft(b.until)}
              </span>
            )
          })}
          {spinReady && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                navigate('/game/spin')
              }}
              className="rounded-full bg-amber-400/90 px-2 py-0.5 text-[10px] font-extrabold text-amber-950 ring-1 ring-amber-200/60"
            >
              🎡 Spin ready!
            </button>
          )}
        </div>
      )}
    </Card>
  )
}
