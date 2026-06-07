/**
 * Temporary admin unlock codes for pre-launch / handout access.
 *
 * Remove `PRO_ADMIN_CODES` (and related UI) once Google Play billing is live
 * and you no longer need manual unlocks.
 */
export const PRO_ADMIN_CODES = [
  'MANTICORE-PRO',
  'MAE-UNLOCK-2026',
  'BETA-MAE-PRO',
  'MANTICORE-BETA',
] as const

const ADMIN_CODE_KEY = 'manticore.pro.adminCode'

/** Normalize user input for comparison (trim, uppercase, spaces → hyphens). */
export function normalizeProCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, '-')
}

export function isValidProAdminCode(raw: string): boolean {
  const code = normalizeProCode(raw)
  if (!code) return false
  return PRO_ADMIN_CODES.some((c) => c === code)
}

export function getAdminCodeUnlock(): boolean {
  try {
    return localStorage.getItem(ADMIN_CODE_KEY) === 'true'
  } catch {
    return false
  }
}

export function setAdminCodeUnlock(on: boolean): void {
  try {
    localStorage.setItem(ADMIN_CODE_KEY, String(on))
  } catch {
    // ignore
  }
}
