import { isSurfaceEnabled } from '@/features/product/surface'
import { appraiseDiamondCost } from '@/features/game/economy'
import { effectiveDiamondBalance } from '@/features/account/walletCloud'
import { appraiseItems, unpricedItems, appraiserMode } from '@/features/valuation/aiAppraise'
import { db } from '@/db/database'

const OPT_IN_KEY = 'manticore.pro.dailyReappraise'
const LAST_RUN_KEY = 'manticore.pro.dailyReappraise.lastDay'

function localDayKey(): string {
  const d = new Date()
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`
}

/** Opt-in Pro daily bulk reappraisal (off by default). */
export function isDailyReappraiseEnabled(): boolean {
  try {
    return localStorage.getItem(OPT_IN_KEY) === 'true'
  } catch {
    return false
  }
}

export function setDailyReappraiseEnabled(on: boolean): void {
  try {
    localStorage.setItem(OPT_IN_KEY, String(on))
  } catch {
    // ignore
  }
  window.dispatchEvent(new Event('manticore:daily-reappraise'))
}

/**
 * Once per local day while Pro + opted in: re-price unpriced items via batch
 * appraiser. Skips quietly if broke or surface disabled.
 */
export async function maybeRunDailyReappraise(isPro: boolean): Promise<void> {
  if (!isPro || !isSurfaceEnabled('autoReappraise') || !isDailyReappraiseEnabled()) return
  if (appraiserMode() !== 'manticore') return

  const day = localDayKey()
  try {
    if (localStorage.getItem(LAST_RUN_KEY) === day) return
  } catch {
    return
  }

  const items = await db.items.toArray()
  const pending = unpricedItems(items)
  if (pending.length === 0) {
    try {
      localStorage.setItem(LAST_RUN_KEY, day)
    } catch {
      // ignore
    }
    return
  }

  const cost = appraiseDiamondCost(pending.length, true)
  if (cost > 0 && effectiveDiamondBalance() < cost) return

  try {
    await appraiseItems(pending, () => {}, true)
    localStorage.setItem(LAST_RUN_KEY, day)
  } catch {
    // Quiet fail — user can run Appraiser manually.
  }
}
