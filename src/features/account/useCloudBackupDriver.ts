import { useEffect, useRef } from 'react'
import { App as CapApp } from '@capacitor/app'
import { isNativePlatform } from '@/lib/platform'
import { accountsConfigured } from './config'
import { readSession, writeSession } from './session'
import { readVaultDirtyAt, clearVaultDirty } from './vaultDirty'
import { pushSyncNow, syncErrorMessage } from './sync'
import { refreshAccountSession } from './walletCloud'

const AUTO_PUSH_MS = 90_000
const MIN_PUSH_GAP_MS = 60_000

let lastPushAt = 0
let pushInFlight = false

/** Upload local vault to cloud if signed in and data changed. */
export async function runCloudBackup(reason: string): Promise<boolean> {
  if (!accountsConfigured() || pushInFlight) return false
  const session = readSession()
  if (!session) return false

  const dirtyAt = readVaultDirtyAt()
  const now = Date.now()
  const manual = reason === 'manual'
  if (
    !manual &&
    dirtyAt === 0 &&
    now - lastPushAt < MIN_PUSH_GAP_MS
  ) {
    return false
  }
  if (
    !manual &&
    now - lastPushAt < MIN_PUSH_GAP_MS &&
    dirtyAt <= lastPushAt
  ) {
    return false
  }

  pushInFlight = true
  try {
    const fresh = await refreshAccountSession()
    if (fresh) writeSession(fresh)
    await pushSyncNow()
    clearVaultDirty()
    lastPushAt = Date.now()
    window.dispatchEvent(
      new CustomEvent('manticore:cloud-backup', { detail: { ok: true, reason } }),
    )
    return true
  } catch (err) {
    window.dispatchEvent(
      new CustomEvent('manticore:cloud-backup', {
        detail: { ok: false, reason, message: syncErrorMessage(err) },
      }),
    )
    return false
  } finally {
    pushInFlight = false
  }
}

/** Debounced auto cloud backup while the app is open. */
export function useCloudBackupDriver() {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (!accountsConfigured()) return

    const schedule = () => {
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => {
        void runCloudBackup('auto')
      }, AUTO_PUSH_MS)
    }

    schedule()
    const onDirty = () => schedule()
    window.addEventListener('manticore:vault-dirty', onDirty)

    let resumeSub: { remove: () => void } | null = null
    if (isNativePlatform()) {
      void CapApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive) void runCloudBackup('resume')
      }).then((s) => {
        resumeSub = s
      })
    } else {
      const onVis = () => {
        if (document.visibilityState === 'visible') void runCloudBackup('visible')
      }
      document.addEventListener('visibilitychange', onVis)
      return () => {
        if (timer.current) clearTimeout(timer.current)
        window.removeEventListener('manticore:vault-dirty', onDirty)
        document.removeEventListener('visibilitychange', onVis)
        resumeSub?.remove()
      }
    }

    return () => {
      if (timer.current) clearTimeout(timer.current)
      window.removeEventListener('manticore:vault-dirty', onDirty)
      resumeSub?.remove()
    }
  }, [])
}
