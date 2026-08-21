import { Link } from 'react-router-dom'
import { useAccount } from './AccountContext'
import { Card } from '@/components/ui/Card'

/** Home-screen nudge — local-only data is one WebView crash away from gone. */
export function CloudProtectBanner() {
  const { configured, session } = useAccount()

  if (session) return null

  return (
    <Card className="border-amber-200 bg-gradient-to-br from-amber-50 to-orange-50 p-4">
      <p className="text-sm font-semibold text-amber-950">
        {configured ? 'Protect your vault in the cloud' : 'Back up before you lose everything'}
      </p>
      <p className="mt-1 text-sm text-amber-900/80">
        {configured
          ? 'Sign in with Google — your inventory auto-backs up and syncs to PC. Uninstalling WebView or clearing app data wipes local storage only.'
          : 'Zip backups can crash on large vaults. Cloud backup needs Google sign-in (Settings) — see OPERATOR-TODO to enable it.'}
      </p>
      <Link
        to="/settings"
        className="mt-3 flex w-full items-center justify-center rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white"
      >
        {configured ? 'Sign in & enable cloud backup' : 'Open Settings → backup'}
      </Link>
    </Card>
  )
}
