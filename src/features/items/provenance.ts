import { db } from '@/db/database'
import { itemsRepo } from '@/db/repositories'
import type { Item, ItemEvent, ItemStatus } from '@/types'

/**
 * Provenance: the append-only lifecycle ledger behind every item. This is
 * the product's real value — a historical record of everything you've
 * owned: when you got it, what you paid, where it lived, who borrowed it,
 * what you sold it for. Insurance gold.
 *
 * Events are stored on the item (`history`) so they back up, restore, and
 * export with zero extra plumbing. Hooks log container moves automatically.
 */

export function withEvent(
  history: ItemEvent[] | undefined,
  type: ItemEvent['type'],
  note?: string,
): ItemEvent[] {
  return [...(history ?? []), { at: new Date().toISOString(), type, note }].slice(-200)
}

/** Append an event to an item by id. */
export async function logEvent(itemId: string, type: ItemEvent['type'], note?: string) {
  const item = await db.items.get(itemId)
  if (!item) return
  await itemsRepo.update(itemId, { history: withEvent(item.history, type, note) })
}

const STATUS_EVENT: Record<Exclude<ItemStatus, 'owned'>, ItemEvent['type']> = {
  sold: 'sold',
  lost: 'lost',
  stolen: 'stolen',
  donated: 'donated',
  consumed: 'consumed',
}

/**
 * Move an item to a non-owned lifecycle state (or back to 'owned'). Sold
 * items record price/fees so net-gain analytics work. The item is never
 * deleted — the ledger lives forever.
 */
export async function markItemStatus(
  item: Item,
  status: ItemStatus,
  sale?: { soldPrice?: number; soldFees?: number; soldAt?: string },
): Promise<void> {
  if (status === 'owned') {
    await itemsRepo.update(item.id, {
      status: undefined,
      soldAt: undefined,
      soldPrice: undefined,
      soldFees: undefined,
      history: withEvent(item.history, 'restored', 'Marked owned again'),
    })
    return
  }

  const note =
    status === 'sold' && sale?.soldPrice != null
      ? `Sold for ${sale.soldPrice}${sale.soldFees ? ` (fees ${sale.soldFees})` : ''}`
      : undefined

  await itemsRepo.update(item.id, {
    status,
    soldAt: status === 'sold' ? (sale?.soldAt ?? new Date().toISOString().slice(0, 10)) : undefined,
    soldPrice: status === 'sold' ? sale?.soldPrice : undefined,
    soldFees: status === 'sold' ? sale?.soldFees : undefined,
    history: withEvent(item.history, STATUS_EVENT[status], note),
  })
}

/** True when the item still counts toward net worth. */
export function isOwned(item: Item): boolean {
  return item.status == null || item.status === 'owned'
}

/** Realized net gain for a sold item: (price - fees - cost basis) × qty. */
export function netGain(item: Item): number | null {
  if (item.status !== 'sold' || item.soldPrice == null) return null
  const perUnit = item.soldPrice - (item.soldFees ?? 0) - (item.purchaseCost ?? 0)
  return perUnit * (item.quantity ?? 1)
}

export const STATUS_BADGE: Record<Exclude<ItemStatus, 'owned'>, string> = {
  sold: '💰 sold',
  lost: '❓ lost',
  stolen: '🚨 stolen',
  donated: '🎁 donated',
  consumed: '🍽️ consumed',
}

/** True when the item can still be eaten (food with servings left). */
export function isEdible(item: Item): boolean {
  return item.itemKind === 'food' && isOwned(item) && (item.quantity ?? 0) > 0
}

let installed = false

/**
 * Automatic ledger entries. Installed once at app start (alongside activity
 * tracking):
 * - creating → "acquired"
 * - boxId change → "moved to <container>"
 * - lentTo set/cleared → "lent" / "returned" (covers every lending path)
 */
export function installProvenanceTracking() {
  if (installed) return
  installed = true

  db.items.hook('creating', (_pk, obj) => {
    // Restored backups arrive through this hook too — never clobber an
    // existing ledger.
    if (obj.history?.length) return
    obj.history = withEvent(undefined, 'acquired', obj.purchaseDate ? `Purchased ${obj.purchaseDate}` : undefined)
  })

  db.items.hook('updating', (mods, _pk, obj) => {
    const m = mods as Partial<Item>
    const extra: ItemEvent[] = []

    if ('boxId' in m && m.boxId && m.boxId !== obj.boxId) {
      extra.push({ at: new Date().toISOString(), type: 'moved', ref: m.boxId })
    }
    // Placed loose in a room (taken out of its container).
    if ('roomId' in m && m.roomId && m.roomId !== obj.roomId) {
      extra.push({
        at: new Date().toISOString(),
        type: 'moved',
        ref: m.roomId,
        note: 'Placed out in the room',
      })
    }
    // 'in' check matters: clearing lentTo arrives as { lentTo: undefined }.
    if ('lentTo' in m && m.lentTo !== obj.lentTo) {
      if (m.lentTo) {
        extra.push({ at: new Date().toISOString(), type: 'lent', note: `Lent to ${m.lentTo}` })
      } else if (obj.lentTo) {
        const lateNote =
          obj.lentDueAt && Date.parse(obj.lentDueAt) < Date.now()
            ? ` (returned LATE — was due ${obj.lentDueAt.slice(0, 10)})`
            : ''
        extra.push({
          at: new Date().toISOString(),
          type: 'returned',
          note: `Returned by ${obj.lentTo}${lateNote}`,
        })
      }
    }

    if (extra.length === 0) return undefined
    const base = (m.history ?? obj.history ?? []) as ItemEvent[]
    return { history: [...base, ...extra].slice(-200) }
  })
}
