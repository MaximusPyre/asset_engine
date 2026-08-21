const SESSION_KEY = 'manticore.account.session'
const LOCAL_SYNC_VERSION_KEY = 'manticore.sync.localVersion'
const LOCAL_SYNC_AT_KEY = 'manticore.sync.localAt'

export interface AccountUser {
  id: string
  email: string
  name: string | null
  picture: string | null
}

export interface ServerWallet {
  diamonds: number
  spentDiamonds: number
  lastMonthlyGrant: string
  updatedAt: number
}

export interface SyncMeta {
  version: number
  sizeBytes: number
  updatedAt: number
  deviceLabel: string | null
}

export interface AccountSession {
  token: string
  user: AccountUser
  wallet: ServerWallet
  sync: SyncMeta
}

export function readSession(): AccountSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY)
    if (!raw) return null
    return JSON.parse(raw) as AccountSession
  } catch {
    return null
  }
}

export function writeSession(session: AccountSession | null): void {
  try {
    if (!session) localStorage.removeItem(SESSION_KEY)
    else localStorage.setItem(SESSION_KEY, JSON.stringify(session))
  } catch {
    // ignore
  }
}

export function readLocalSyncVersion(): number {
  try {
    return Number(localStorage.getItem(LOCAL_SYNC_VERSION_KEY) ?? 0) || 0
  } catch {
    return 0
  }
}

export function writeLocalSyncVersion(version: number, updatedAt: number): void {
  try {
    localStorage.setItem(LOCAL_SYNC_VERSION_KEY, String(version))
    localStorage.setItem(LOCAL_SYNC_AT_KEY, String(updatedAt))
  } catch {
    // ignore
  }
}

export function readLocalSyncAt(): number {
  try {
    return Number(localStorage.getItem(LOCAL_SYNC_AT_KEY) ?? 0) || 0
  } catch {
    return 0
  }
}
