import { Directory, Encoding, Filesystem } from '@capacitor/filesystem'
import { isNativePlatform } from '@/lib/platform'
import { db } from '@/db/database'
import { computeStreak } from '@/features/game/wallet'

/**
 * Homescreen widget data bridge. The native widgets (Java RemoteViews) can't
 * read IndexedDB, so the app periodically writes a tiny JSON summary into
 * the app's private files dir — Capacitor's Directory.Data IS
 * context.getFilesDir() on Android, which the widget providers read
 * directly. No server, no permissions, no IPC.
 */

const STATS_FILE = 'widget-stats.json'

export interface WidgetStats {
  pro: boolean
  items: number
  containers: number
  /** Estimated total value of owned items, pre-formatted for display. */
  value: string
  streak: number
  updatedAt: number
}

let timer: number | null = null

export async function publishWidgetStats(isPro: boolean): Promise<void> {
  if (!isNativePlatform()) return
  try {
    const [items, boxes] = await Promise.all([db.items.toArray(), db.boxes.toArray()])
    const total = items.reduce(
      (sum, it) =>
        it.status != null && it.status !== 'owned'
          ? sum
          : sum + (it.value ?? 0) * (it.quantity ?? 1),
      0,
    )
    let streak = 0
    try {
      streak = computeStreak().current
    } catch {
      /* wallet unreadable — show 0 */
    }

    const stats: WidgetStats = {
      pro: isPro,
      items: items.length,
      containers: boxes.length,
      value: `$${Math.round(total).toLocaleString('en-US')}`,
      streak,
      updatedAt: Date.now(),
    }
    await Filesystem.writeFile({
      path: STATS_FILE,
      data: JSON.stringify(stats),
      directory: Directory.Data,
      encoding: Encoding.UTF8,
    })
  } catch (err) {
    console.warn('[widgets] stats publish failed', err)
  }
}

/** Keep widget data fresh while the app is open (refresh every 2 min). */
export function startWidgetStatsPublisher(isPro: boolean): void {
  if (!isNativePlatform()) return
  void publishWidgetStats(isPro)
  if (timer != null) clearInterval(timer)
  timer = window.setInterval(() => void publishWidgetStats(isPro), 120_000)
}
