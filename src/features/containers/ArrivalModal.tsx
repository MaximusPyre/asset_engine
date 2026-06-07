import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '@/db/database'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { LocationPicker } from '@/features/containers/LocationPicker'
import { useArrival } from '@/features/location/ArrivalDetectionProvider'
import type { LocationRef } from '@/types'

interface ArrivalModalProps {
  open: boolean
  onClose: () => void
}

/** Manual "I arrived" — pick a place, then open the shared transfer screen. */
export function ArrivalModal({ open, onClose }: ArrivalModalProps) {
  const { openArrivalAt } = useArrival()
  const [dest, setDest] = useState<LocationRef | null>(null)
  const buildings = useLiveQuery(() => db.buildings.toArray(), [])
  const rooms = useLiveQuery(() => db.rooms.toArray(), [])

  useEffect(() => {
    if (open) setDest(null)
  }, [open])

  const continueToTransfer = () => {
    if (!dest) return
    let title = 'Location'
    let subtitle: string | undefined
    if (dest.type === 'building') {
      const b = buildings?.find((x) => x.id === dest.id)
      title = b?.name ?? title
      subtitle = b?.address
    } else if (dest.type === 'room') {
      const r = rooms?.find((x) => x.id === dest.id)
      title = r?.name ?? title
    } else {
      title = 'Container'
    }
    openArrivalAt({ ref: dest, title, subtitle }, 'manual')
    onClose()
  }

  return (
    <Modal open={open} onClose={onClose} title="I arrived">
      <div className="flex flex-col gap-4">
        <p className="text-sm text-slate-500">Where are you now?</p>
        <LocationPicker value={dest} onChange={setDest} allow={['building', 'room']} />
        <Button block size="lg" disabled={!dest} onClick={continueToTransfer}>
          Continue
        </Button>
      </div>
    </Modal>
  )
}
