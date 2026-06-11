import { db } from '@/db/database'
import { markActiveToday } from './wallet'

let installed = false

/**
 * Streak fuel: any real cataloguing write (create/update on the core tables)
 * marks today as an active day. Installed once from the always-mounted
 * achievement toaster.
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
}
