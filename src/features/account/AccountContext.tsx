import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { accountsConfigured } from './config'
import { claimGoogleAuth, signInWithCredential, signOutRemote, startGoogleSignInBrowser } from './cloudApi'
import {
  bindPendingAuthFlush,
  drainPendingAuthQueue,
  finishPendingClaim,
  queuePendingAuth,
  shouldClaimPending,
} from './googleAuthPending'
import { renderGoogleSignInButton, promptGoogleOneTap } from './googleAuth'
import {
  readSession,
  writeSession,
  type AccountSession,
} from './session'
import { reconcileSync, syncErrorMessage, tryRecoverFromCloud, pullSyncNow, pushSyncNow } from './sync'
import { applyServerWallet, refreshAccountSession } from './walletCloud'
import { isNativePlatform } from '@/lib/platform'

interface AccountContextValue {
  configured: boolean
  session: AccountSession | null
  busy: boolean
  syncMessage: string | null
  signIn: (credential: string) => Promise<void>
  signOut: () => Promise<void>
  syncNow: () => Promise<void>
  cloudBackupNow: () => Promise<void>
  restoreFromCloud: () => Promise<void>
  mountGoogleButton: (host: HTMLElement) => void
  signInWithBrowser: () => Promise<void>
}

const AccountContext = createContext<AccountContextValue | null>(null)

