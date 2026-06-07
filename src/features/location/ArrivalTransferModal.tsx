import { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useNavigate } from 'react-router-dom'
import { containersRepo } from '@/db/repositories'
import { db } from '@/db/database'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { cn } from '@/lib/cn'
import { CheckIcon } from '@/components/ui/Icon'
import { containerEmoji } from '@/features/containers/containerTypes'
import { InventoryTransferPanel } from '@/features/containers/InventoryTransferPanel'
import {
  buildLocationMaps,
  formatLocationPath,
  resolveContainerChain,
} from '@/features/containers/location'
import {
  defaultSelectedContainerIds,
  eligibleMobileContainers,
} from './arrivalTracker'
import { dismissContainerForSession } from './arrivalState'
import { setCarrying } from '@/features/containers/carrying'
import {
  formatNameList,
  stashContainersAtBuilding,
} from '@/features/containers/transferUtils'
import type { Container, Id, LocationRef, MovementSource } from '@/types'

export interface ArrivalDestination {
  ref: LocationRef
  title: string
  subtitle?: string
}

export interface ArrivalTransferProps {
  open: boolean
  onClose: () => void
  destination: ArrivalDestination | null
  source: 'gps' | 'manual'
  initialDismissed?: Set<string>
}

type Step = 'bags' | 'transfer' | 'summary'

interface BagResult {
  container: Container
  itemsMoved: number
  arrived: boolean
}

/**
 * Arrival flow: pick bags → transfer items per bag → summary.
 */
