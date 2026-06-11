import { useNavigate } from 'react-router-dom'
import { Card } from '@/components/ui/Card'
import { ChevronRightIcon } from '@/components/ui/Icon'
import { useGame } from './useGame'

/**
 * Dashboard player progress card: level, XP bar, coins, badge count.
 * Tapping opens the achievements page.
 */
export function PlayerCard() {
  const game = useGame()
  const navigate = useNavigate()
  if (!game.ready) return null

  const pct = Math.round(game.level.progress * 100)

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
            <p className="truncate text-sm font-bold">{game.title}</p>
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
              {game.level.current.toLocaleString()} / {game.level.needed.toLocaleString()} XP
            </span>
            <span className="flex items-center gap-2">
              <span>🪙 {game.coins.toLocaleString()}</span>
              <span>
                🏅 {game.unlockedCount}/{game.achievements.length}
              </span>
            </span>
          </div>
        </div>
      </div>
    </Card>
  )
}
