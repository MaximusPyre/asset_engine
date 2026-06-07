import { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '@/db/database'
import { containersRepo } from '@/db/repositories'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { collectDescendantIds } from './location'
import { LocationPicker } from './LocationPicker'
import type { Container, LocationRef } from '@/types'

interface MoveContainerModalProps {
  container: Container | null
  open: boolean
  onClose: () => void
  onMoved?: () => void
}

/** Pick a new location for a container, excluding itself and its descendants. */
export function MoveContainerModal({
  container,
  open,
  onClose,
  onMoved,
}: MoveContainerModalProps) {
  const [dest, setDest] = useState<LocationRef | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  const allContainers = useLiveQuery(() => db.boxes.toArray(), [])

  useEffect(() => {
    if (open) {
      setDest(null)
      setError(undefined)
    }
  }, [open, container?.id])

  const excluded = useMemo(() => {
    if (!container) return new Set<string>()
    const set = collectDescendantIds(container.id, allContainers ?? [])
    set.add(container.id)
    return set
  }, [container, allContainers])

  const confirm = async () => {
    if (!container || !dest) return
    setBusy(true)
    setError(undefined)
    try {
      await containersRepo.move(container.id, dest)
      onMoved?.()
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not move this container.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={container ? `Move ${container.label}` : 'Move'}>
      <div className="flex flex-col gap-4">
        <p className="text-sm text-slate-500">
          Choose where this container is now. Everything inside it moves with it.
        </p>
        <LocationPicker value={dest} onChange={setDest} excludeContainerIds={excluded} />
        {error && <p className="text-sm text-red-600">{error}</p>}
        <Button block size="lg" disabled={!dest || busy} onClick={confirm}>
          {busy ? 'Moving…' : 'Move here'}
        </Button>
      </div>
    </Modal>
  )
}