export function ArrivalTransferModal({
  open,
  onClose,
  destination,
  source,
  initialDismissed,
}: ArrivalTransferProps) {
  const navigate = useNavigate()
  const [step, setStep] = useState<Step>('bags')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [dismissed, setDismissed] = useState<Set<string>>(new Set())
  const [bagIndex, setBagIndex] = useState(0)
  const [stashId, setStashId] = useState<Id | null>(null)
  const [results, setResults] = useState<BagResult[]>([])
  const [sessionMoved, setSessionMoved] = useState(0)
  const [busy, setBusy] = useState(false)

  const mobile = useLiveQuery(() => containersRepo.listMobile(), [])
  const rooms = useLiveQuery(() => db.rooms.toArray(), [])
  const buildings = useLiveQuery(() => db.buildings.toArray(), [])
  const allContainers = useLiveQuery(() => db.boxes.toArray(), [])

  const maps = useMemo(
    () =>
      allContainers && rooms && buildings
        ? buildLocationMaps(allContainers, rooms, buildings)
        : null,
    [allContainers, rooms, buildings],
  )

  const buildingId =
    destination?.ref.type === 'building'
      ? destination.ref.id
      : destination?.ref.type === 'room'
        ? rooms?.find((r) => r.id === destination.ref.id)?.buildingId
        : undefined

  const eligible = useMemo(() => {
    if (!destination || !maps || !mobile) return []
    if (destination.ref.type === 'building') {
      return eligibleMobileContainers(mobile, destination.ref.id, maps, dismissed)
    }
    if (destination.ref.type === 'room') {
      return mobile.filter((c) => {
        if (dismissed.has(c.id)) return false
        const atRoom =
          c.parentType === 'room' && c.parentId === destination.ref.id
        return !atRoom
      })
    }
    return []
  }, [destination, maps, mobile, dismissed, rooms])

  const selectedBags = useMemo(
    () => eligible.filter((c) => selected.has(c.id)),
    [eligible, selected],
  )

  const currentBag = selectedBags[bagIndex]

  const stashOptions = useMemo(() => {
    if (!buildingId || !allContainers || !rooms) return []
    return stashContainersAtBuilding(buildingId, allContainers, rooms)
  }, [buildingId, allContainers, rooms])

  useEffect(() => {
    if (!open || !destination) return
    setStep('bags')
    setDismissed(new Set(initialDismissed ?? []))
    setSelected(new Set())
    setBagIndex(0)
    setResults([])
    setSessionMoved(0)
  }, [open, destination?.ref.id, destination?.ref.type, initialDismissed])

  useEffect(() => {
    if (!open || !destination || eligible.length === 0) return
    setSelected(defaultSelectedContainerIds(eligible))
  }, [open, destination?.ref.id, eligible.length])

  useEffect(() => {
    if (stashOptions.length === 0) {
      setStashId(null)
      return
    }
    if (!stashId || !stashOptions.some((c) => c.id === stashId)) {
      setStashId(stashOptions[0]!.id)
    }
  }, [stashOptions, stashId])

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const notWithMe = (id: string) => {
    setCarrying(id, false)
    if (buildingId) dismissContainerForSession(buildingId, id)
    setDismissed((prev) => new Set(prev).add(id))
    setSelected((prev) => {
      const next = new Set(prev)
      next.delete(id)
      return next
    })
  }

  const arriveBag = async (bag: Container, itemsMoved: number) => {
    if (!destination) return
    const movementSource: MovementSource =
      source === 'gps' ? 'arrival_gps' : 'arrival_manual'
    await containersRepo.arrive(destination.ref, [bag.id], { source: movementSource })
    setCarrying(bag.id, false)
    setResults((prev) => [
      ...prev.filter((r) => r.container.id !== bag.id),
      { container: bag, itemsMoved, arrived: true },
    ])
  }

  const finishCurrentBag = async (itemsMoved: number) => {
    if (!currentBag || busy) return
    setBusy(true)
    try {
      await arriveBag(currentBag, itemsMoved)
      if (bagIndex + 1 < selectedBags.length) {
        setBagIndex((i) => i + 1)
        setSessionMoved(0)
      } else {
        setStep('summary')
      }
    } finally {
      setBusy(false)
    }
  }

  const skipAll = () => onClose()

  const openFullTransfer = () => {
    if (!destination || !currentBag) return
    const building = buildingId ?? destination.ref.id
    onClose()
    navigate(`/transfer?building=${building}&bag=${currentBag.id}`)
  }

  const title = destination ? `Arrived at ${destination.title}` : 'Arrived'

  return (
    <Modal open={open} onClose={onClose} title={title}>
      <div className="flex flex-col gap-4">
        {destination?.subtitle && (
          <p className="text-sm text-slate-500">{destination.subtitle}</p>
        )}

        {step === 'bags' && (
          <>
            <p className="text-sm text-slate-600">
              {source === 'gps'
                ? '📍 Which bags did you bring?'
                : 'Which mobile containers are with you?'}
            </p>

            {eligible.length === 0 ? (
              <p className="rounded-xl bg-surface-muted p-4 text-center text-sm text-slate-500">
                No mobile containers to move here right now.
              </p>
            ) : (
              <div className="flex max-h-64 flex-col gap-1.5 overflow-y-auto">
                {eligible.map((c) => {
                  const isSel = selected.has(c.id)
                  const path = maps
                    ? formatLocationPath(resolveContainerChain(c.id, maps))
                    : ''
                  return (
                    <div
                      key={c.id}
                      className={cn(
                        'flex items-center gap-2 rounded-xl border p-2',
                        isSel ? 'border-brand-500 bg-brand-50' : 'border-border bg-white',
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => toggle(c.id)}
                        className="flex min-w-0 flex-1 items-center gap-3 text-left"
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
                            isSel
                              ? 'border-brand-500 bg-brand-500 text-white'
                              : 'border-slate-300',
                          )}
                        >
                          {isSel && <CheckIcon width={14} height={14} />}
                        </span>
                      </button>
                      <Button size="sm" variant="ghost" onClick={() => notWithMe(c.id)}>
                        Not with me
                      </Button>
                    </div>
                  )
                })}
              </div>
            )}

            <div className="flex flex-col gap-2">
              <Button
                block
                disabled={selected.size === 0}
                onClick={() => {
                  setBagIndex(0)
                  setSessionMoved(0)
                  setStep('transfer')
                }}
              >
                Continue with {selected.size} bag{selected.size === 1 ? '' : 's'}
              </Button>
              <Button variant="secondary" block onClick={skipAll}>
                Skip
              </Button>
            </div>
          </>
        )}

        {step === 'transfer' && currentBag && destination && (
          <div className="flex flex-col gap-3">
            <p className="text-center text-xs text-slate-500">
              Bag {bagIndex + 1} of {selectedBags.length}
            </p>
            <InventoryTransferPanel
              compact
              locationTitle={destination.title}
              bag={currentBag}
              stashContainerId={stashId}
              stashOptions={stashOptions}
              onStashChange={setStashId}
              onMoved={(n) => setSessionMoved((m) => m + n)}
            />
            <div className="sticky bottom-0 z-10 -mx-1 space-y-2 border-t border-border bg-surface/95 px-1 pt-3 backdrop-blur-sm">
              <Button block disabled={busy} onClick={() => finishCurrentBag(sessionMoved)}>
                {busy
                  ? 'Updating…'
                  : sessionMoved > 0
                    ? `Done — moved ${sessionMoved} item${sessionMoved === 1 ? '' : 's'}`
                    : 'Done — leave contents as-is'}
              </Button>
              <Button variant="secondary" block disabled={busy} onClick={() => finishCurrentBag(0)}>
                Leave bag as-is
              </Button>
              <Button variant="ghost" block onClick={openFullTransfer}>
                Open full transfer screen
              </Button>
            </div>
          </div>
        )}

        {step === 'summary' && (
          <>
            <Card className="flex flex-col gap-2 p-4">
              {results.map((r) => (
                <p key={r.container.id} className="text-sm text-slate-700">
                  {r.itemsMoved > 0
                    ? `${r.container.label}: ${r.itemsMoved} item${r.itemsMoved === 1 ? '' : 's'} moved, now at ${destination?.title}.`
                    : `Nothing moved. ${r.container.label} is now marked at ${destination?.title}.`}
                </p>
              ))}
            </Card>
            <Button block onClick={onClose}>
              Done
            </Button>
          </>
        )}
      </div>
    </Modal>
  )
}

/** Notification copy when user enters a geofence with bags on them. */
export function arrivalNotificationCopy(
  buildingName: string,
  bags: Container[],
): { title: string; body: string } {
  const names = bags.map((b) => b.label)
  const title = `You arrived at ${buildingName}`
  const body =
    names.length > 0
      ? `${formatNameList(names)} — move gear here?`
      : `Move your mobile containers here?`
  return { title, body }
}
