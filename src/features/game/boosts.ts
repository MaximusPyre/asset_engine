import type { BoostKind } from './wallet'

/**
 * Time-limited gameplay boosts — the coin/diamond sinks that feed back into
 * the core loop. Both boosts pay COINS only: item creation is free and
 * scriptable (add/delete loops), so a boost that dropped diamonds on item
 * creation would be an infinite faucet for currency that buys real cloud AI.
 */

export interface BoostDef {
  kind: BoostKind
  name: string
  emoji: string
  description: string
  durationMin: number
  costCoins: number
  costDiamonds: number
}

export const COIN_RUSH_COINS_PER_ITEM = 5
export const TREASURE_FEVER_CHANCE = 0.15
export const TREASURE_FEVER_COINS = 25

export const BOOSTS: BoostDef[] = [
  {
    kind: 'coin-rush',
    name: 'Coin Rush',
    emoji: '🪙',
    description: `Every item you catalogue drops +${COIN_RUSH_COINS_PER_ITEM} bonus coins.`,
    durationMin: 60,
    costCoins: 0,
    costDiamonds: 2,
  },
  {
    kind: 'treasure-fever',
    name: 'Treasure Fever',
    emoji: '💰',
    description: `Each new item has a ${Math.round(TREASURE_FEVER_CHANCE * 100)}% chance to drop a +${TREASURE_FEVER_COINS} 🪙 treasure.`,
    durationMin: 30,
    costCoins: 250,
    costDiamonds: 0,
  },
]

export function boostDef(kind: BoostKind): BoostDef {
  return BOOSTS.find((b) => b.kind === kind)!
}

/** "12m left" style countdown. */
export function boostTimeLeft(until: number): string {
  const ms = until - Date.now()
  if (ms <= 0) return 'expired'
  const min = Math.ceil(ms / 60_000)
  if (min < 60) return `${min}m left`
  return `${Math.floor(min / 60)}h ${min % 60}m left`
}
