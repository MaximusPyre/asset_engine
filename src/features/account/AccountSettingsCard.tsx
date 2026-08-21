import { useCallback, useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useAccount } from './AccountContext'
import { db } from '@/db/database'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { isNativePlatform, isWebPlatform } from '@/lib/platform'

/** Settings panel — Google account, cloud sync, companion status. */
export function AccountSettingsCard() {
  const {
    configured,
    session,
    busy,
    syncMessage,
    signOut,
    syncNow,
    cloudBackupNow,
    restoreFromCloud,
    mountGoogleButton,
    signInWithBrowser,
  } = useAccount()
  const [btnHost, setBtnHost] = useState<HTMLDivElement | null>(null)
  const btnRef = useCallback((node: HTMLDivElement | null) => {
    setBtnHost(node)
  }, [])
  const counts = useLiveQuery(async () => ({
    items: await db.items.count(),
    boxes: await db.boxes.count(),
    buildings: await db.buildings.count(),
  }))
  const vaultEmpty = counts != null && counts.items + counts.boxes + counts.buildings === 0

  useEffect(() => {
    if (!configured || session || !btnHost || isNativePlatform()) return
    mountGoogleButton(btnHost)
  }, [configured, session, mountGoogleButton, btnHost])

  if (!configured) {
    return (
      <Card className="flex flex-col gap-3 border-amber-200 bg-amber-50 p-4">
        <h2 className="text-sm font-semibold text-amber-950">Cloud backup (recommended)</h2>
        <p className="text-sm text-amber-900/90">
          Your vault lives in the phone WebView. Clearing WebView or app data wipes it — zip
          backups can crash on large vaults. Enable Google cloud backup in OPERATOR-TODO §2c
          (needs <span className="font-mono text-xs">VITE_GOOGLE_CLIENT_ID</span>).
        </p>
      </Card>
    )
  }

  return (
    <Card className="flex flex-col gap-3 border-brand-200 p-4">
      <div>
        <h2 className="text-sm font-semibold text-slate-900">Cloud backup (Google)</h2>
        <p className="mt-0.5 text-sm text-slate-500">
          {isWebPlatform()
            ? 'Same vault as your phone — auto-backs up when you change things.'
            : 'Auto-backs up after edits. Survives WebView resets and app reinstalls.'}
        </p>
      </div>

      {session ? (
        <div className="flex items-center gap-3 rounded-xl bg-surface-muted p-3">
          {session.user.picture ? (
            <img
              src={session.user.picture}
              alt=""
              className="h-11 w-11 rounded-full border border-border object-cover"
            />
          ) : (
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-brand-100 text-lg">
              👤
            </div>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-slate-900">
              {session.user.name ?? session.user.email}
            </p>
            <p className="truncate text-xs text-slate-500">{session.user.email}</p>
            <p className="mt-0.5 text-xs text-slate-400">
              Cloud v{session.sync.version}
              {session.sync.updatedAt
                ? ` · ${new Date(session.sync.updatedAt).toLocaleString()}`
                : ''}
            </p>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-3 rounded-xl border border-dashed border-slate-200 bg-slate-50 p-4">
          <div>
            <p className="text-sm font-medium text-slate-900">Not signed in</p>
            <p className="mt-0.5 text-xs text-slate-500">
              {isNativePlatform()
                ? 'Opens your phone browser so you can pick a Google account.'
                : 'Sign in to back up your vault to the cloud.'}
            </p>
          </div>
          {isNativePlatform() ? (
            <Button block disabled={busy} onClick={() => void signInWithBrowser()}>
              {busy ? 'Opening…' : 'Sign in with Google'}
            </Button>
          ) : (
            <>
              <div ref={btnRef} className="flex min-h-[44px] justify-center" />
              <Button block variant="secondary" disabled={busy} onClick={() => void signInWithBrowser()}>
                {busy ? 'Opening…' : 'Sign in in browser tab'}
              </Button>
              <p className="text-[11px] text-slate-400">
                Opens Google sign-in, then returns here to finish syncing.
              </p>
            </>
          )}
        </div>
      )}

      {syncMessage && (
        <p className="rounded-xl bg-brand-50 px-3 py-2 text-sm text-brand-900">{syncMessage}</p>
      )}

      {session && (
        <div className="flex flex-col gap-2">
          <Button block disabled={busy} onClick={() => void cloudBackupNow()}>
            {busy ? 'Working…' : 'Back up to cloud now'}
          </Button>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button block variant="secondary" disabled={busy} onClick={() => void syncNow()}>
              Sync (smart)
            </Button>
            {(vaultEmpty || session.sync.version > 0) && (
              <Button
                block
                variant="secondary"
                disabled={busy || session.sync.version === 0}
                onClick={() => void restoreFromCloud()}
              >
                Restore from cloud
              </Button>
            )}
          </div>
          <Button block variant="ghost" disabled={busy} onClick={() => void signOut()}>
            Sign out
          </Button>
        </div>
      )}

      {vaultEmpty && session && session.sync.version === 0 && (
        <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">
          This device is empty and nothing is in the cloud yet. If you lost data here, it cannot
          be recovered unless you had signed in and backed up before the crash.
        </p>
      )}

      <p className="text-xs text-slate-400">
        Cloud backup runs automatically ~90s after you edit inventory. Sign in on every device you
        use.
      </p>
    </Card>
  )
}
