/**
 * Production product surface — archive flashy features without deleting code.
 * Flip a flag to true to re-enable an archived area in the UI.
 */
export const SURFACE = {
  world: false,
  universe: false,
  ebay: false,
  spinWheel: false,
  decorGacha: false,
  visitTours: false,
  gameStoreNav: false,
  playerCardFlashy: false,
  achievements: true,
  ai: true,
  pro: true,
  insuranceCard: false,
  autoReappraise: true,
  filesNav: false,
  vehiclesNav: false,
} as const

export type SurfaceFlag = keyof typeof SURFACE

export function isSurfaceEnabled(flag: SurfaceFlag): boolean {
  return SURFACE[flag] === true
}

/** Routes hidden from primary chrome when their surface flag is off. */
export const ARCHIVED_ROUTE_PREFIXES: { prefix: string; flag: SurfaceFlag }[] = [
  { prefix: '/world', flag: 'world' },
  { prefix: '/universe', flag: 'universe' },
  { prefix: '/tree', flag: 'world' },
  { prefix: '/game/spin', flag: 'spinWheel' },
  { prefix: '/game/store', flag: 'gameStoreNav' },
  { prefix: '/decor', flag: 'decorGacha' },
  { prefix: '/visit', flag: 'visitTours' },
  { prefix: '/files', flag: 'filesNav' },
  { prefix: '/vehicles', flag: 'vehiclesNav' },
]

export function isArchivedPath(pathname: string): boolean {
  const path = pathname.startsWith('#') ? pathname.slice(1) : pathname
  const normalized = path.startsWith('/') ? path : `/${path}`
  for (const { prefix, flag } of ARCHIVED_ROUTE_PREFIXES) {
    if (!isSurfaceEnabled(flag) && (normalized === prefix || normalized.startsWith(`${prefix}/`))) {
      return true
    }
  }
  // Building habitat / world walk
  if (!isSurfaceEnabled('world') && /\/buildings\/[^/]+\/world/.test(normalized)) {
    return true
  }
  if (!isSurfaceEnabled('world') && /\/rooms\/[^/]+\/walk/.test(normalized)) {
    return true
  }
  return false
}
