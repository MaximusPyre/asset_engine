import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { usePro } from '@/features/pro/ProContext'
import { PRO_MONTHLY_DIAMONDS } from '@/features/pro/config'
import { useGame } from './useGame'
import { applyTheme } from './cosmetics'
import { grantLevelCoins, grantMonthlyDiamonds, useWallet } from './wallet'
import { installActivityTracking } from './activity'
import { installProvenanceTracking } from '@/features/items/provenance'

const TOAST_MS = 4500

/**
 * Global achievement celebration + the game's economy daemon. Mounted once in
 * AppShell — this is the single component allowed to persist fresh unlocks,
 * pay level-up/monthly diamonds, track streak activity, and apply the
 * equipped theme.
 */
export function AchievementToast() {
  const { recentUnlock, dismissUnlock, ready, level } = useGame({ trackUnlocks: true })
  const { isPro } = usePro()
  const wallet = useWallet()
  const navigate = useNavigate()

  // Streak fuel: watch all cataloguing writes.
  useEffect(() => {
    installActivityTracking()
    installProvenanceTracking()
  }, [])

  // Live theme: applies on boot and the instant a theme is equipped.
  useEffect(() => {
    applyTheme(wallet.equipped.theme)
  }, [wallet.equipped.theme])

  // Level-ups pay COINS (levels are grindable via data entry — never
  // diamonds); the Pro monthly diamond allowance is the only grant here.
  useEffect(() => {
    if (!ready) return
    grantLevelCoins(level.level)
    if (isPro) grantMonthlyDiamonds(PRO_MONTHLY_DIAMONDS)
  }, [ready, level.level, isPro])

  useEffect(() => {
    if (!recentUnlock) return
    const timer = setTimeout(dismissUnlock, TOAST_MS)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recentUnlock?.id])

  if (!recentUnlock) return <LootToasts />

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

const LOOT_MS = 2200

/**
 * Tiny "+5 🪙" popups fired via the `mae-loot` event (boost payouts, streak
 * bonuses, wheel prizes). Stacks up to three, auto-dismisses.
 */
function LootToasts() {
  const [queue, setQueue] = useState<{ id: number; message: string }[]>([])

  useEffect(() => {
    let nextId = 1
    const onLoot = (e: Event) => {
      const message = String((e as CustomEvent).detail ?? '')
      if (!message) return
      const id = nextId++
      setQueue((q) => [...q.slice(-2), { id, message }])
      setTimeout(() => {
        setQueue((q) => q.filter((t) => t.id !== id))
      }, LOOT_MS)
    }
    window.addEventListener('mae-loot', onLoot)
    return () => window.removeEventListener('mae-loot', onLoot)
  }, [])

  if (queue.length === 0) return null

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-24 z-50 flex flex-col items-center gap-1.5 px-4">
      {queue.map((t) => (
        <div
          key={t.id}
          className="animate-toast-pop rounded-full border border-emerald-300/60 bg-gradient-to-r from-emerald-50 to-teal-50 px-4 py-1.5 text-sm font-bold text-emerald-800 shadow-lg"
        >
          {t.message}
        </div>
      ))}
    </div>
  )
}
