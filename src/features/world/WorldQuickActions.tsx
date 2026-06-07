import { useLiveQuery } from 'dexie-react-hooks'
import { useNavigate } from 'react-router-dom'
import { db } from '@/db/database'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import {
  BoxIcon,
  EditIcon,
  MapPinIcon,
  RadarIcon,
  TransferIcon,
} from '@/components/ui/Icon'
import { useCarrying } from '@/features/containers/carrying'
import { MoveContainerModal } from '@/features/containers/MoveContainerModal'
import { useState } from 'react'
import type { WorldNode } from './worldTree'

interface WorldQuickActionsProps {
  node: WorldNode | null
  open: boolean
  onClose: () => void
}

export function WorldQuickActions({ node, open, onClose }: WorldQuickActionsProps) {
  const navigate = useNavigate()
  const { isCarrying, toggleCarrying } = useCarrying()
  const [moveOpen, setMoveOpen] = useState(false)

  const container = useLiveQuery(
    () => (node?.kind === 'container' ? db.boxes.get(node.id) : undefined),
    [node?.kind, node?.id],
  )

  if (!node) return null

  const go = (path: string) => {
    onClose()
    navigate(path)
  }

  const find = () => go(`/find?q=${encodeURIComponent(node.name)}`)

  const actions: {
    label: string
    icon: typeof RadarIcon
    onClick: () => void
    tone?: 'brand' | 'default'
  }[] = []

  if (node.kind === 'container') {
    actions.push(
      { label: 'Move', icon: MapPinIcon, onClick: () => setMoveOpen(true) },
      {
        label: 'Transfer gear',
        icon: TransferIcon,
        onClick: () => go(`/transfer?bag=${node.id}`),
      },
      { label: 'Edit', icon: EditIcon, onClick: () => go(`/containers/${node.id}/edit`) },
    )
    if (container?.isMobile) {
      actions.push({
        label: isCarrying(node.id) ? 'Not with me' : 'Mark with me',
        icon: BoxIcon,
        tone: 'brand',
        onClick: () => {
          toggleCarrying(node.id)
          onClose()
        },
      })
    }
    actions.push({ label: 'Find', icon: RadarIcon, onClick: find })
  } else if (node.kind === 'item') {
    actions.push(
      { label: 'Open container', icon: BoxIcon, onClick: () => go(node.href ?? '/containers') },
      { label: 'Find', icon: RadarIcon, onClick: find },
    )
    if (node.parentContainerId) {
      actions.push({
        label: 'Transfer gear',
        icon: TransferIcon,
        onClick: () => go(`/transfer?bag=${node.parentContainerId}`),
      })
    }
  } else if (node.kind === 'building') {
    actions.push(
      { label: 'Edit', icon: EditIcon, onClick: () => go(`/buildings/${node.id}/edit`) },
      { label: 'Find', icon: RadarIcon, onClick: find },
    )
  } else if (node.kind === 'room') {
    actions.push(
      { label: 'Edit', icon: EditIcon, onClick: () => go(`/rooms/${node.id}/edit`) },
      { label: 'Find', icon: RadarIcon, onClick: find },
    )
  }

  return (
    <>
      <Modal open={open && !moveOpen} onClose={onClose} title={node.name}>
        <div className="flex flex-col gap-2">
          <p className="mb-1 text-sm text-slate-500">
            {node.emoji} {node.kind === 'group' ? 'Section' : node.kind}
          </p>
          {actions.length === 0 ? (
            <p className="text-sm text-slate-400">No quick actions for this row.</p>
          ) : (
            actions.map(({ label, icon: Icon, onClick, tone }) => (
              <Button
                key={label}
                variant={tone === 'brand' ? 'primary' : 'secondary'}
                block
                size="lg"
                onClick={onClick}
                className="justify-start gap-3"
              >
                <Icon width={20} height={20} />
                {label}
              </Button>
            ))
          )}
        </div>
      </Modal>

      <MoveContainerModal
        container={container ?? null}
        open={moveOpen}
        onClose={() => setMoveOpen(false)}
        onMoved={onClose}
      />
    </>
  )
}
