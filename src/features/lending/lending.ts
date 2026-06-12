import { LocalNotifications } from '@capacitor/local-notifications'
import { itemsRepo } from '@/db/repositories'
import { isNativePlatform } from '@/lib/platform'
import type { Item } from '@/types'

/**
 * Lending Ledger (Pro): mark items as lent out, get a reminder when they're
 * due back, and see everything that's out of the house in one list.
 */

/** Stable notification id derived from the item id (avoids collisions well
 * enough for a personal inventory). */
function notificationId(itemId: string): number {
  let h = 0
  for (let i = 0; i < itemId.length; i++) {
    h = (h * 31 + itemId.charCodeAt(i)) | 0
  }
  return Math.abs(h % 2_000_000) + 10_000 // keep clear of geofence ids
}

export async function lendItem(
  item: Item,
  lentTo: string,
  dueAt?: number,
): Promise<void> {
  await itemsRepo.update(item.id, {
    lentTo: lentTo.trim(),
    lentAt: new Date().toISOString(),
    lentDueAt: dueAt ? new Date(dueAt).toISOString() : undefined,
  })

  if (dueAt && isNativePlatform()) {
    try {
      await LocalNotifications.requestPermissions()
      // Remind at 9am on the due date (or the exact time if already past 9am).
      const at = new Date(dueAt)
      at.setHours(9, 0, 0, 0)
      const when = at.getTime() > Date.now() ? at : new Date(Date.now() + 60_000)
      await LocalNotifications.schedule({
        notifications: [
          {
            id: notificationId(item.id),
            title: '📤 Lent item due back',
            body: `"${item.name}" is due back from ${lentTo.trim()} today.`,
            schedule: { at: when },
            extra: { itemId: item.id },
          },
        ],
      })
    } catch (err) {
      console.warn('[lending] reminder scheduling failed', err)
    }
  }
}

export async function returnItem(item: Item): Promise<void> {
  await itemsRepo.update(item.id, {
    lentTo: undefined,
    lentAt: undefined,
    lentDueAt: undefined,
  })
  if (isNativePlatform()) {
    try {
      await LocalNotifications.cancel({
        notifications: [{ id: notificationId(item.id) }],
      })
    } catch {
      // best-effort
    }
  }
}

export function isOverdue(item: Item): boolean {
  return item.lentDueAt != null && Date.parse(item.lentDueAt) < Date.now()
}
