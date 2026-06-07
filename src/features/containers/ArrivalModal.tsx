import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { containersRepo } from '@/db/repositories'
import { db } from '@/db/database'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { cn } from '@/lib/cn'
import { CheckIcon } from '@/components/ui/Icon'
import { LocationPicker } from './LocationPicker'
import { containerEmoji } from './containerTypes'
import {
  buildLocationMaps,
  formatLocationPath,
  resolveContainerChain,
} from './location'
import type { LocationRef } from '@/types'

interface ArrivalModalProps {
  open: boolean
  onClose: () => void
}

/**
 * "I Arrived" workflow: pick where you are now, tick the mobile containers you
 * brought, and move them all there in one go.
 */
export function ArrivalModal({ open, onClose }: ArrivalModalProps) {
  const [step, setStep] = useState<'place' | 'containers'>('place')
  const [dest, setDest] = useState<LocationRef | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)

  const mobile = useLiveQuery(() => containersRepo.listMobile(), [])
  const rooms = useLiveQuery(() => db.rooms.toArray(), [])
  const buildings = useLiveQuery(() => db.buildings.toArray(), [])
  const allContainers = useLiveQuery(() => db.boxes.toArray(), [])

  useEffect(() => {
    if (open) {
      setStep('place')
      setDest(null)
      setSelected(new Set())
    }
  }, [open])

  const maps =
    allContainers && rooms && buildings
      ? buildLocationMaps(allContainers, rooms, buildings)
      : null

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const confirm = async () => {
    if (!dest || selected.size === 0) return
    setBusy(true)
    try {
      await containersRepo.arrive(dest, [...selected])
      onClose()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="I arrived">
      {step === 'place' ? (
        <div className="flex flex-col gap-4">
          <p className="text-sm text-slate-500">Where are you now?</p>
          <LocationPicker value={dest} onChange={setDest} allow={['building', 'room']} />
          <Button block size="lg" disabled={!dest} onClick={() => setStep('containers')}>
            Next
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <p className="text-sm text-slate-500">
            Which mobile containers did you bring?
          </p>
          {(mobile ?? []).length === 0 ? (
            <p className="rounded-xl bg-surface-muted p-4 text-center text-sm text-slate-500">
              No mobile containers yet. Mark a backpack, tool bag, or vehicle as
              mobile to use this.
            </p>
          ) : (
            <div className="flex max-h-72 flex-col gap-1.5 overflow-y-auto">
              {(mobile ?? []).map((c) => {
                const isSel = selected.has(c.id)
                const path = maps
                  ? formatLocationPath(resolveContainerChain(c.id, maps))
                  : ''
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => toggle(c.id)}
                    className={cn(
                      'flex items-center gap-3 rounded-xl border p-3 text-left transition-colors',
                      isSel
                        ? 'border-brand-500 bg-brand-50'
                        : 'border-border bg-white active:bg-surface-muted',
                    )}
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-surface-muted text-base">
                      {containerEmoji(c.containerType)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-slate-800">
                        {c.label}
                      </span>
                      <span className="block truncate text-xs text-slate-400">
                        {path || 'No location'}
                      </span>
                    </span>
                    <span
                      className={cn(
                        'flex h-5 w-5 shrink-0 items-center justify-center rounded-md border',
                        isSel ? 'border-brand-500 bg-brand-500 text-white' : 'border-slate-300',
                      )}
                    >
                      {isSel && <CheckIcon width={14} height={14} />}
                    </span>
                  </button>
                )
              })}
            </div>
          )}
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => setStep('place')}>
              Back
            </Button>
            <Button block disabled={selected.size === 0 || busy} onClick={confirm}>
              {busy ? 'Moving…' : `Move ${selected.size || ''} here`.trim()}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  )
}
