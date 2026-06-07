import { useEffect, useState } from 'react'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { CheckIcon } from '@/components/ui/Icon'
import { usePro } from './ProContext'
import { ProCodeRedeem } from './ProCodeRedeem'
import { PRO_BENEFITS, PRO_FEATURE_LABELS, type ProFeature } from './config'

interface PaywallModalProps {
  open: boolean
  feature?: ProFeature
  onClose: () => void
}

export function PaywallModal({ open, feature, onClose }: PaywallModalProps) {
  const { isPro, price, busy, purchase, restore } = usePro()
  const [error, setError] = useState<string>()
  const [showCodeEntry, setShowCodeEntry] = useState(false)

  // Close automatically once the unlock succeeds.
  useEffect(() => {
    if (open && isPro) {
      const t = setTimeout(onClose, 900)
      return () => clearTimeout(t)
    }
  }, [open, isPro, onClose])

  useEffect(() => {
    if (open) {
      setError(undefined)
      setShowCodeEntry(false)
    }
  }, [open])

  const handlePurchase = async () => {
    setError(undefined)
    try {
      await purchase()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Purchase could not be completed.')
    }
  }

  const handleRestore = async () => {
    setError(undefined)
    setShowCodeEntry(true)
    try {
      await restore()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nothing to restore.')
    }
  }

  return (
    <Modal open={open} onClose={onClose} variant="dialog">
      {isPro ? (
        <div className="flex flex-col items-center gap-3 py-4 text-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600">
            <CheckIcon width={30} height={30} />
          </span>
          <h2 className="text-xl font-bold text-slate-900">You're Pro!</h2>
          <p className="text-sm text-slate-500">
            Thanks for supporting Manticore. Everything is unlocked.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1 text-center">
            <span className="mx-auto mb-1 inline-flex items-center rounded-full bg-brand-50 px-3 py-1 text-xs font-bold tracking-wide text-brand-700 uppercase">
              Manticore Pro
            </span>
            <h2 className="text-2xl font-bold text-slate-900">Unlock everything</h2>
            {feature ? (
              <p className="text-sm text-slate-500">
                {PRO_FEATURE_LABELS[feature]} is a Pro feature.
              </p>
            ) : (
              <p className="text-sm text-slate-500">
                A single one-time purchase. No subscription.
              </p>
            )}
          </div>

          <ul className="flex flex-col gap-2">
            {PRO_BENEFITS.map((benefit) => (
              <li key={benefit} className="flex items-start gap-2.5 text-sm text-slate-700">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
                  <CheckIcon width={14} height={14} />
                </span>
                {benefit}
              </li>
            ))}
          </ul>

          {error && (
            <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">{error}</p>
          )}

          <div className="flex flex-col gap-2">
            <Button block size="lg" disabled={busy} onClick={handlePurchase}>
              {busy ? 'Processing…' : `Unlock Pro — ${price}`}
            </Button>
            <Button variant="ghost" block disabled={busy} onClick={handleRestore}>
              Restore purchase
            </Button>
            {showCodeEntry && <ProCodeRedeem />}
          </div>
          <p className="text-center text-xs text-slate-400">
            One-time payment, billed through Google Play.
          </p>
        </div>
      )}
    </Modal>
  )
}
