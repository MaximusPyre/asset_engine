import {
  diamondBalance,
  getWallet,
  spendDiamonds,
  syncWalletFromCloud,
  addDiamonds,
} from '@/features/game/wallet'
import { readSession, writeSession, type AccountSession, type ServerWallet } from './session'
import { grantServerDiamonds, spendServerDiamonds, fetchMe } from './cloudApi'

/** Mirror server 💎 balance into the local wallet journal. */
export function applyServerWallet(server: ServerWallet): void {
  syncWalletFromCloud(server)
}

export function isSignedIn(): boolean {
  return readSession() != null
}

export async function refreshAccountSession(): Promise<AccountSession | null> {
  const current = readSession()
  if (!current) return null
  try {
    const fresh = await fetchMe(current.token)
    const merged = { ...fresh, token: current.token }
    writeSession(merged)
    applyServerWallet(merged.wallet)
    return merged
  } catch (err) {
    const msg = err instanceof Error ? err.message : ''
    if (msg === 'unauthorized' || msg === 'Session expired') {
      writeSession(null)
    }
    return null
  }
}

/** Spend diamonds — server ledger when signed in, local journal otherwise. */
export async function spendDiamondsSecure(amount: number): Promise<boolean> {
  if (amount <= 0) return false
  const session = readSession()
  if (!session) return spendDiamonds(amount)
  try {
    const wallet = await spendServerDiamonds(amount, session.token)
    applyServerWallet(wallet)
    writeSession({ ...session, wallet })
    return true
  } catch (err) {
    if (err instanceof Error && err.message === 'insufficient') return false
    throw err
  }
}

/** Grant diamonds on the server (IAP / Pro monthly) when signed in. */
export async function grantDiamondsSecure(
  amount: number,
  reason: string,
  idempotencyKey: string,
): Promise<void> {
  if (amount <= 0) return
  const session = readSession()
  if (!session) {
    addDiamonds(amount)
    return
  }
  const wallet = await grantServerDiamonds(amount, reason, idempotencyKey, session.token)
  applyServerWallet(wallet)
  writeSession({ ...session, wallet })
}

export async function grantMonthlyDiamondsSecure(amount: number): Promise<number> {
  const month = new Date().toISOString().slice(0, 7)
  const w = getWallet()
  if (w.lastMonthlyGrant === month) return 0
  const session = readSession()
  if (session) {
    await grantDiamondsSecure(amount, 'pro_monthly', `pro-monthly:${month}`)
    return amount
  }
  const { grantMonthlyDiamonds } = await import('@/features/game/wallet')
  return grantMonthlyDiamonds(amount)
}

export function cloudDiamondBalance(): number | null {
  const session = readSession()
  if (!session) return null
  const w = session.wallet
  return Math.max(0, w.diamonds - w.spentDiamonds)
}

/** Signed-in users use the server wallet; offline guests use local journal. */
export function effectiveDiamondBalance(): number {
  const cloud = cloudDiamondBalance()
  if (cloud != null) return cloud
  return diamondBalance(getWallet())
}
