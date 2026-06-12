import { db } from '@/db/database'
import {
  activeBoost,
  addBonusCoins,
  emitLoot,
  markActiveToday,
} from './wallet'
import {
  COIN_RUSH_COINS_PER_ITEM,
  TREASURE_FEVER_CHANCE,
  TREASURE_FEVER_COINS,
} from './boosts'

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
    // Coins only — item creation is farmable, so it must never mint diamonds.
    if (activeBoost('treasure-fever') && Math.random() < TREASURE_FEVER_CHANCE) {
      addBonusCoins(TREASURE_FEVER_COINS)
      emitLoot(`💰 Treasure Fever +${TREASURE_FEVER_COINS} 🪙`)
    }
  })
}