export function AccountProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<AccountSession | null>(() => readSession())
  const [busy, setBusy] = useState(false)
  const [syncMessage, setSyncMessage] = useState<string | null>(null)

  useEffect(() => {
    if (typeof window === 'undefined' || isNativePlatform()) return
    const params = new URLSearchParams(window.location.search)
    const pending = params.get('pending')
    if (!pending) return
    queuePendingAuth(pending)
    params.delete('pending')
    const qs = params.toString()
    window.history.replaceState(
      {},
      '',
      `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`,
    )
  }, [])

  useEffect(() => {
    if (!accountsConfigured() || session || isNativePlatform()) return
    void promptGoogleOneTap(async (credential) => {
      try {
        setBusy(true)
        const s = await signInWithCredential(credential)
        writeSession(s)
        applyServerWallet(s.wallet)
        setSession(s)
        const action = await reconcileSync(s)
        setSyncMessage(
          action === 'pulled'
            ? 'Restored your vault from the cloud.'
            : action === 'pushed'
              ? 'Uploaded this device to your account.'
              : 'Signed in.',
        )
      } catch {
        // user dismissed or failed — ignore
      } finally {
        setBusy(false)
      }
    })
  }, [session])

  useEffect(() => {
    if (!session) return
    void (async () => {
      const fresh = await refreshAccountSession()
      if (fresh) setSession(fresh)
      else if (!readSession()) setSession(null)
      if (fresh && (await tryRecoverFromCloud(fresh))) {
        setSyncMessage('Recovered your vault from the cloud.')
      }
    })()
  }, [])

  const completePendingSignIn = useCallback(async (pending: string) => {
    if (!shouldClaimPending(pending)) return
    setBusy(true)
    setSyncMessage(null)
    try {
      const s = await claimGoogleAuth(pending)
      writeSession(s)
      applyServerWallet(s.wallet)
      setSession(s)
      finishPendingClaim(pending, true)
      setSyncMessage('Signed in.')
      try {
        const action = await reconcileSync(s)
        setSyncMessage(
          action === 'pulled'
            ? 'Restored your vault from the cloud.'
            : action === 'pushed'
              ? 'Uploaded this device to your account.'
              : 'Signed in.',
        )
      } catch (err) {
        setSyncMessage(`Signed in. ${syncErrorMessage(err)}`)
      }
    } catch (err) {
      finishPendingClaim(pending, false)
      const msg = err instanceof Error ? err.message : 'unknown'
      setSyncMessage(
        msg === 'pending_expired'
          ? 'Sign-in link expired — tap Sign in with Google again.'
          : `Sign-in failed (${msg}) — tap Sign in with Google again.`,
      )
    } finally {
      setBusy(false)
    }
  }, [])

  useEffect(() => {
    return bindPendingAuthFlush(() => {
      for (const pending of drainPendingAuthQueue()) {
        void completePendingSignIn(pending)
      }
    })
  }, [completePendingSignIn])

  const signInWithBrowser = useCallback(async () => {
    setBusy(true)
    setSyncMessage(null)
    try {
      await startGoogleSignInBrowser()
      setSyncMessage('Pick your Google account in the browser, then return here.')
    } catch {
      setSyncMessage('Could not open the sign-in page.')
    } finally {
      setBusy(false)
    }
  }, [])

  const signIn = useCallback(async (credential: string) => {
    setBusy(true)
    setSyncMessage(null)
    try {
      const s = await signInWithCredential(credential)
      writeSession(s)
      applyServerWallet(s.wallet)
      setSession(s)
      const action = await reconcileSync(s)
      setSyncMessage(
        action === 'pulled'
          ? 'Restored your vault from the cloud.'
          : action === 'pushed'
            ? 'Uploaded this device to your account.'
            : 'Signed in — vaults already matched.',
      )
    } finally {
      setBusy(false)
    }
  }, [])

  const signOut = useCallback(async () => {
    const token = session?.token
    writeSession(null)
    setSession(null)
    setSyncMessage(null)
    if (token) {
      try {
        await signOutRemote(token)
      } catch {
        // ignore
      }
    }
  }, [session])

  const cloudBackupNow = useCallback(async () => {
    if (!session && !readSession()) {
      setSyncMessage('Sign in to back up to the cloud.')
      return
    }
    setBusy(true)
    setSyncMessage(null)
    try {
      const fresh = await refreshAccountSession()
      if (fresh) setSession(fresh)
      else if (!readSession()) {
        setSession(null)
        setSyncMessage('Session expired — sign in again.')
        return
      }
      await pushSyncNow()
      setSyncMessage('Cloud backup complete.')
    } catch (err) {
      setSyncMessage(syncErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }, [session])

  const restoreFromCloud = useCallback(async () => {
    if (!session) return
    setBusy(true)
    setSyncMessage(null)
    try {
      await pullSyncNow()
      setSyncMessage('Restored your vault from the cloud.')
    } catch (err) {
      setSyncMessage(syncErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }, [session])

  const syncNow = useCallback(async () => {
    if (!session) return
    setBusy(true)
    setSyncMessage(null)
    try {
      const fresh = await refreshAccountSession()
      if (fresh) setSession(fresh)
      const action = await reconcileSync(fresh ?? session)
      setSyncMessage(
        action === 'pulled'
          ? 'Downloaded latest vault from the cloud.'
          : action === 'pushed'
            ? 'Uploaded this device to the cloud.'
            : 'Already up to date.',
      )
    } catch (err) {
      setSyncMessage(syncErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }, [session])

  const mountGoogleButton = useCallback(
    (host: HTMLElement) => {
      void renderGoogleSignInButton(host, (credential) => {
        void signIn(credential)
      })
    },
    [signIn],
  )

  const value = useMemo(
    () => ({
      configured: accountsConfigured(),
      session,
      busy,
      syncMessage,
      signIn,
      signOut,
      syncNow,
      cloudBackupNow,
      restoreFromCloud,
      mountGoogleButton,
      signInWithBrowser,
    }),
    [session, busy, syncMessage, signIn, signOut, syncNow, cloudBackupNow, restoreFromCloud, mountGoogleButton, signInWithBrowser],
  )

  return <AccountContext.Provider value={value}>{children}</AccountContext.Provider>
}

export function useAccount(): AccountContextValue {
  const ctx = useContext(AccountContext)
  if (!ctx) throw new Error('useAccount must be used within AccountProvider')
  return ctx
}
