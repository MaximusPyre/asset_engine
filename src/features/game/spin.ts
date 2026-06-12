import { COSMETICS } from './cosmetics'
import { activateBoost, addBonusCoins, addSpins, getWallet, ownCosmetic } from './wallet'
import { boostDef } from './boosts'

/**
 * Lucky Spin prize wheel: weighted segments, picked *before* the wheel
 * animates so the animation can land exactly on the prize. Spins come from
 * the daily free spin, rewarded ads, coin/diamond purchases, and quests.
 *
 * SECURITY: the wheel NEVER pays diamonds. Spins are purchasable with coins,
 * and coins are farmable by junk data entry — a diamond segment here would
 * be an infinite money printer (diamonds buy real cloud AI requests).
 * Diamonds come only from rewarded ads, the Pro monthly grant, and IAP.
 */

export interface WheelSegment {
  id: string
  label: string
  emoji: string
  /** Wheel slice fill. */
  color: string
  weight: number
  kind: 'coins' | 'spin' | 'boost' | 'cosmetic'
  amount?: number
  boostKind?: 'coin-rush' | 'treasure-fever'
}

export const WHEEL_SEGMENTS: WheelSegment[] = [
  { id: 'c30', label: '30', emoji: '🪙', color: '#fbbf24', weight: 24, kind: 'coins', amount: 30 },
  { id: 'c50', label: '50', emoji: '🪙', color: '#38bdf8', weight: 15, kind: 'coins', amount: 50 },
  { id: 'c75', label: '75', emoji: '🪙', color: '#f59e0b', weight: 17, kind: 'coins', amount: 75 },
  { id: 'rush', label: 'Rush', emoji: '⚡', color: '#a78bfa', weight: 10, kind: 'boost', boostKind: 'coin-rush' },
  { id: 'c200', label: '200', emoji: '🪙', color: '#fb923c', weight: 8, kind: 'coins', amount: 200 },
  { id: 'again', label: '+1', emoji: '🎟️', color: '#0ea5e9', weight: 6, kind: 'spin', amount: 1 },
  { id: 'fever', label: 'Fever', emoji: '🔥', color: '#f472b6', weight: 9, kind: 'boost', boostKind: 'treasure-fever' },
  { id: 'mystery', label: '???', emoji: '🎁', color: '#34d399', weight: 4, kind: 'cosmetic' },
]

/** Weighted pick of the winning segment index. */
export function pickSegment(rand = Math.random()): number {
  const total = WHEEL_SEGMENTS.reduce((s, seg) => s + seg.weight, 0)
  let roll = rand * total
  for (let i = 0; i < WHEEL_SEGMENTS.length; i++) {
    roll -= WHEEL_SEGMENTS[i]!.weight
    if (roll <= 0) return i
  }
  return WHEEL_SEGMENTS.length - 1
}

/** Apply the prize and return the celebration message. */
export function applyPrize(segment: WheelSegment): string {
  switch (segment.kind) {
    case 'coins':
      addBonusCoins(segment.amount!)
      return `+${segment.amount} 🪙 coins!`
    case 'spin':
      addSpins(segment.amount!)
      return `🎟️ Bonus spin — go again!`
    case 'boost': {
      const def = boostDef(segment.boostKind!)
      activateBoost(def.kind, def.durationMin * 60_000)
      return `${def.emoji} ${def.name} activated — ${def.durationMin} min!`
    }
    case 'cosmetic': {
      // A random coin-priced cosmetic you don't own yet; coins if you own all.
      const wallet = getWallet()
      const pool = COSMETICS.filter(
        (c) => c.costCoins > 0 && c.costDiamonds === 0 && !wallet.owned.includes(c.id),
      )
      if (pool.length === 0) {
        addBonusCoins(150)
        return 'Collection complete — +150 🪙 instead!'
      }
      const won = pool[Math.floor(Math.random() * pool.length)]!
      ownCosmetic(won.id)
      return `🎁 Mystery prize: ${won.emoji} ${won.name}!`
    }
  }
}
