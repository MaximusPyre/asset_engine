import { db } from '@/db/database'
import {
  activeBoost,
  addBonusCoins,
  addDiamonds,
  emitLoot,
  markActiveToday,
} from './wallet'
import { COIN_RUSH_COINS_PER_ITEM, TREASURE_FEVER_CHANCE } from './boosts'

let installed = false

/**
 * Streak fuel: any real cataloguing write (create/update on the core tables)
 * marks today as an active day. Item creation additionally pays out any
 * running boosts (Coin Rush / Treasure Fever) with a loot popup. Installed
 * once from the always-mounted achievement toaster.
 */
export function installActivityTracking() {
  if (installed) return
  installed = true
  const mark = () => {
    markActiveToday()
  }
  for (const table of [db.items, db.boxes, db.fixtures, db.tags, db.rooms, db.buildings]) {
    table.hook('creating', mark)
    table.hook('updating', mark)
  }

  // Boost payouts fire on *new items* only — the core loop is cataloguing.
  db.items.hook('creating', () => {
    if (activeBoost('coin-rush')) {
      addBonusCoins(COIN_RUSH_COINS_PER_ITEM)
      emitLoot(`⚡ Coin Rush +${COIN_RUSH_COINS_PER_ITEM} 🪙`)
    }
    if (activeBoost('treasure-fever') && Math.random() < TREASURE_FEVER_CHANCE) {
      addDiamonds(1)
      emitLoot('💎 Treasure Fever — diamond drop!')
    }
  })
}
