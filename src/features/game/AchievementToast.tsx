import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { usePro } from '@/features/pro/ProContext'
import { PRO_MONTHLY_DIAMONDS } from '@/features/pro/config'
import { isSurfaceEnabled } from '@/features/product/surface'
import { useGame } from './useGame'
import { applyTheme } from './cosmetics'
import { grantLevelCoins, useWallet } from './wallet'
import { grantMonthlyDiamondsSecure } from '@/features/account/walletCloud'
import { installActivityTracking } from './activity'
import { installProvenanceTracking } from '@/features/items/provenance'

const TOAST_MS = 3200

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
  const showAchievements = isSurfaceEnabled('achievements')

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
    if (isPro) void grantMonthlyDiamondsSecure(PRO_MONTHLY_DIAMONDS)
  }, [ready, level.level, isPro])

  useEffect(() => {
    if (!recentUnlock || !showAchievements) return
    const timer = setTimeout(dismissUnlock, TOAST_MS)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recentUnlock?.id, showAchievements])

  if (!showAchievements || !recentUnlock) return <LootToasts />

  // Quiet, compact toast — Settings is the home for the full list.
  return (
    <div className="pointer-events-none fixed inset-x-0 top-[max(env(safe-area-inset-top),0.5rem)] z-50 flex justify-center px-4">
      <button
        type="button"
        onClick={() => {
          dismissUnlock()
          navigate('/settings')
        }}
        className="pointer-events-auto flex max-w-xs animate-toast-pop items-center gap-2 rounded-xl border border-slate-200 bg-white/95 py-1.5 pl-2.5 pr-3 shadow-md"
      >
        <span className="text-base">{recentUnlock.emoji}</span>
        <span className="min-w-0 text-left">
          <span className="block truncate text-xs font-semibold text-slate-800">
            {recentUnlock.title}
          </span>
          <span className="block text-[10px] text-slate-500">+{recentUnlock.coins} 🪙</span>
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
      // Lean surface: hide spin/gacha flash.
      if (
        !isSurfaceEnabled('spinWheel') &&
        !isSurfaceEnabled('decorGacha') &&
        (message.includes('🎡') || /spin|gacha/i.test(message))
      ) {
        return
      }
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
    <div className="pointer-events-none fixed inset-x-0 top-[max(env(safe-area-inset-top),0.5rem)] z-50 flex flex-col items-center gap-1 px-4">
      {queue.map((t) => (
        <div
          key={t.id}
          className="animate-toast-pop rounded-full border border-emerald-200 bg-white px-3.5 py-1 text-xs font-semibold text-emerald-800 shadow-sm"
        >
          {t.message}
        </div>
      ))}
    </div>
  )
}
