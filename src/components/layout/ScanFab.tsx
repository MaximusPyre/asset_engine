import { useLocation, useNavigate } from 'react-router-dom'
import { ScanIcon } from '@/components/ui/Icon'

/** Routes (top-level tabs) where the floating Scan button is shown. */
const VISIBLE_ON = new Set(['/', '/find', '/items', '/world', '/tree', '/containers'])

/**
 * Floating action button that launches the QR scanner. Replaces the old Scan
 * bottom-tab so scanning is one tap from anywhere on the main tabs.
 */
export function ScanFab() {
  const navigate = useNavigate()
  const location = useLocation()

  if (!VISIBLE_ON.has(location.pathname)) return null

  return (
    <button
      type="button"
      onClick={() => navigate('/scan')}
      aria-label="Scan or find"
      className="fixed bottom-[calc(env(safe-area-inset-bottom)+4.5rem)] right-4 z-40 flex h-14 w-14 items-center justify-center rounded-full bg-brand-600 text-white shadow-lg shadow-brand-600/30 transition-transform duration-150 ease-out hover:bg-brand-700 active:scale-95 lg:bottom-6 lg:right-6"
    >
      <ScanIcon width={26} height={26} />
    </button>
  )
}
