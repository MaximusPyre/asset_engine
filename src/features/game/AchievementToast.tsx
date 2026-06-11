import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useGame } from './useGame'

const TOAST_MS = 4500

/**
 * Global achievement celebration. Mounted once in AppShell — this is the
 * single component allowed to persist fresh unlocks (see useGame).
 */
export function AchievementToast() {
  const { recentUnlock, dismissUnlock } = useGame({ trackUnlocks: true })
  const navigate = useNavigate()

  useEffect(() => {
    if (!recentUnlock) return
    const timer = setTimeout(dismissUnlock, TOAST_MS)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recentUnlock?.id])

  if (!recentUnlock) return null

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-24 z-50 flex justify-center px-4">
      <button
        type="button"
        onClick={() => {
          dismissUnlock()
          navigate('/achievements')
        }}
        className="pointer-events-auto flex max-w-sm animate-toast-pop items-center gap-3 rounded-2xl border border-amber-300/60 bg-gradient-to-br from-amber-50 to-orange-50 px-4 py-3 shadow-xl"
      >
        <span className="text-3xl">{recentUnlock.emoji}</span>
        <span className="min-w-0 text-left">
          <span className="block text-[11px] font-bold uppercase tracking-wider text-amber-600">
            Achievement unlocked!
          </span>
          <span className="block truncate text-sm font-bold text-slate-800">
            {recentUnlock.title}
          </span>
          <span className="block text-xs font-semibold text-amber-700">
            +{recentUnlock.coins} 🪙
          </span>
        </span>
      </button>
    </div>
  )
}
