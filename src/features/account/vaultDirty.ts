const DIRTY_KEY = 'manticore.vault.dirty'

/** Local vault changed since last successful cloud upload. */
export function markVaultDirty(): void {
  try {
    localStorage.setItem(DIRTY_KEY, String(Date.now()))
    window.dispatchEvent(new Event('manticore:vault-dirty'))
  } catch {
    // ignore
  }
}

export function readVaultDirtyAt(): number {
  try {
    return Number(localStorage.getItem(DIRTY_KEY) ?? 0) || 0
  } catch {
    return 0
  }
}

export function clearVaultDirty(): void {
  try {
    localStorage.removeItem(DIRTY_KEY)
  } catch {
    // ignore
  }
}
