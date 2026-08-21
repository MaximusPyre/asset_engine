import { useState } from 'react'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { Spinner } from '@/components/ui/Spinner'
import { showRewardedAd } from '@/features/ads/ads'
import { usePro } from '@/features/pro/ProContext'
import {
  REWARDED_AD_DAILY_CAP,
  REWARDED_AD_DIAMONDS,
  SLOT_PACKS,
  type LimitedEntity,
} from '@/features/pro/config'
import { addBonusSlots } from '@/features/pro/bonusSlots'
import { useCapacity } from '@/features/pro/useCapacity'
import { adGrantsLeft, grantAdDiamonds } from '@/features/game/wallet'

type SlotPackKey = keyof typeof SLOT_PACKS

interface CapacityLimitSheetProps {
  open: boolean
  entity: SlotPackKey | LimitedEntity
  onClose: () => void
}

/**
 * Free-tier capacity wall: watch ads for a small slot pack, or get Pro.
 */
export function CapacityLimitSheet({ open, entity, onClose }: CapacityLimitSheetProps) {
  const { openPaywall } = usePro()
  const { counts, effectiveLimit, remaining } = useCapacity()
  const pack = entity === 'items' || entity === 'containers' ? SLOT_PACKS[entity] : null
  const [busy, setBusy] = useState(false)
  const [adsDone, setAdsDone] = useState(0)
  const [msg, setMsg] = useState<string | null>(null)

  const label =
    entity === 'items'
      ? 'items'
      : entity === 'containers'
        ? 'containers'
        : entity === 'rooms'
          ? 'rooms'
          : 'buildings'

  const grindSlots = async () => {
    if (!pack) {
      openPaywall('capacity')
      onClose()
      return
    }
    setBusy(true)
    setMsg(null)
    try {
      const ok = await showRewardedAd()
      if (!ok) {
        setMsg('Ad not completed — try again.')
        return
      }
      const next = adsDone + 1
      setAdsDone(next)
      if (next >= pack.adsRequired) {
        addBonusSlots(entity, pack.bonus)
        setAdsDone(0)
        setMsg(`Unlocked ${pack.label}. You can add more now.`)
      } else {
        setMsg(`Ad ${next}/${pack.adsRequired} — keep going for ${pack.label}.`)
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Inventory limit">
      <div className="flex flex-col gap-3">
        <p className="text-sm text-slate-600">
          Free plan includes {effectiveLimit(entity as LimitedEntity)} {label}
          {remaining(entity as LimitedEntity) === 0
            ? ` — you're at ${counts[entity as LimitedEntity]}.`
            : '.'}
        </p>
        {pack ? (
          <Button block disabled={busy} onClick={() => void grindSlots()}>
            {busy ? (
              <span className="flex items-center justify-center gap-2">
                <Spinner className="h-4 w-4" /> Watching…
              </span>
            ) : (
              `Watch ad (${adsDone}/${pack.adsRequired}) for ${pack.label}`
            )}
          </Button>
        ) : (
          <p className="text-xs text-slate-500">
            Upgrade to Pro for unlimited {label}, or free up space first.
          </p>
        )}
        <Button
          block
          variant="secondary"
          onClick={() => {
            openPaywall('capacity')
            onClose()
          }}
        >
          Get Pro — unlimited · no ads · stop the grind
        </Button>
        {msg && <p className="text-xs text-emerald-700">{msg}</p>}
      </div>
    </Modal>
  )
}

interface DiamondAdSheetProps {
  open: boolean
  onClose: () => void
  onEarned?: (amount: number) => void
  need?: number
}

/** Watch rewarded ads for diamonds (appraisal / identify grind). */
export function DiamondAdSheet({ open, onClose, onEarned, need }: DiamondAdSheetProps) {
  const { openPaywall, isPro } = usePro()
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const left = adGrantsLeft(REWARDED_AD_DAILY_CAP)

  const watch = async () => {
    if (left <= 0) {
      setMsg(`Daily ad cap reached (${REWARDED_AD_DAILY_CAP}). Come back tomorrow or get Pro.`)
      return
    }
    setBusy(true)
    setMsg(null)
    try {
      const ok = await showRewardedAd()
      if (!ok) {
        setMsg('Ad not completed — try again.')
        return
      }
      const gained = grantAdDiamonds(REWARDED_AD_DIAMONDS, REWARDED_AD_DAILY_CAP)
      if (gained <= 0) {
        setMsg('Daily ad cap reached.')
        return
      }
      setMsg(`+${gained} 💎 earned.`)
      onEarned?.(gained)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Need diamonds">
      <div className="flex flex-col gap-3">
        <p className="text-sm text-slate-600">
          {need != null
            ? `This costs ${need} 💎. Watch a short ad for +${REWARDED_AD_DIAMONDS} 💎 (${left} ads left today).`
            : `Watch a short ad for +${REWARDED_AD_DIAMONDS} 💎 (${left} ads left today).`}
        </p>
        <Button block disabled={busy || left <= 0} onClick={() => void watch()}>
          {busy ? (
            <span className="flex items-center justify-center gap-2">
              <Spinner className="h-4 w-4" /> Watching…
            </span>
          ) : (
            'Watch ad for diamonds'
          )}
        </Button>
        {!isPro && (
          <Button
            block
            variant="secondary"
            onClick={() => {
              openPaywall('ai-value')
              onClose()
            }}
          >
            Get Pro — monthly diamonds · no ads
          </Button>
        )}
        {msg && <p className="text-xs text-slate-700">{msg}</p>}
      </div>
    </Modal>
  )
}
